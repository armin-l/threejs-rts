// ============================================================
// Three.js RTS Game — E2E: Fog of War concealment (#80, #27a)
//
// Strategy:
//  1. pause (deterministic scene), hide DOM overlays,
//  2. spawn two ENEMY archers (faction neutral_ai, noAutoGather):
//       - one inside the player's vision (near the town centre at
//         (16.5, 16.5), vision radius 8 → cell (20, 20) is covered),
//       - one far outside every player footprint ((45.5, 45.5)),
//  3. centre the camera on each archer in turn (same zoom) and count
//     the archer-bow accent discriminator in a box around the
//     projected centre (refs/TOL as in unit-silhouettes.spec.ts):
//       visible enemy   → accent ≥ 10 (the enemy IS drawn),
//       concealed enemy → accent ≤ 2  (outside vision: not drawn).
//
// The store-level visibility logic (spawn/move/death/demolition) is
// covered by tests/VisibilitySystemTests.test.ts; this test proves the
// render gate consumes it.
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

const BOX = 24 // ±px box around the projected unit centre
const TOL = 40 // RGB distance — same calibration as unit-silhouettes
/** Archer bow accent (~0.85× UNIT_ACCENTS albedo, see unit-silhouettes). */
const REF: [number, number, number] = [217, 38, 127]

/** Enemy archer inside the player's town-centre vision (r=8 around 16,16). */
const VISIBLE_POS = { x: 20.5, z: 20.5 }
/** Enemy archer far outside every player footprint. */
const HIDDEN_POS = { x: 45.5, z: 45.5 }

async function accentCount(page: Page, buf: Buffer, pt: { x: number; y: number }) {
  const b64 = buf.toString('base64')
  return page.evaluate(
    async ({ data, p, tol, box, ref }) => {
      const res = await fetch('data:image/png;base64,' + data)
      const bmp = await createImageBitmap(await res.blob())
      const c = new OffscreenCanvas(bmp.width, bmp.height)
      const ctx = c.getContext('2d')
      if (!ctx) throw new Error('no 2d context')
      ctx.drawImage(bmp, 0, 0)
      const { data: px } = ctx.getImageData(0, 0, c.width, c.height)
      let n = 0
      for (let y = Math.max(0, Math.round(p.y) - box); y <= Math.min(c.height - 1, Math.round(p.y) + box); y++) {
        for (let x = Math.max(0, Math.round(p.x) - box); x <= Math.min(c.width - 1, Math.round(p.x) + box); x++) {
          const i = (y * c.width + x) * 4
          if (Math.hypot(px[i] - ref[0], px[i + 1] - ref[1], px[i + 2] - ref[2]) <= tol) n++
        }
      }
      return n
    },
    { data: b64, p: pt, tol: TOL, box: BOX, ref: REF },
  )
}

test('enemy archers outside vision are concealed, inside vision render (#80)', async ({ page }) => {
  await gotoAndStart(page)
  await page.keyboard.press('p') // pause: deterministic scene, no movement
  await page.waitForTimeout(300)

  // DOM overlays (minimap/HUD) must not leak pixels into the crops.
  await page.evaluate(() => {
    for (const sel of ['[data-testid="rts-minimap"]', '[data-testid="rts-hud-overlay"]']) {
      const el = document.querySelector(sel) as HTMLElement | null
      if (el) el.style.display = 'none'
    }
  })

  // 1) Spawn the two enemy archers.
  await page.evaluate(
    ({ vis, hid }) => {
      const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
      const state = s.store.getState() as {
        addUnit: (opts: Record<string, unknown>) => string
      }
      for (const p of [vis, hid]) {
        state.addUnit({
          unitType: 'archer',
          faction: 'neutral_ai',
          position: { x: p.x, y: 0, z: p.z },
          noAutoGather: true,
        })
      }
    },
    { vis: VISIBLE_POS, hid: HIDDEN_POS },
  )
  await page.waitForTimeout(400) // entityVersion re-render settles

  // Park the mouse far from any unit: the hover tooltip would poison the crops.
  await page.mouse.move(60, 640)

  // 2) Zoom to the silhouette-test level once; reuse for both phases.
  await page.mouse.move(550, 350)
  for (let i = 0; i < 7; i++) {
    await page.mouse.wheel(0, -200)
    await page.waitForTimeout(120)
  }
  await page.mouse.move(60, 640)
  await page.waitForTimeout(300)

  // Phase A: the VISIBLE enemy archer must render (accent ≥ 10).
  await page.evaluate((p) => {
    const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
    ;(s.store.getState() as { setCameraFocus: (q: { x: number; z: number }) => void }).setCameraFocus({ x: p.x, z: p.z })
  }, VISIBLE_POS)
  await page.waitForTimeout(400)
  const ptA = await page.evaluate(
    (p) => {
      const s = (window as unknown as { __rts: { project: (x: number, y: number, z: number) => { x: number; y: number } } }).__rts
      return s.project(p.x, 0.45, p.z)
    },
    VISIBLE_POS,
  )
  expect(ptA.x, 'visible archer on screen').toBeGreaterThan(0)
  expect(ptA.x, 'visible archer on screen').toBeLessThan(1100)
  expect(ptA.y, 'visible archer on screen').toBeGreaterThan(0)
  expect(ptA.y, 'visible archer on screen').toBeLessThan(700)
  const countVisible = await accentCount(page, await page.screenshot(), ptA)
  expect(countVisible, 'enemy inside player vision must be drawn').toBeGreaterThanOrEqual(10)

  // Phase B: the CONCEALED enemy archer must NOT render (accent ≤ 2).
  await page.evaluate((p) => {
    const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
    ;(s.store.getState() as { setCameraFocus: (q: { x: number; z: number }) => void }).setCameraFocus({ x: p.x, z: p.z })
  }, HIDDEN_POS)
  await page.waitForTimeout(400)
  const ptB = await page.evaluate(
    (p) => {
      const s = (window as unknown as { __rts: { project: (x: number, y: number, z: number) => { x: number; y: number } } }).__rts
      return s.project(p.x, 0.45, p.z)
    },
    HIDDEN_POS,
  )
  expect(ptB.x, 'hidden archer on screen').toBeGreaterThan(0)
  expect(ptB.x, 'hidden archer on screen').toBeLessThan(1100)
  expect(ptB.y, 'hidden archer on screen').toBeGreaterThan(0)
  expect(ptB.y, 'hidden archer on screen').toBeLessThan(700)
  const countHidden = await accentCount(page, await page.screenshot(), ptB)
  expect(countHidden, 'enemy outside player vision must be concealed').toBeLessThanOrEqual(2)
})