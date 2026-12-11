// ============================================================
// Three.js RTS Game — E2E: camera centring + keyboard panning (#30)
//
// 1. After the menu start the map centre must project onto the canvas
//    centre — the old (0,0,0) target pointed the start view at the map
//    corner (terrain sat outside the focus).
// 2. Holding ArrowRight pans the orbit target screen-right (from the
//    isometric start view that is the (+x, −z) direction) and the
//    target stays inside the map span.
// 3. Holding ArrowLeft long enough clamps the target at the map edge —
//    panning can never leave the terrain.
//
// #79: the map size is a match parameter (menu presets 64/96/128,
// default 96) — the span is read from the store instead of hardcoded.
//
// Unit-level logic (axis mapping, zoom-scaled speed, clamping) is
// covered by tests/CameraPanTests.
// ============================================================

import { test, expect } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

interface Bridge {
  project: (x: number, y: number, z: number) => { x: number; y: number }
  getCameraTarget: () => { x: number; z: number } | null
  store: { getState: () => { terrain: { gridSize: number; cellSize: number } } }
}

declare global {
  interface Window {
    __rts?: Bridge
  }
}

async function boot(page: import('@playwright/test').Page) {
  await gotoAndStart(page)
  await page.waitForFunction(() => window.__rts?.getCameraTarget != null)
  await page.waitForTimeout(300) // let the mount-centring effect settle
}

/** World span (gridSize * cellSize) — #79 made it a match parameter. */
async function worldSpan(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => {
    const s = window.__rts!.store.getState()
    return s.terrain.gridSize * s.terrain.cellSize
  })
}

test('start view centres on the map (#30)', async ({ page }) => {
  await boot(page)
  const span = await worldSpan(page)
  const res = await page.evaluate((s) => {
    return {
      target: window.__rts!.getCameraTarget(),
      centre: window.__rts!.project(s / 2, 0, s / 2),
    }
  }, span)
  const box = (await page.getByTestId('rts-canvas').boundingBox())!
  // The orbit target sits on the map centre…
  expect(res.target!.x).toBeCloseTo(span / 2, 0)
  expect(res.target!.z).toBeCloseTo(span / 2, 0)
  // …and the centre projects onto the canvas centre (OrbitControls keeps
  // the target centred — the terrain fills the viewport, not the corner).
  // project() returns canvas-local px; the testid box matches the canvas.
  expect(Math.abs(res.centre.x - box.width / 2)).toBeLessThan(10)
  expect(Math.abs(res.centre.y - box.height / 2)).toBeLessThan(10)
})

test('arrow keys pan the camera target (#30)', async ({ page }) => {
  await boot(page)
  const span = await worldSpan(page)
  const before = await page.evaluate(() => window.__rts!.getCameraTarget()!)
  // Isometric start view: camera sits south-east of the centre, so
  // screen-right is the (+x, −z) direction.
  await page.keyboard.down('ArrowRight')
  await page.waitForTimeout(500)
  await page.keyboard.up('ArrowRight')
  await page.waitForTimeout(150)
  const after = await page.evaluate(() => window.__rts!.getCameraTarget()!)
  const dx = after.x - before.x
  const dz = after.z - before.z
  const moved = Math.hypot(dx, dz)
  expect(moved).toBeGreaterThan(1) // clearly moved, not jitter
  expect(dx / moved).toBeGreaterThan(0.5) // ≈ screen-right direction
  expect(dz / moved).toBeLessThan(-0.5)
  // Still inside the map.
  expect(after.x).toBeGreaterThanOrEqual(0)
  expect(after.x).toBeLessThanOrEqual(span)
  expect(after.z).toBeGreaterThanOrEqual(0)
  expect(after.z).toBeLessThanOrEqual(span)
})

test('panning clamps at the map edge (#30)', async ({ page }) => {
  await boot(page)
  const span = await worldSpan(page)
  // ArrowLeft pans towards (−x, +z) — from the centre that runs into the
  // (0, span) corner. Pan speed is zoom-scaled, not map-scaled, so bigger
  // maps need a longer hold: press until the target stops moving (clamp)
  // or a sane cap is reached.
  let t = await page.evaluate(() => window.__rts!.getCameraTarget()!)
  for (let i = 0; i < 30; i++) {
    await page.keyboard.down('ArrowLeft')
    await page.waitForTimeout(500)
    await page.keyboard.up('ArrowLeft')
    await page.waitForTimeout(100)
    const next = await page.evaluate(() => window.__rts!.getCameraTarget()!)
    if (Math.abs(next.x - t.x) < 0.05 && Math.abs(next.z - t.z) < 0.05) break // clamped
    t = next
  }
  expect(t.x).toBeCloseTo(0, 1)
  expect(t.z).toBeCloseTo(span, 1)
})