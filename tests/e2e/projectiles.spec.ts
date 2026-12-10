// ============================================================
// #47: Archer-Projektile — der Pfeil ist zwischen Schütze und Ziel
// sichtbar (Screenshot-Zeitreihe + Pixelmessung) und der Damage
// schlägt erst nach der Flugzeit ein.
//
// Gleiche race-freie Schema wie hit-feedback.spec.ts (Software-
// Rendering ~4.5 FPS, ein Tick ~220 ms):
//   1. PAUSIEREN, dann Duell anordnen — deterministische Basis.
//   2. Ent pausieren; ein page-seitiger Store-Subscriber pausiert
//      die Sim synchron, sobald der Pfeil klar mid-flight ist
//      (t >= 0.25) — der Flug friert ein, der Screenshot zeigt ihn.
//   3. Pixelmessung: denselben eingefrorenen Moment zweimal
//      fotografieren — einmal mit Pfeil, einmal mit temporär
//      geleertem projectiles-Array (der ProjectilesLayer-Layer
//      liest getState() pro Frame → der Pfeil verschwindet ohne
//      React-Re-Render). Nur-Unterschied = der Pfeil → der
//      Helligkeits delta ist der Pfeil. Danach wird das Array
//      wieder gefüllt, die Sim entpausiert und der Pfeil schlägt
//      ein (Damage-Landing, E2E-Version des Fake-Clock-Tests).
// ============================================================
import { test, expect, type Page } from '@playwright/test';
import { gotoAndStart } from '../helpers/appSession';

interface EntityLike {
  type: string;
  position: { x: number; y: number; z: number };
  hp: number;
  maxHp: number;
}

interface ProjectileLike {
  id: string;
  sourceId: string;
  targetId: string;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  launchedAtS: number;
  durationMs: number;
  damage: number;
}

interface StateLike {
  entitiesById: Map<string, EntityLike>;
  projectiles: ProjectileLike[];
  matchElapsedSeconds: number;
  phaseConfig: { phase: string };
  addUnit: (opts: Record<string, unknown>) => string;
  attackUnit: (unitId: string, targetId: string) => boolean;
  setGraphics: (patch: Record<string, unknown>) => void;
  handleKey: (key: string) => void;
}

type StoreBridge = {
  store: {
    getState: () => StateLike;
    subscribe: (fn: (s: StateLike) => void) => () => void;
  };
};
type ProjectBridge = { project: (x: number, y: number, z: number) => { x: number; y: number } };

/** Decode the PNG screenshot in-page; return the mean brightness
 *  ((r+g+b)/3 averaged over the box) around the projected point.
 *  (Shared logic with hit-feedback.spec.ts — kept local on purpose.) */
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

test('archer arrow is visible in flight and the damage lands after the flight time', async ({ page }, testInfo) => {
  await gotoAndStart(page);

  // CI has no GPU (software rasterization) — pin quality to 'low' so the
  // duel runs at the speed the harness was tuned at (same guard as #28).
  await page.waitForFunction(() => !!(window as unknown as { __rts?: { store?: unknown } }).__rts?.store);
  await page.evaluate(() => {
    const b = (window as unknown as { __rts: StoreBridge }).__rts;
    b.store.getState().setGraphics({ quality: 'low' });
  });

  // 1) Pause FIRST, then order the duel — deterministic baseline.
  await page.keyboard.press('p');
  await waitPhase(page, 'paused');

  const ids = await page.evaluate(() => {
    const b = (window as unknown as { __rts: StoreBridge & ProjectBridge }).__rts;
    const s = b.store.getState();
    // Archer at the proven duel spot, dummy 3 units north → flight
    // 150 ms (3 / PROJECTILE_SPEED 20). The dummy is a lumberjack
    // (no combat stats, the AI never commands it) with noAutoGather
    // so it stands exactly where it spawned (pattern from #28).
    const archer = s.addUnit({ unitType: 'archer', faction: 'player_1', position: { x: 25, y: 0, z: 20 } });
    const dummy = s.addUnit({ unitType: 'lumberjack', faction: 'neutral_ai', position: { x: 25, y: 0, z: 23 } });
    (b.store.getState().entitiesById.get(dummy) as { noAutoGather?: boolean }).noAutoGather = true;
    const ordered = b.store.getState().attackUnit(archer, dummy);
    const dummyHp = (b.store.getState().entitiesById.get(dummy) as EntityLike).hp;
    return { archer, dummy, ordered, dummyHp };
  });
  expect(ids.ordered, 'attackUnit must accept the enemy duel').toBe(true);
  await page.screenshot({ path: testInfo.outputPath('projectiles-before.png') });

  // Race-free mid-flight observer: the subscriber fires inside set(), so
  // it can never miss the window. t >= 0.25 guarantees the arrow is
  // clearly off the muzzle; since dt is clamped to 0.1 s the pause
  // always lands before t reaches 1 (the arrow cannot land first).
  await page.evaluate((id) => {
    const w = window as unknown as { __rts: StoreBridge; __projSeen: boolean };
    w.__projSeen = false;
    w.__rts.store.subscribe((s) => {
      if (w.__projSeen) return;
      for (const p of s.projectiles) {
        if (p.sourceId !== id) continue;
        const t = ((s.matchElapsedSeconds - p.launchedAtS) * 1000) / p.durationMs;
        if (t >= 0.25) {
          w.__projSeen = true;
          w.__rts.store.getState().handleKey('p'); // freeze the flight
          return;
        }
      }
    });
  }, ids.archer);

  // 2) Resume. No waitPhase('playing') in between (same reasoning as
  //    #28): __projSeen is the proof the sim ran and the arrow flew.
  await page.keyboard.press('p');
  await page.waitForFunction(() => (window as unknown as { __projSeen: boolean }).__projSeen, {
    timeout: 30_000,
  });
  await waitPhase(page, 'paused'); // observer already paused — confirmation only
  await page.waitForTimeout(600); // let a few frames render the frozen arrow

  // Where is the arrow? Exact position from the frozen state, same arc
  // formula as ProjectilesLayer (ARC must match main.tsx).
  const arrow = await page.evaluate((id) => {
    const b = (window as unknown as { __rts: StoreBridge & ProjectBridge }).__rts;
    const s = b.store.getState();
    const p = s.projectiles.find((pr) => pr.sourceId === id);
    if (!p) return null;
    const ARC = 0.4; // keep in sync with ProjectilesLayer in main.tsx
    const t = Math.min(Math.max(((s.matchElapsedSeconds - p.launchedAtS) * 1000) / p.durationMs, 0), 1);
    const world = {
      x: p.from.x + (p.to.x - p.from.x) * t,
      y: p.from.y + (p.to.y - p.from.y) * t + ARC * Math.sin(Math.PI * t),
      z: p.from.z + (p.to.z - p.from.z) * t,
    };
    return { ...b.project(world.x, world.y, world.z), t, targetId: p.targetId };
  }, ids.archer);
  expect(arrow, 'the arrow must be in flight when the observer paused').not.toBeNull();
  expect(arrow!.targetId).toBe(ids.dummy);

  // 3) Pixel proof: same frozen moment, with vs. without the arrow.
  //    Hiding = temporarily emptying the projectiles array in place —
  //    ProjectilesLayer reads getState() every frame, so the arrow
  //    disappears without any React involvement; the sim is paused, so
  //    nothing else can change. The shot object is captured on window
  //    first and pushed back right after, so the impact still resolves
  //    on resume.
  const withArrow = await meanBrightness(page, await page.screenshot(), arrow!, 14);
  await page.screenshot({ path: testInfo.outputPath('projectiles-flight.png') });

  await page.evaluate(() => {
    const w = window as unknown as { __rts: StoreBridge; __capturedShot: ProjectileLike | null };
    const s = w.__rts.store.getState();
    const arr = s.projectiles as ProjectileLike[];
    w.__capturedShot = arr[0] ?? null; // keep the same object reference
    arr.length = 0;
  });
  await page.waitForTimeout(400); // a few frames without the arrow
  const withoutArrow = await meanBrightness(page, await page.screenshot(), arrow!, 14);
  await page.screenshot({ path: testInfo.outputPath('projectiles-hidden.png') });

  await page.evaluate(() => {
    const w = window as unknown as { __rts: StoreBridge; __capturedShot: ProjectileLike | null };
    const s = w.__rts.store.getState();
    if (w.__capturedShot) (s.projectiles as ProjectileLike[]).push(w.__capturedShot);
    w.__capturedShot = null;
  });

  expect(
    withArrow,
    'the arrow must visibly brighten the midpoint between archer and target',
  ).toBeGreaterThan(withoutArrow);

  // 4) Restore + resume: the arrow lands and the damage arrives.
  //    CombatSystem's cooldown is Date.now()-based, and the long pause
  //    above let it expire — so on resume the archer would keep volleying.
  //    A second subscriber freezes the sim on the FIRST impact: the hp
  //    drop is noticed at the next tick's matchElapsed set(), which runs
  //    before combatPhase could fire another arrow — exactly one arrow
  //    has landed when the freeze takes hold.
  await page.evaluate(({ id, hp }) => {
    const w = window as unknown as { __rts: StoreBridge; __landedSeen: boolean };
    w.__landedSeen = false;
    w.__rts.store.subscribe((s) => {
      if (w.__landedSeen) return;
      const e = s.entitiesById.get(id);
      if (e && e.hp < hp) {
        w.__landedSeen = true;
        w.__rts.store.getState().handleKey('p'); // freeze right after impact
      }
    });
  }, { id: ids.dummy, hp: ids.dummyHp });

  await page.keyboard.press('p');
  // NO waitPhase('playing') here (same race as #28): the impact freeze
  // can flip playing→paused within a couple of ticks, before the poll
  // sees 'playing'. __landedSeen below is the proof the sim ran.
  await page.waitForFunction(() => (window as unknown as { __landedSeen: boolean }).__landedSeen, {
    timeout: 60_000,
  });
  await waitPhase(page, 'paused'); // impact freeze — confirmation only
  await page.waitForTimeout(400); // let the hit flash render

  await page.screenshot({ path: testInfo.outputPath('projectiles-after.png') });

  // Exactly one arrow landed = archer damage 8. The flight-time
  // precision is proven by the fake-clock unit test; here we prove the
  // landing end-to-end in the real browser.
  const landed = await page.evaluate(
    (id) => {
      const e = (window as unknown as { __rts: StoreBridge }).__rts.store.getState().entitiesById.get(id);
      return e ? e.hp : -1;
    },
    ids.dummy,
  );
  expect(ids.dummyHp - landed).toBe(8);
});