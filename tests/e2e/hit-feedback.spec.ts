// ============================================================
// #28: Hit-Flash + Death-Fade — sichtbares Kampf-Feedback und ein
// leak-freier Corpse-Lifecycle.
//
// Deterministisches Duell nahe der Map-Mitte:
//   - Angreifer: Spieler-Warrior mit attackDamage 34 (mehrere Treffer),
//   - Dummy:     neutraler Lumberjack — keine Combat-Stats (die AI
//     befehligt ihn nie) und noAutoGather (der #5-Pass weist ihn nie
//     um), er steht exakt wo er spawned, bis er stirbt.
//
// Race-freies Schema (Software-Rendering ~4.5 FPS, ein Tick ~220 ms):
//   1. PAUSIEREN, dann Duell anordnen — die Baseline entsteht ohne
//      jeden Treffer, deterministisch.
//   2. Ent pausieren; der Flash-Eintrag erscheint mit dem ersten
//      Treffer und lebt genau einen Tick (~220 ms real) — ein
//      page-seitiger Store-Subscriber (kein Polling) findet ihn
//      synchron beim set() und kann das Fenster nie verpassen.
//   3. Sofort wieder PAUSIEREN: die Sim-Zeit friert ein, der Flash
//      bleibt mit Intensität 1.0 stehen (matchElapsed läuft nicht
//      weiter) — der Screenshot zeigt ihn garantiert.
//   4. Ent pausieren: die restlichen Treffer töten den Dummy, der
//      Tick-Sweep entfernt die Leiche nach der Fade-Window.
//
// Gemessen wird die MITTLERE HELDIGKEIT der Defender-Box (unabhängig
// von Schwellen) — der emissive Flash kann sie nur erhöhen.
// Screenshots vor/während/nach dem Hit liegen als Artefakte vor
// (Akzeptanz: Screenshot-Zeitreihe).
// ============================================================
import { test, expect, type Page } from '@playwright/test';
import { gotoAndStart } from '../helpers/appSession';

interface EntityLike {
  type: string;
  position: { x: number; y: number; z: number };
  hp: number;
  maxHp: number;
  dying?: boolean;
}

interface StateLike {
  entitiesById: Map<string, EntityLike>;
  unitFlashes: Record<string, number>;
  selection: { selectedUnitIds: string[] };
  phaseConfig: { phase: string };
  addUnit: (opts: Record<string, unknown>) => string;
  attackUnit: (unitId: string, targetId: string) => boolean;
  setGraphics: (patch: Record<string, unknown>) => void;
}

type StoreBridge = {
  store: {
    getState: () => StateLike;
    subscribe: (fn: (s: StateLike) => void) => () => void;
  };
};
type ProjectBridge = { project: (x: number, y: number, z: number) => { x: number; y: number } };

/** Decode the PNG screenshot in-page; return the mean brightness
 *  ((r+g+b)/3 averaged over the box) around the projected point. */
async function meanBrightness(page: Page, buf: Buffer, pt: { x: number; y: number }, box: number): Promise<number> {
  return page.evaluate(
    async ({ b64, px, py, bx }) => {
      const res = await fetch(`data:image/png;base64,${b64}`);
      const bmp = await createImageBitmap(await res.blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      let sum = 0;
      let n = 0;
      const x0 = Math.max(0, Math.round(px - bx));
      const x1 = Math.min(c.width, Math.round(px + bx));
      const y0 = Math.max(0, Math.round(py - bx));
      const y1 = Math.min(c.height, Math.round(py + bx));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * c.width + x) * 4;
          sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
          n++;
        }
      }
      return n > 0 ? sum / n : 0;
    },
    { b64: buf.toString('base64'), px: pt.x, py: pt.y, bx: box },
  );
}

async function waitPhase(page: Page, phase: string) {
  await page.waitForFunction(
    (p) => (window as unknown as { __rts: StoreBridge }).__rts.store.getState().phaseConfig.phase === p,
    phase,
    { timeout: 10_000 },
  );
}

test('hit flash brightens the defender and the corpse is swept without leaks', async ({ page }, testInfo) => {
  await gotoAndStart(page);

  // #37 regression guard: CI has no GPU (software rasterization), so the
  // medium preset's dpr=1.5 costs 2.25x the fill rate and slows frames enough
  // to starve this test's 25 ms polling of the one-tick flash window (CI went
  // red on a904caae + 134d9073). Pin quality to 'low' (dpr=1) so the duel runs
  // at the speed it was tuned at. The quality->dpr wiring itself stays covered
  // by SettingsTests; antialias/shadows are separate toggles and remain on.
  await page.waitForFunction(() => !!(window as unknown as { __rts?: { store?: unknown } }).__rts?.store);
  await page.evaluate(() => {
    const b = (window as unknown as { __rts: StoreBridge }).__rts;
    b.store.getState().setGraphics({ quality: 'low' });
  });

  // 1) Pause FIRST, then order the duel — the baseline can never contain
  //    a flash, and no tick can interleave the setup.
  await page.keyboard.press('p');
  await waitPhase(page, 'paused');

  const ids = await page.evaluate(() => {
    const b = (window as unknown as { __rts: StoreBridge & ProjectBridge }).__rts;
    const s = b.store.getState();
    const attacker = s.addUnit({
      unitType: 'warrior', faction: 'player_1',
      position: { x: 25, y: 0, z: 20 }, attackDamage: 34,
    });
    const dummy = s.addUnit({ unitType: 'lumberjack', faction: 'neutral_ai', position: { x: 25, y: 0, z: 21 } });
    (b.store.getState().entitiesById.get(dummy) as { noAutoGather?: boolean }).noAutoGather = true;
    const ordered = b.store.getState().attackUnit(attacker, dummy);
    return { attacker, dummy, ordered };
  });
  expect(ids.ordered, 'attackUnit must accept the enemy duel').toBe(true);

  // Race-free flash observer: the entry lives exactly one tick, and a
  // blocked main thread (software rendering) can starve 25 ms polling
  // across the whole window — that was the CI flake. The subscriber
  // fires synchronously inside set(), so it can never miss the entry.
  await page.evaluate((id) => {
    const w = window as unknown as { __rts: StoreBridge; __flashSeen: boolean };
    w.__flashSeen = false;
    w.__rts.store.subscribe((s) => {
      if (s.unitFlashes[id] !== undefined) w.__flashSeen = true;
    });
    if (w.__rts.store.getState().unitFlashes[id] !== undefined) w.__flashSeen = true;
  }, ids.dummy);

  const defPt = await page.evaluate((id) => {
    const b = (window as unknown as { __rts: StoreBridge & ProjectBridge }).__rts;
    const u = b.store.getState().entitiesById.get(id)!;
    return b.project(u.position.x, 0.4, u.position.z);
  }, ids.dummy);

  // Baseline: defender box before any hit (sim frozen, no emissive).
  const base = await meanBrightness(page, await page.screenshot(), defPt, 22);
  await page.screenshot({ path: testInfo.outputPath('hit-feedback-before.png') });

  // 2) Resume: the first hit lands on the first tick; the observer
  //    installed above records the flash synchronously — no polling
  //    window to miss.
  await page.keyboard.press('p');
  await waitPhase(page, 'playing');
  await page.waitForFunction(() => (window as unknown as { __flashSeen: boolean }).__flashSeen, {
    timeout: 30_000,
  });

  // 3) Freeze again: sim time stops, the flash keeps intensity 1.0 and the
  //    next rendered frames show it — deterministic screenshot.
  await page.keyboard.press('p');
  await waitPhase(page, 'paused');
  await page.waitForTimeout(600);

  const flash = await meanBrightness(page, await page.screenshot(), defPt, 22);
  await page.screenshot({ path: testInfo.outputPath('hit-feedback-flash.png') });
  expect(flash, 'hit flash must visibly brighten the defender').toBeGreaterThan(base);

  // 4) Resume: the remaining hits kill the dummy; the tick sweep removes
  //    the corpse after the fade window.
  await page.keyboard.press('p');
  await waitPhase(page, 'playing');
  await page.waitForFunction(
    (id) => !(window as unknown as { __rts: StoreBridge }).__rts.store.getState().entitiesById.has(id),
    ids.dummy,
    { timeout: 60_000 },
  );

  // No leaks: the dead unit's flash entry is gone (dropped on kill + pruned).
  const leak = await page.evaluate(
    (id) => (window as unknown as { __rts: StoreBridge }).__rts.store.getState().unitFlashes[id] !== undefined,
    ids.dummy,
  );
  expect(leak).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('hit-feedback-after.png') });
});