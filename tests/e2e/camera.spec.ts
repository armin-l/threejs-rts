// ============================================================
// Three.js RTS Game — E2E: camera centring + keyboard panning (#30)
//
// 1. After the menu start the map centre (25,0,25) must project onto
//    the canvas centre — the old (0,0,0) target pointed the start view
//    at the map corner (terrain sat outside the focus).
// 2. Holding ArrowRight pans the orbit target screen-right (from the
//    isometric start view that is the (+x, −z) direction) and the
//    target stays inside the map span.
// 3. Holding ArrowLeft long enough clamps the target at the map edge —
//    panning can never leave the terrain.
//
// Unit-level logic (axis mapping, zoom-scaled speed, clamping) is
// covered by tests/CameraPanTests.
// ============================================================

import { test, expect } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

const SPAN = 50 // terrain: gridSize(50) * cellSize(1)

interface Bridge {
  project: (x: number, y: number, z: number) => { x: number; y: number }
  getCameraTarget: () => { x: number; z: number } | null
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

test('start view centres on the map (#30)', async ({ page }) => {
  await boot(page)
  const res = await page.evaluate((span) => {
    return {
      target: window.__rts!.getCameraTarget(),
      centre: window.__rts!.project(span / 2, 0, span / 2),
    }
  }, SPAN)
  const box = (await page.getByTestId('rts-canvas').boundingBox())!
  // The orbit target sits on the map centre…
  expect(res.target!.x).toBeCloseTo(SPAN / 2, 0)
  expect(res.target!.z).toBeCloseTo(SPAN / 2, 0)
  // …and the centre projects onto the canvas centre (OrbitControls keeps
  // the target centred — the terrain fills the viewport, not the corner).
  // project() returns canvas-local px; the testid box matches the canvas.
  expect(Math.abs(res.centre.x - box.width / 2)).toBeLessThan(10)
  expect(Math.abs(res.centre.y - box.height / 2)).toBeLessThan(10)
})

test('arrow keys pan the camera target (#30)', async ({ page }) => {
  await boot(page)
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
  expect(after.x).toBeLessThanOrEqual(SPAN)
  expect(after.z).toBeGreaterThanOrEqual(0)
  expect(after.z).toBeLessThanOrEqual(SPAN)
})

test('panning clamps at the map edge (#30)', async ({ page }) => {
  await boot(page)
  // ArrowLeft pans towards (−x, +z) — from the centre that runs into the
  // (0, 50) corner; hold long enough to overshoot and verify the clamp.
  await page.keyboard.down('ArrowLeft')
  await page.waitForTimeout(2500)
  await page.keyboard.up('ArrowLeft')
  await page.waitForTimeout(150)
  const t = await page.evaluate(() => window.__rts!.getCameraTarget()!)
  expect(t.x).toBeCloseTo(0, 1)
  expect(t.z).toBeCloseTo(SPAN, 1)
})