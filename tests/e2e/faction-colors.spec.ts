// ============================================================
// Three.js RTS Game — E2E: faction colours (#24, Epic 5)
//
// Strategy (reference-free pixel check):
//  1. seedWorld places the player town center at (16,16) and the
//     AI town center at the farthest passable cell — both static,
//  2. pause + hide DOM overlays, centre the camera between both TCs,
//  3. screenshot once, decode in-page and count pixels close to each
//     faction plinth colour (RGB distance ≤ 75) inside a box around
//     each projected base: player TC blue, AI TC red,
//  4. toggle the colourblind palette via the store — both plinths
//     must switch to the Okabe-Ito set (#0072B2 / #D55E00) and the
//     default-palette colours must vanish from the boxes.
// Unit-level colour data is covered by tests/FactionColorsTests.
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

const TOL = 45 // RGB distance tolerance — see the rendered-reference note below
const BOX = 16 // ±px box around the projected plinth centre

interface Counts {
  blue: number
  red: number
  okabe: number
  verm: number
}

/**
 * Rendered plinth colours, measured via pixel forensics (the scene's
 * directional + hemisphere light darkens the albedo roughly 0.8×).
 * These are NOT the albedo hex values: under scene lighting the two
 * blues land ~73 apart and the two reds ~48 apart, so TOL 45 keeps
 * every pair mutually exclusive (min cross-distance 48 > 45).
 */
const REFS: [number, number, number][] = [
  [56, 123, 176], // #4A90D9 default blue, rendered
  [211, 47, 47], // #EF4444 default red, rendered
  [0, 89, 144], // #0072B2 Okabe-Ito blue, rendered
  [191, 72, 11], // #D55E00 Okabe-Ito vermillion, rendered
]

/**
 * Decode a PNG screenshot in-page and count, per point, the pixels
 * within TOL of each reference colour inside a ±BOX px box.
 */
async function decodeCounts(page: Page, buf: Buffer, points: { x: number; y: number }[]): Promise<Counts[]> {
  const b64 = buf.toString('base64')
  return page.evaluate(
    async ({ data, pts, tol, box, refs }) => {
      const res = await fetch('data:image/png;base64,' + data)
      const bmp = await createImageBitmap(await res.blob())
      const c = new OffscreenCanvas(bmp.width, bmp.height)
      const ctx = c.getContext('2d')
      if (!ctx) throw new Error('no 2d context')
      ctx.drawImage(bmp, 0, 0)
      const { data: px } = ctx.getImageData(0, 0, c.width, c.height)
      return pts.map((p) => {
        const counts = [0, 0, 0, 0]
        const x0 = Math.max(0, Math.round(p.x) - box)
        const x1 = Math.min(c.width - 1, Math.round(p.x) + box)
        const y0 = Math.max(0, Math.round(p.y) - box)
        const y1 = Math.min(c.height - 1, Math.round(p.y) + box)
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const i = (y * c.width + x) * 4
            const r = px[i]
            const g = px[i + 1]
            const b = px[i + 2]
            refs.forEach((ref, k) => {
              if (Math.hypot(r - ref[0], g - ref[1], b - ref[2]) <= tol) counts[k]++
            })
          }
        }
        return { blue: counts[0], red: counts[1], okabe: counts[2], verm: counts[3] }
      })
    },
    { data: b64, pts: points, tol: TOL, box: BOX, refs: REFS },
  )
}

test('player vs AI buildings are colour-coded; colourblind toggle switches the palette (#24)', async ({ page }) => {
  await gotoAndStart(page)
  await page.keyboard.press('p') // pause: deterministic scene
  await page.waitForTimeout(300)

  // DOM overlays (minimap/HUD) must not leak pixels into the crops.
  await page.evaluate(() => {
    for (const sel of ['[data-testid="rts-minimap"]', '[data-testid="rts-hud-overlay"]']) {
      const el = document.querySelector(sel) as HTMLElement | null
      if (el) el.style.display = 'none'
    }
    // #80: der KI-Town-Center liegt outside der Spieler-Sichtlinie und wird vom
    // Nebel verborgen. Dieser Test zählt die Sockel-Pixel BEIDER Fraktionen, also
    // geht der Nebel vorher aus (das Fog-Gate selbst deckt fog-of-war.spec.ts ab).
    const w = window as unknown as {
      __rts?: { store: { getState(): { setGraphics: (p: Record<string, unknown>) => void } } }
    }
    w.__rts?.store.getState().setGraphics({ fogOfWar: false })
  })

  // 1) Locate both town centers, centre the camera between them.
  const info = await page.evaluate(() => {
    const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
    const state = s.store.getState() as {
      entitiesById: Map<string, { type: string; buildingType?: string; faction: string; position: { x: number; z: number } }>
      setCameraFocus: (p: { x: number; z: number }) => void
    }
    const tcs = [...state.entitiesById.values()].filter(
      (e) => e.type === 'building' && e.buildingType === 'towncenter',
    )
    const player = tcs.find((e) => e.faction === 'player_1')
    const ai = tcs.find((e) => e.faction === 'neutral_ai')
    if (!player || !ai) return null
    state.setCameraFocus({
      x: (player.position.x + ai.position.x) / 2,
      z: (player.position.z + ai.position.z) / 2,
    })
    return { p: player.position, a: ai.position }
  })
  expect(info, 'seedWorld must place a player and an AI town center').not.toBeNull()

  await page.waitForTimeout(400) // camera one-shot settles

  // 2) Project both plinth centres. The start camera is close (#30), so
  //    the two far-apart TCs may not fit — zoom out (wheel over the
  //    canvas) until both project on screen, self-calibrating.
  await page.mouse.move(550, 360)
  let pts: { x: number; y: number }[] = []
  for (let i = 0; i < 15; i++) {
    pts = await page.evaluate(
      ({ p, a }) => {
        const s = (window as unknown as { __rts: { project: (x: number, y: number, z: number) => { x: number; y: number } } }).__rts
        return [s.project(p.x, 0.11, p.z), s.project(a.x, 0.11, a.z)]
      },
      info as { p: { x: number; z: number }; a: { x: number; z: number } },
    )
    const onScreen = pts.every((pt) => pt.x > 0 && pt.x < 1100 && pt.y > 0 && pt.y < 700)
    if (onScreen) break
    await page.mouse.wheel(0, 240) // zoom out one step
    await page.waitForTimeout(200)
  }
  for (const [i, pt] of pts.entries()) {
    expect(pt.x, `TC ${i} projection x on screen`).toBeGreaterThan(0)
    expect(pt.x, `TC ${i} projection x on screen`).toBeLessThan(1100)
    expect(pt.y, `TC ${i} projection y on screen`).toBeGreaterThan(0)
    expect(pt.y, `TC ${i} projection y on screen`).toBeLessThan(700)
  }
  // Park the cursor on empty ground so no hover tooltip leaks into the crops.
  await page.mouse.move(5, 5)
  await page.waitForTimeout(150)

  // 3) Default palette: player TC blue, AI TC red — and no cross bleed.
  let counts = await decodeCounts(page, await page.screenshot(), pts)
  expect(counts[0].blue, 'player TC plinth must render blue').toBeGreaterThanOrEqual(25)
  expect(counts[0].red, 'player TC box must not contain AI red').toBeLessThanOrEqual(2)
  expect(counts[1].red, 'AI TC plinth must render red').toBeGreaterThanOrEqual(25)
  expect(counts[1].blue, 'AI TC box must not contain player blue').toBeLessThanOrEqual(2)

  // 4) Toggle the colourblind palette → Okabe-Ito colours replace both.
  const before = counts
  await page.evaluate(() => {
    const s = (window as unknown as { __rts: { store: { getState: () => { setAccessibility: (p: { colorblindPalette: string }) => void } } } }).__rts
    s.store.getState().setAccessibility({ colorblindPalette: 'okabe-ito' })
  })
  await page.waitForTimeout(300)
  counts = await decodeCounts(page, await page.screenshot(), pts)
  expect(counts[0].okabe, 'player TC must switch to Okabe-Ito blue').toBeGreaterThanOrEqual(25)
  // #78: patch-based terrain can put a water patch inside the crop box, and
  // rendered water sits within TOL of the default-blue reference. Water is
  // static across the toggle, so assert the plinth replacement as a delta
  // instead of a zero: the plinth's own blue pixels must be gone.
  expect(before[0].blue - counts[0].blue, 'player plinth blue must be replaced by Okabe-Ito').toBeGreaterThanOrEqual(23)
  expect(counts[1].verm, 'AI TC must switch to Okabe-Ito vermillion').toBeGreaterThanOrEqual(25)
  expect(before[1].red - counts[1].red, 'AI plinth red must be replaced by Okabe-Ito').toBeGreaterThanOrEqual(23)
})