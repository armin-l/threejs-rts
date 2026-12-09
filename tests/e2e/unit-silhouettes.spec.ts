// ============================================================
// Three.js RTS Game — E2E: unit silhouettes (#26, Epic 5)
//
// Strategy:
//  1. pause, hide DOM overlays, spawn one unit of each store type
//     ('worker' | 'lumberjack' | 'warrior' | 'archer' | 'sapper')
//     in a row on open ground (noAutoGather + pause keeps them at
//     their spawn points), centre the camera on the row and zoom
//     in with the wheel,
//  2. project every unit centre, screenshot once, decode in-page
//     and count the five accent-tool discriminator colours inside
//     a box around each unit:
//       box[i]: own accent ≥ threshold, every other accent ≤ 2.
//
// Accent albedos come from UNIT_ACCENTS (UnitVisuals.ts); refs
// below are ~0.85× albedo estimates (scene lights darken) —
// calibrated against the rendered pixels, TOL 40 keeps the five
// discriminators mutually exclusive (pairwise ≥ 88 rendered).
// Unit-level part contracts: tests/UnitVisualsTests.
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

const BOX = 24 // ±px box around the projected unit centre (tools sit
// offset from the body centre — a too-tight crop clips them)
const TOL = 40 // RGB distance — see header note

/** Spawn row: five kinds, 4u apart on open ground (z=32). */
const KINDS = ['worker', 'lumberjack', 'warrior', 'archer', 'sapper'] as const
const ROW_Z = 32
const rowX = (i: number) => 14 + i * 4

/** Accent discriminator refs (~0.85× UNIT_ACCENTS albedo). */
const REFS: [number, number, number][] = [
  [197, 164, 95], // worker wedge, #E8C170
  [196, 107, 29], // lumberjack axe, #E67E22
  [181, 184, 187], // warrior sword, #D5D8DC
  [217, 38, 127], // archer bow, #FF2D95 rendered at ~0.85x
  [121, 58, 147], // sapper barrel, #8E44AD
]

async function decodeCounts(page: Page, buf: Buffer, points: { x: number; y: number }[]) {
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
        const counts = refs.map(() => 0)
        for (let y = Math.max(0, Math.round(p.y) - box); y <= Math.min(c.height - 1, Math.round(p.y) + box); y++) {
          for (let x = Math.max(0, Math.round(p.x) - box); x <= Math.min(c.width - 1, Math.round(p.x) + box); x++) {
            const i = (y * c.width + x) * 4
            const r = px[i]
            const g = px[i + 1]
            const b = px[i + 2]
            refs.forEach((ref, k) => {
              if (Math.hypot(r - ref[0], g - ref[1], b - ref[2]) <= tol) counts[k]++
            })
          }
        }
        return counts
      })
    },
    { data: b64, pts: points, tol: TOL, box: BOX, refs: REFS },
  )
}

test('five unit types render distinct silhouettes (#26)', async ({ page }) => {
  await gotoAndStart(page)
  await page.keyboard.press('p') // pause: deterministic scene, no auto-gather walks
  await page.waitForTimeout(300)

  // DOM overlays (minimap/HUD) must not leak pixels into the crops.
  await page.evaluate(() => {
    for (const sel of ['[data-testid="rts-minimap"]', '[data-testid="rts-hud-overlay"]']) {
      const el = document.querySelector(sel) as HTMLElement | null
      if (el) el.style.display = 'none'
    }
  })

  // 1) Spawn one unit of each kind in a row, centre the camera.
  const positions = await page.evaluate(
    ({ kinds, rowZ, x0, step }) => {
      const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
      const state = s.store.getState() as {
        addUnit: (opts: Record<string, unknown>) => string
        setCameraFocus: (p: { x: number; z: number }) => void
      }
      const pts = kinds.map((_, i) => ({ x: x0 + i * step, z: rowZ }))
      for (const [i, p] of pts.entries()) {
        state.addUnit({
          unitType: kinds[i],
          position: { x: p.x, y: 0, z: p.z },
          noAutoGather: true, // stay put even if unpaused later
        })
      }
      state.setCameraFocus({ x: x0 + (kinds.length - 1) * step * 0.5, z: rowZ })
      return pts
    },
    { kinds: KINDS, rowZ: ROW_Z, x0: rowX(0), step: 4 },
  )

  await page.waitForTimeout(400) // camera one-shot settles

  // 2) Zoom in so the small units cover enough pixels for the check.
  await page.mouse.move(550, 350)
  for (let i = 0; i < 7; i++) {
    await page.mouse.wheel(0, -200)
    await page.waitForTimeout(120)
  }
  await page.waitForTimeout(300)

  // 2b) Park the mouse far from the row: the hover tooltip (drei Html,
  // pointer-events:none) would otherwise cover the units and poison
  // the pixel counts (it rendered as a dark rgba(15,15,25,0.9) box).
  await page.mouse.move(60, 640)
  await page.waitForTimeout(350)
  expect(
    await page.evaluate(() => document.querySelector('.rts-tooltip') !== null),
    'hover tooltip must be gone before measuring',
  ).toBe(false)

  // 3) Project every unit centre; all must be on screen.
  const pts = await page.evaluate(
    ({ positions }) => {
      const s = (window as unknown as { __rts: { project: (x: number, y: number, z: number) => { x: number; y: number } } }).__rts
      return positions.map((p) => s.project(p.x, 0.45, p.z))
    },
    { positions },
  )
  for (const [i, pt] of pts.entries()) {
    expect(pt.x, `unit ${KINDS[i]} projection x on screen`).toBeGreaterThan(0)
    expect(pt.x, `unit ${KINDS[i]} projection x on screen`).toBeLessThan(1100)
    expect(pt.y, `unit ${KINDS[i]} projection y on screen`).toBeGreaterThan(0)
    expect(pt.y, `unit ${KINDS[i]} projection y on screen`).toBeLessThan(700)
  }

  // 4) Each box shows its own accent, none of the others.
  const counts = await decodeCounts(page, await page.screenshot(), pts)
  for (let i = 0; i < KINDS.length; i++) {
    expect(counts[i][i], `${KINDS[i]} box must show its own accent tool`).toBeGreaterThanOrEqual(10)
    for (let j = 0; j < KINDS.length; j++) {
      if (j !== i) {
        expect(counts[i][j], `${KINDS[i]} box must not contain ${KINDS[j]} accent`).toBeLessThanOrEqual(2)
      }
    }
  }
})