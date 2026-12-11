// ============================================================
// Three.js RTS Game — E2E: building type silhouettes (#23)
//
// Strategy (reference-free pixel diff):
//  1. spawn one building of each of the 7 types on spaced,
//     empty grass cells via the store's addBuilding,
//  2. centre the camera on their centroid,
//  3. clip-screenshot a 90×90 window around each projected
//     position and decode it in-page (createImageBitmap →
//     OffscreenCanvas), counting warm building pixels
//     (r > g+8, g ≥ b, r−b > 25 excludes grass/water/mountain
//     and DOM overlay colours) and their vertical extent,
//  4. every building must be visible, and the mask heights must
//     spread — the old uniform box rendered every type at the
//     same height (ratio ≈ 1), distinct silhouettes must reach
//     watchtower-vs-barracks scale (≥ 1.4).
// Structural distinctness of the 7 recipes is covered by the
// unit tests in tests/BuildingSilhouetteTests.test.ts.
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

const TYPES = [
  'towncenter',
  'barracks',
  'bow_caserne',
  'mine_fortress',
  'watchtower',
  'fortress',
  'mill',
] as const

interface MaskStats {
  brown: number
  maskH: number
}

/**
 * Decode a PNG screenshot in-page and measure the largest warm-pixel
 * blob: r > g+8, g ≥ b, r−b > 25 excludes grass/water/mountain and
 * DOM overlay colours. The largest connected component is the
 * building — stray pixels and neighbouring props are ignored.
 */
async function decodeMask(page: Page, buf: Buffer): Promise<MaskStats> {
  const b64 = buf.toString('base64')
  return page.evaluate(async (data) => {
    const res = await fetch('data:image/png;base64,' + data)
    const bmp = await createImageBitmap(await res.blob())
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const ctx = c.getContext('2d')
    if (!ctx) throw new Error('no 2d context')
    ctx.drawImage(bmp, 0, 0)
    const { data: px } = ctx.getImageData(0, 0, c.width, c.height)
    const W = c.width
    const H = c.height
    const warm = new Uint8Array(W * H)
    for (let i = 0; i < W * H; i++) {
      const r = px[i * 4]
      const g = px[i * 4 + 1]
      const b = px[i * 4 + 2]
      if (r > g + 8 && g >= b && r - b > 25) warm[i] = 1
    }
    // Largest 4-connected warm blob (the building itself).
    const seen = new Uint8Array(W * H)
    let best = { size: 0, h: 0 }
    for (let i = 0; i < W * H; i++) {
      if (!warm[i] || seen[i]) continue
      const stack = [i]
      seen[i] = 1
      let size = 0
      let minY = H
      let maxY = -1
      while (stack.length) {
        const j = stack.pop() as number
        const x = j % W
        const y = (j - x) / W
        size++
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        if (x > 0 && warm[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; stack.push(j - 1) }
        if (x < W - 1 && warm[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; stack.push(j + 1) }
        if (y > 0 && warm[j - W] && !seen[j - W]) { seen[j - W] = 1; stack.push(j - W) }
        if (y < H - 1 && warm[j + W] && !seen[j + W]) { seen[j + W] = 1; stack.push(j + W) }
      }
      if (size > best.size) best = { size, h: maxY - minY + 1 }
    }
    return best.size === 0 ? { brown: 0, maskH: 0 } : { brown: best.size, maskH: best.h }
  }, b64)
}

test('seven building types render seven distinct silhouettes (#23)', async ({ page }) => {
  // 7 × (screenshot + in-page decode) under SwiftShader took 78 s even before
  // #80 — the 90 s config budget left no margin for slow CI runners.
  test.setTimeout(150_000)
  await gotoAndStart(page)
  await page.keyboard.press('p') // pause: deterministic scene
  await page.waitForTimeout(300)

  // DOM overlays (minimap/HUD) must not leak warm pixels into crops.
  await page.evaluate(() => {
    for (const sel of ['[data-testid="rts-minimap"]', '[data-testid="rts-hud-overlay"]']) {
      const el = document.querySelector(sel) as HTMLElement | null
      if (el) el.style.display = 'none'
    }
    // #80: Der Fog-Overlay-Layer kostet einen full-map-Blending-Pass auf dem
    // Software-Rasterizer; dieser Test lief schon vor #80 nah am 90s-Budget.
    // Das Fog-Gate selbst deckt fog-of-war.spec.ts ab.
    const w = window as unknown as {
      __rts?: { store: { getState(): { setGraphics: (p: Record<string, unknown>) => void } } }
    }
    w.__rts?.store.getState().setGraphics({ fogOfWar: false })
  })

  // 1) Seven empty grass cells, ≥8 apart on at least one axis.
  const spots = await page.evaluate(() => {
    const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
    const state = s.store.getState() as {
      terrain: {
        gridSize: number
        cellAt: (r: number, c: number) => { type: string }
        cellCenter: (r: number, c: number) => { x: number; z: number }
      }
      entitiesById: Map<string, { position: { x: number; z: number } }>
    }
    const t = state.terrain
    const ents = [...state.entitiesById.values()]
    const occupied = (wx: number, wz: number) =>
      ents.some((e) => Math.abs(e.position.x - wx) < 4.5 && Math.abs(e.position.z - wz) < 4.5)
    const chosen: { x: number; z: number }[] = []
    for (let r = 6; r < t.gridSize - 6 && chosen.length < 7; r++) {
      for (let c = 6; c < t.gridSize - 6 && chosen.length < 7; c++) {
        if (t.cellAt(r, c).type !== 'grass') continue
        const w = t.cellCenter(r, c)
        if (occupied(w.x, w.z)) continue
        if (chosen.some((p) => Math.abs(p.x - w.x) < 8 && Math.abs(p.z - w.z) < 8)) continue
        chosen.push({ x: w.x, z: w.z })
      }
    }
    return chosen
  })
  expect(spots.length, 'not enough empty grass spots').toBe(7)

  // 2) Spawn one building of each type.
  const ids = await page.evaluate(
    ({ types, spots: sp }) => {
      const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
      const state = s.store.getState() as {
        addBuilding: (o: {
          buildingType: string
          position: { x: number; y: number; z: number }
          faction: string
        }) => string | null
      }
      return types.map((ty: string, i: number) =>
        state.addBuilding({ buildingType: ty, position: { x: sp[i].x, y: 0, z: sp[i].z }, faction: 'player_1' }),
      )
    },
    { types: TYPES, spots },
  )
  expect(ids.filter((id) => id !== null).length, `addBuilding rejected: ${JSON.stringify(ids)}`).toBe(7)

  // 3) Centre the camera on the centroid so every building is in view.
  const cx = spots.reduce((a, p) => a + p.x, 0) / spots.length
  const cz = spots.reduce((a, p) => a + p.z, 0) / spots.length
  await page.evaluate(
    ([x, z]) => {
      const s = (window as unknown as { __rts: { store: { getState: () => Record<string, unknown> } } }).__rts
      ;(s.store.getState() as { setCameraFocus: (p: { x: number; z: number }) => void }).setCameraFocus({ x, z })
    },
    [cx, cz],
  )
  await expect
    .poll(() =>
      page.evaluate(() => {
        const s = (window as unknown as { __rts: { getCameraTarget: () => { x: number; z: number } } }).__rts
        return s.getCameraTarget()
      }),
      { timeout: 3_000 },
    )
    .toEqual({ x: cx, z: cz })
  await page.waitForTimeout(400) // let React commit the new buildings

  // 4) Crop + measure each building.
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const stats: MaskStats[] = []
  for (let i = 0; i < spots.length; i++) {
    const pt = await page.evaluate(
      ([x, z]) => {
        const s = (window as unknown as { __rts: { project: (x: number, y: number, z: number) => { x: number; y: number } | null } }).__rts
        return s.project(x, 1.0, z)
      },
      [spots[i].x, spots[i].z],
    )
    expect(pt, `building ${TYPES[i]} failed to project`).not.toBeNull()
    const clip = {
      x: clamp(Math.round(pt!.x) - 45, 0, 1100 - 90),
      y: clamp(Math.round(pt!.y) - 45, 0, 700 - 90),
      width: 90,
      height: 90,
    }
    const buf = await page.screenshot({ clip })
    expect(buf.length).toBeGreaterThan(0)
    stats.push(await decodeMask(page, buf))
  }

  // Every silhouette must actually render.
  for (let i = 0; i < TYPES.length; i++) {
    expect(stats[i].brown, `${TYPES[i]} not visible in its crop`).toBeGreaterThan(25)
  }

  // Height spread: uniform boxes give ratio ≈ 1 (distance alone keeps
  // it < 1.4); distinct silhouettes must span watchtower-vs-barracks.
  const hs = stats.map((s) => s.maskH)
  const ratio = Math.max(...hs) / Math.min(...hs)
  expect(ratio, `mask heights too uniform: ${JSON.stringify(hs)}`).toBeGreaterThanOrEqual(1.4)
})