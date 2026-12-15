// ============================================================
// Issue #101 — Terrain: Boden — Textur-Variation und Kanten-Detail.
// Tests the pure bake core (bakeTerrainPixels / buildVariantGrid) on the
// raw pixel buffer — no DOM canvas needed — and the foothill planner
// (systems/TerrainDecor.ts). Visual-only contract: neither the bake nor
// the plan may mutate the terrain or touch passability.
// ============================================================
import { describe, it, expect } from 'vitest'
import { TerrainGenerator } from '../src/systems/TerrainGenerator'
import {
  bakeTerrainPixels,
  buildVariantGrid,
  terrainVariantAt,
  TERRAIN_PX_PER_CELL,
  TERRAIN_VARIANT_PATCH,
  TERRAIN_TRANSITIONS,
} from '../src/textures'
import { planDecor, planByKind, decorTotal, countDrawCalls, DECOR_BUDGET, DECOR_GROUPS, type DecorKind } from '../src/systems/TerrainDecor'

const SEEDS = [7, 42, 1337, 424242, 777777]
const GRID = 40
const GRASS_BASE = [46, 139, 87] as const

type RGB = [number, number, number]

function bake(terrain: TerrainGenerator): Uint8ClampedArray {
  const size = terrain.gridSize * TERRAIN_PX_PER_CELL
  const data = new Uint8ClampedArray(size * size * 4)
  bakeTerrainPixels(terrain, data)
  return data
}

function px(data: Uint8ClampedArray, size: number, x: number, y: number): RGB {
  const i = (y * size + x) * 4
  return [data[i], data[i + 1], data[i + 2]]
}

function meanBlock(data: Uint8ClampedArray, size: number, x0: number, y0: number, w: number, h: number): RGB {
  let r = 0
  let g = 0
  let b = 0
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const [pr, pg, pb] = px(data, size, x, y)
      r += pr
      g += pg
      b += pb
    }
  }
  const n = w * h
  return [r / n, g / n, b / n]
}

function dist(a: RGB, b: RGB): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

const luminance = (c: RGB): number => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]

/** The four sides (top, bottom, left, right) with a sample band inside the
 *  EDGE_BLEED strip — matching the bake's edge order. Bands stay inside the
 *  cell (px = 16, strip = 5 px) so a neighbour's pixels can never contaminate. */
const SIDES = [
  { dr: -1, dc: 0, band: { x0: 6, y0: 0, w: 4, h: 2 } },
  { dr: 1, dc: 0, band: { x0: 6, y0: TERRAIN_PX_PER_CELL - 2, w: 4, h: 2 } },
  { dr: 0, dc: -1, band: { x0: 0, y0: 6, w: 2, h: 4 } },
  { dr: 0, dc: 1, band: { x0: TERRAIN_PX_PER_CELL - 2, y0: 6, w: 2, h: 4 } },
] as const

describe('Terrain ground bake — texture variation and edge detail (#101)', () => {
  it('is deterministic and seed-sensitive', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(GRID, 1, seed)
      expect(bake(t)).toEqual(bake(t))
    }
    expect(bake(new TerrainGenerator(GRID, 1, 1337))).not.toEqual(bake(new TerrainGenerator(GRID, 1, 424242)))
  })

  it('fills the whole buffer with opaque pixels', () => {
    const t = new TerrainGenerator(GRID, 1, 424242)
    const size = GRID * TERRAIN_PX_PER_CELL
    const data = bake(t)
    expect(data.length).toBe(size * size * 4)
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(255)
  })

  it('visual-only: the bake never mutates the terrain it reads', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(GRID, 1, seed)
      const before = JSON.stringify(t.snapshot())
      bake(t)
      expect(JSON.stringify(t.snapshot())).toBe(before)
    }
  })

  it('variant patches: seeded 0–2 picks, spread over the map, stable per cell', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(GRID, 1, seed)
      const { variants, patchCols } = buildVariantGrid(t)
      expect(variants.length).toBe(patchCols * patchCols)
      expect(patchCols).toBe(Math.ceil(GRID / TERRAIN_VARIANT_PATCH))
      const used = new Set<number>()
      for (const v of variants) {
        expect(v).toBeLessThan(3)
        used.add(v)
      }
      // A seeded pick over three variants must actually use more than one.
      expect(used.size).toBeGreaterThanOrEqual(2)
      // The test view agrees with the grid the bake consumes.
      for (const [r, c] of [[0, 0], [7, 13], [GRID - 1, GRID - 1]] as const) {
        expect(terrainVariantAt(t, r, c)).toBe(variants[Math.floor(r / TERRAIN_VARIANT_PATCH) * patchCols + Math.floor(c / TERRAIN_VARIANT_PATCH)])
      }
      expect(terrainVariantAt(t, 3, 0)).toBe(terrainVariantAt(t, 0, 0)) // same 4×4 patch
    }
  })

  it('the ground reads as patchwork: patch brightness spreads beyond per-cell noise', () => {
    // Per-cell tint alone (±8%) averages out inside a 4×4-cell patch; the
    // variant tint (0.945 / 1.0 / 1.055) must lift the patch-mean spread
    // above that floor, otherwise the field still reads as one flat stamp.
    for (const seed of [1337, 424242]) {
      const t = new TerrainGenerator(GRID, 1, seed)
      const cells = t.snapshot()
      const size = GRID * TERRAIN_PX_PER_CELL
      const data = bake(t)
      const patchCols = Math.ceil(GRID / TERRAIN_VARIANT_PATCH)
      const means: number[] = []
      for (let pr = 0; pr < patchCols; pr++) {
        for (let pc = 0; pc < patchCols; pc++) {
          // Only patches fully inside one grass biome — edges carry strips.
          let allGrass = true
          let any = false
          for (let r = pr * TERRAIN_VARIANT_PATCH; r < (pr + 1) * TERRAIN_VARIANT_PATCH && r < GRID; r++) {
            for (let c = pc * TERRAIN_VARIANT_PATCH; c < (pc + 1) * TERRAIN_VARIANT_PATCH && c < GRID; c++) {
              if (cells[r][c].type !== 'grass') allGrass = false
              else any = true
            }
          }
          if (!allGrass || !any) continue
          const x0 = pc * TERRAIN_VARIANT_PATCH * TERRAIN_PX_PER_CELL
          const y0 = pr * TERRAIN_VARIANT_PATCH * TERRAIN_PX_PER_CELL
          means.push(luminance(meanBlock(data, size, x0, y0, TERRAIN_VARIANT_PATCH * TERRAIN_PX_PER_CELL, TERRAIN_VARIANT_PATCH * TERRAIN_PX_PER_CELL)))
        }
      }
      expect(means.length).toBeGreaterThan(20)
      const spread = Math.max(...means) - Math.min(...means)
      expect(spread).toBeGreaterThanOrEqual(6)
    }
  })

  it('biome edges get transition strips instead of a hard cell edge', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(GRID, 1, seed)
      const cells = t.snapshot()
      const size = GRID * TERRAIN_PX_PER_CELL
      const data = bake(t)
      let checked = 0
      for (let r = 1; r < GRID - 1; r++) {
        for (let c = 1; c < GRID - 1; c++) {
          if (cells[r][c].type !== 'grass') continue
          for (const side of SIDES) {
            const nr = r + side.dr
            const nc = c + side.dc
            const nType = cells[nr][nc].type
            if (nType !== 'mountain' && nType !== 'water') continue
            const trans = TERRAIN_TRANSITIONS[[cells[r][c].type, nType].sort().join('|')]
            const { x0, y0, w, h } = side.band
            const band = meanBlock(data, size, c * TERRAIN_PX_PER_CELL + x0, r * TERRAIN_PX_PER_CELL + y0, w, h)
            // Cell interior (away from every edge): untouched base surface.
            const interior = meanBlock(data, size, c * TERRAIN_PX_PER_CELL + 6, r * TERRAIN_PX_PER_CELL + 6, 4, 4)
            expect(dist(band, trans)).toBeLessThan(dist(interior, trans))
            checked++
          }
        }
      }
      expect(checked).toBeGreaterThan(0) // the maps really carry biome edges
    }
  })

  it('interior cells stay clean — strips never leak into the field', () => {
    const t = new TerrainGenerator(GRID, 1, 424242)
    const cells = t.snapshot()
    const size = GRID * TERRAIN_PX_PER_CELL
    const data = bake(t)
    let checked = 0
    for (let r = 2; r < GRID - 2; r++) {
      for (let c = 2; c < GRID - 2; c++) {
        if (cells[r][c].type !== 'grass') continue
        let enclosed = true
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (cells[r + dr][c + dc].type !== 'grass') enclosed = false
          }
        }
        if (!enclosed) continue
        const center = meanBlock(data, size, c * TERRAIN_PX_PER_CELL + 6, r * TERRAIN_PX_PER_CELL + 6, 4, 4)
        for (let ch = 0; ch < 3; ch++) {
          expect(Math.abs(center[ch] - GRASS_BASE[ch])).toBeLessThan(30)
        }
        checked++
      }
    }
    expect(checked).toBeGreaterThan(10)
  })
})

describe('Mountain foothills — stepped transitions (#101)', () => {
  const GRASS_DECO: DecorKind[] = ['tuft', 'bush', 'flower', 'stump', 'fallenTree']

  it('foothills sit exactly once on every grass cell touching a mountain', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(GRID, 1, seed)
      const cells = t.snapshot()
      const plan = planDecor(t)
      const expected = new Set<string>()
      for (let r = 0; r < GRID; r++) {
        for (let c = 0; c < GRID; c++) {
          if (cells[r][c].type !== 'grass') continue
          let touches = false
          for (let dr = -1; dr <= 1 && !touches; dr++) {
            for (let dc = -1; dc <= 1 && !touches; dc++) {
              if (dr === 0 && dc === 0) continue
              if (cells[r + dr]?.[c + dc]?.type === 'mountain') touches = true
            }
          }
          if (touches) expected.add(r + '_' + c)
        }
      }
      const keys = plan.foothills.map((i) => i.row + '_' + i.col)
      expect(new Set(keys).size).toBe(keys.length) // exactly once per cell
      expect(keys.sort()).toEqual([...expected].sort()) // and exactly there
      expect(keys.length).toBeGreaterThan(0)
    }
  })

  it('foothill heights stay in the low transition band, clearly below relief', () => {
    for (const seed of SEEDS) {
      for (const item of planDecor(new TerrainGenerator(GRID, 1, seed)).foothills) {
        expect(item.scale).toBeGreaterThanOrEqual(DECOR_BUDGET.foothillMin)
        expect(item.scale).toBeLessThanOrEqual(DECOR_BUDGET.foothillMax)
        expect(item.scale).toBeLessThan(DECOR_BUDGET.reliefMin)
      }
    }
  })

  it('the slab replaces decoration — foothill cells never carry deco items', () => {
    for (const seed of SEEDS) {
      const buckets = planByKind(planDecor(new TerrainGenerator(GRID, 1, seed)))
      const foothillKeys = new Set(buckets.foothill.map((i) => i.row + '_' + i.col))
      for (const kind of GRASS_DECO) {
        for (const item of buckets[kind]) {
          expect(foothillKeys.has(item.row + '_' + item.col)).toBe(false)
        }
      }
    }
  })

  it('are deterministic and seed-sensitive', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(GRID, 1, seed)
      expect(planDecor(t).foothills).toEqual(planDecor(t).foothills)
    }
    const a = planDecor(new TerrainGenerator(GRID, 1, 1337)).foothills
    const b = planDecor(new TerrainGenerator(GRID, 1, 424242)).foothills
    expect(a).not.toEqual(b)
  })

  it('draw-call budget holds: foothills add exactly one mesh, like relief', () => {
    for (const seed of SEEDS) {
      const plan = planDecor(new TerrainGenerator(GRID, 1, seed))
      expect(DECOR_GROUPS.foothill).toBe(1)
      expect(countDrawCalls(plan)).toBeLessThanOrEqual(DECOR_BUDGET.maxDrawCalls)
    }
  })

  it('foothills are terrain-like: excluded from the deco budget, terrain untouched', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(GRID, 1, seed)
      const before = JSON.stringify(t.snapshot())
      const plan = planDecor(t)
      expect(JSON.stringify(t.snapshot())).toBe(before)
      const buckets = planByKind(plan)
      const decoKinds = (Object.keys(buckets) as DecorKind[]).filter((k) => k !== 'relief' && k !== 'foothill')
      const sum = decoKinds.reduce((s, k) => s + buckets[k].length, 0)
      expect(decorTotal(plan)).toBe(sum) // foothills never count against maxDecoTotal
    }
  })

  it('the full-size map still hits the hard deco budget with foothills present', () => {
    const t = new TerrainGenerator(128, 1, 424242)
    const plan = planDecor(t)
    expect(plan.foothills.length).toBeGreaterThan(0)
    expect(decorTotal(plan)).toBe(DECOR_BUDGET.maxDecoTotal)
    expect(countDrawCalls(plan)).toBeLessThanOrEqual(DECOR_BUDGET.maxDrawCalls)
  })
})