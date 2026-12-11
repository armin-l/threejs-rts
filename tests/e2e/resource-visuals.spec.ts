// ============================================================
// Three.js RTS Game — E2E: resource node visuals (#25, Epic 5)
//
// Strategy:
//  1. seedWorld places one gold node at (12, 28) and one wood node
//     at (28, 12) — pause, hide DOM overlays, centre the camera
//     between both nodes and zoom in with the wheel (the nodes are
//     small; at default zoom they would cover too few pixels),
//  2. project both node centres, screenshot once, decode in-page and
//     count the two discriminator colours inside a box around each
//     node:
//       wood box: canopy green ≥ 25, crystal gold ≤ 2
//       gold box: crystal gold ≥ 25, canopy green ≤ 3
//
// The discriminators are the MEASURED rendered colours (scene lights
// darken albedo; the crystal's #FFA500 glow would contaminate any
// brown-trunk reference, so canopy green carries the wood side):
//   canopy green (59,168,69) = lit #40C057 canopy top — grass tops
//     out at G≤133, TOL 20 keeps them mutually exclusive;
//   crystal gold (214,183,47) = rendered #FFD700 octahedra, TOL 60.
// Unit-level part contracts: tests/ResourceVisualsTests.
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

const BOX = 20 // ±px box around the projected node centre
/** Per-reference RGB distance tolerances — see header note. */
const TOLS = [20, 60]

/** Rendered discriminator colours: canopy green / crystal gold. */
const REFS: [number, number, number][] = [
  [59, 168, 69], // lit #40C057 canopy top, rendered
  [214, 183, 47], // #FFD700 crystal, rendered
]

/**
 * #79 gold criterion: warm and highly saturated — r > g > b, S = (r-b)/r >= 0.7,
 * r >= 40. The old RGB-distance reference (tol 60) only matched the
 * tone-mapped-bright core of the crystals (~12 px): headless software
 * rendering shades the small octahedra to dark golden-browns (S >= 0.85,
 * hue 16-50 deg) that miss the fixed reference. The saturation form covers
 * both the bright CI tones and the dark software tones, while trunk brown
 * (#8B7355: S ~ 0.4, grass blue-greens: r is not the max, sky: b max, UI red
 * bars: g/r ~ 0.3 AND b/r ~ 0.35 -> excluded) stays out of the wood box.
 * Implemented inline in decodeCounts (page context cannot close over this).
 */

async function decodeCounts(page: Page, buf: Buffer, points: { x: number; y: number }[]) {
  const b64 = buf.toString('base64')
  return page.evaluate(
    async ({ data, pts, tols, box, refs }) => {
      const res = await fetch('data:image/png;base64,' + data)
      const bmp = await createImageBitmap(await res.blob())
      const c = new OffscreenCanvas(bmp.width, bmp.height)
      const ctx = c.getContext('2d')
      if (!ctx) throw new Error('no 2d context')
      ctx.drawImage(bmp, 0, 0)
      const { data: px } = ctx.getImageData(0, 0, c.width, c.height)
      return pts.map((p) => {
        const counts = [0, 0]
        const x0 = Math.max(0, Math.round(p.x) - box)
        for (let y = Math.max(0, Math.round(p.y) - box); y <= Math.min(c.height - 1, Math.round(p.y) + box); y++) {
          for (let x = x0; x <= Math.min(c.width - 1, Math.round(p.x) + box); x++) {
            const i = (y * c.width + x) * 4
            const r = px[i]
            const g = px[i + 1]
            const b = px[i + 2]
            // #79: green by reference distance, gold by the saturation form
            // (see isGoldPixel note above; inlined here for the page context).
            if (Math.hypot(r - refs[0][0], g - refs[0][1], b - refs[0][2]) <= tols[0]) counts[0]++
            else if (r >= 40 && r > g && g > b && (r - b) / r >= 0.7) counts[1]++
          }
        }
        return { green: counts[0], gold: counts[1] }
      })
    },
    { data: b64, pts: points, tols: TOLS, box: BOX, refs: REFS },
  )
}

test('wood nodes render as trees and gold nodes as crystals (#25)', async ({ page }) => {
  await gotoAndStart(page)
  // No quality pin here (unlike hit-feedback #37): the discriminator colours
  // below were measured under the default render settings — pinning quality
  // to 'low' darkens the small crystals below the colour tolerance (probe run
  // 2026-12-11: only ~7 gold pixels inside TOL 60 at quality low, vs. the ≥25
  // contract). The fixed waits below still cover a composited frame.
  await page.keyboard.press('p') // pause: deterministic scene
  await page.waitForTimeout(1500) // #79: >= 1 composited frame at ~2 fps

  // DOM overlays (minimap/HUD) must not leak pixels into the crops.
  await page.evaluate(() => {
    for (const sel of ['[data-testid="rts-minimap"]', '[data-testid="rts-hud-overlay"]']) {
      const el = document.querySelector(sel) as HTMLElement | null
      if (el) el.style.display = 'none'
    }
  })

  // 1) Locate both resource nodes, centre the camera between them.
  const info = await page.evaluate(() => {
    const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
    const state = s.store.getState() as {
      entitiesById: Map<string, { type: string; resourceType?: string; position: { x: number; z: number } }>
      setCameraFocus: (p: { x: number; z: number }) => void
    }
    const nodes = [...state.entitiesById.values()].filter((e) => e.type === 'resource_node')
    const wood = nodes.find((n) => n.resourceType === 'wood')
    const gold = nodes.find((n) => n.resourceType === 'gold')
    if (!wood || !gold) return null
    state.setCameraFocus({
      x: (wood.position.x + gold.position.x) / 2,
      z: (wood.position.z + gold.position.z) / 2,
    })
    return { wood: wood.position, gold: gold.position }
  })
  expect(info, 'seedWorld must place one gold and one wood node').not.toBeNull()

  await page.waitForTimeout(400) // camera one-shot settles

  // 2) Zoom in so the small nodes cover enough pixels for the check.
  // #79: OrbitControls applies a FIXED 0.95 dolly factor per wheel event, so
  // 7 events reach ~24 cells distance (from the calibrated start view). The
  // mirror-pair layout puts the sampled nodes up to ~12 cells off-centre;
  // half-view ~14 cells still contains both projections (checked below).
  await page.mouse.move(550, 350)
  for (let i = 0; i < 7; i++) {
    await page.mouse.wheel(0, -200)
    await page.waitForTimeout(80)
  }
  await page.waitForTimeout(1500) // #79: the screenshot must show a frame composited AFTER the zoom

  // 3) Project both node centres; both must be on screen.
  const pts = await page.evaluate(
    ({ wood, gold }) => {
      const s = (window as unknown as { __rts: { project: (x: number, y: number, z: number) => { x: number; y: number } } }).__rts
      return [s.project(wood.x, 0.6, wood.z), s.project(gold.x, 0.5, gold.z)]
    },
    info as { wood: { x: number; z: number }; gold: { x: number; z: number } },
  )
  for (const [i, pt] of pts.entries()) {
    expect(pt.x, `node ${i} projection x on screen`).toBeGreaterThan(0)
    expect(pt.x, `node ${i} projection x on screen`).toBeLessThan(1100)
    expect(pt.y, `node ${i} projection y on screen`).toBeGreaterThan(0)
    expect(pt.y, `node ${i} projection y on screen`).toBeLessThan(700)
  }

  // 4) Wood box: canopy green, no gold. Gold box: gold crystal, no green.
  const counts = await decodeCounts(page, await page.screenshot(), pts)
  expect(counts[0].green, 'wood node must show its green canopy').toBeGreaterThanOrEqual(25)
  expect(counts[0].gold, 'wood node box must not contain crystal gold').toBeLessThanOrEqual(2)
  expect(counts[1].gold, 'gold node must render golden crystals').toBeGreaterThanOrEqual(25)
  expect(counts[1].green, 'gold node box must not contain canopy green').toBeLessThanOrEqual(3)
})