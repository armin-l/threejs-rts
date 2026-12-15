// ============================================================
// Issue #102 — Wasser: Oberflächendetail — Ufer, Tiefe, Glanz.
// Tests the pure bake core (waterDistanceField / bakeWaterDetailPixels) on
// the raw pixel buffer — no DOM canvas needed — on stub terrains with
// exactly-known shorelines plus the real generator. Visual-only contract:
// the bake may not mutate the terrain or touch passability.
// ============================================================
import { describe, it, expect } from 'vitest'
import { TerrainGenerator, type TerrainCell } from '../src/systems/TerrainGenerator'
import {
  bakeWaterDetailPixels,
  WATER_BASE_RGB,
  waterDistanceField,
  TERRAIN_PX_PER_CELL,
  WATER_DEPTH_MAX,
  WATER_DEPTH_FLOOR,
  WATER_FOAM_BLEED_PX,
} from '../src/textures'

const SEEDS = [7, 42, 1337, 424242, 777777]

type WaterField = (r: number, c: number) => boolean
type RGB = [number, number, number]

/** Stub terrain with an exactly-known water layout — no generation noise. */
function stubTerrain(n: number, seed: number, isWater: WaterField): TerrainGenerator {
  const cells: TerrainCell[][] = []
  for (let r = 0; r < n; r++) {
    const row: TerrainCell[] = []
    for (let c = 0; c < n; c++) {
      const water = isWater(r, c)
      row.push({ type: water ? 'water' : 'grass', passable: !water })
    }
    cells.push(row)
  }
  return {
    gridSize: n,
    cellSize: 1,
    seed,
    snapshot: () => cells.map((row) => row.map((cell) => ({ ...cell }))),
  } as unknown as TerrainGenerator
}

function bake(terrain: TerrainGenerator): Uint8ClampedArray {
  const size = terrain.gridSize * TERRAIN_PX_PER_CELL
  const data = new Uint8ClampedArray(size * size * 4)
  bakeWaterDetailPixels(terrain, data)
  return data
}

function px(data: Uint8ClampedArray, n: number, r: number, c: number, lx: number, ly: number): RGB {
  const size = n * TERRAIN_PX_PER_CELL
  const o = ((r * TERRAIN_PX_PER_CELL + ly) * size + (c * TERRAIN_PX_PER_CELL + lx)) * 4
  return [data[o], data[o + 1], data[o + 2]]
}

/** Warm shore-foam signature: red clearly above blue, not a neutral glint. */
function isFoam(rgb: RGB): boolean {
  const [r, g, b] = rgb
  return r - b >= 25 && r >= 190 && g >= b
}

const lum = (rgb: RGB): number => (rgb[0] + rgb[1] + rgb[2]) / 3

/** A disc lake of radius rad centred in an n×n grass field. */
const discLake = (n: number, rad: number): WaterField => (r, c) => {
  const mid = (n - 1) / 2
  return (r - mid) ** 2 + (c - mid) ** 2 <= rad * rad
}

const NBR = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const

function landAdjacent(cells: TerrainCell[][], n: number, r: number, c: number): boolean {
  return NBR.some(([dr, dc]) => {
    const nr = r + dr
    const nc = c + dc
    return nr < 0 || nc < 0 || nr >= n || nc >= n || cells[nr][nc].type !== 'water'
  })
}

describe('waterDistanceField (#102)', () => {
  it('lands at 0 and BFS-stages a known rectangular lake', () => {
    const n = 12
    const t = stubTerrain(n, 42, (r, c) => r >= 4 && r <= 7 && c >= 4 && c <= 7)
    const d = waterDistanceField(t)
    // lake corners sit 1 cell from land, its centre 2
    expect(d[4 * n + 4]).toBe(1)
    expect(d[7 * n + 7]).toBe(1)
    expect(d[5 * n + 5]).toBe(2)
    expect(d[6 * n + 6]).toBe(2)
    // everything else is land → 0
    expect(d[0]).toBe(0)
    expect(d[3 * n + 5]).toBe(0)
    expect(d[8 * n + 5]).toBe(0)
  })

  it('a fully water-covered map reads as fully deep', () => {
    const t = stubTerrain(10, 7, () => true)
    const d = waterDistanceField(t)
    for (let i = 0; i < d.length; i++) expect(d[i]).toBe(WATER_DEPTH_MAX)
  })

  it('stages the real generator: shore water is 1, nothing exceeds the cap', () => {
    const n = 50
    const t = new TerrainGenerator(n, 1, 424242)
    const cells = t.snapshot()
    const d = waterDistanceField(t)
    let shore = 0
    let water = 0
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (cells[r][c].type !== 'water') {
          expect(d[r * n + c]).toBe(0)
          continue
        }
        water++
        const dist = d[r * n + c]
        expect(dist).toBeGreaterThanOrEqual(1)
        expect(dist).toBeLessThanOrEqual(WATER_DEPTH_MAX)
        if (landAdjacent(cells, n, r, c)) {
          expect(dist).toBe(1) // BFS by construction
          shore++
        }
      }
    }
    expect(water).toBeGreaterThan(0)
    expect(shore).toBeGreaterThan(0)
  })
})

describe('bakeWaterDetailPixels — Tiefe (#102)', () => {
  const N = 20
  const lake = discLake(N, 7)

  it('darkens with distance from shore, band by band', () => {
    const t = stubTerrain(N, 42, lake)
    const data = bake(t)
    const d = waterDistanceField(t)
    const bandSum = new Array<number>(WATER_DEPTH_MAX + 1).fill(0)
    const bandCnt = new Array<number>(WATER_DEPTH_MAX + 1).fill(0)
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!lake(r, c)) continue
        const dist = Math.min(d[r * N + c], WATER_DEPTH_MAX)
        for (let ly = 0; ly < TERRAIN_PX_PER_CELL; ly++) {
          for (let lx = 0; lx < TERRAIN_PX_PER_CELL; lx++) {
            const rgb = px(data, N, r, c, lx, ly)
            if (isFoam(rgb)) continue // shore band — depth test below excludes it
            bandSum[dist] += lum(rgb)
            bandCnt[dist]++
          }
        }
      }
    }
    // every band 1..4 is populated on this lake, and each step is darker
    for (const dist of [1, 2, 3, 4]) expect(bandCnt[dist]).toBeGreaterThan(0)
    for (const dist of [1, 2, 3]) {
      expect(bandSum[dist] / bandCnt[dist]).toBeGreaterThan(bandSum[dist + 1] / bandCnt[dist + 1] + 5)
    }
  })

  it('deepest water sits at the depth floor, shoreline stays bright', () => {
    const t = stubTerrain(N, 42, lake)
    const data = bake(t)
    const d = waterDistanceField(t)
    // min-luminance over a cell is the un-glinted, un-foamed depth tint
    // (glints only lift, foam lives on land-facing rims ≥8 px from the centre)
    const cellMinLum = (r: number, c: number): number => {
      let m = 255
      for (let ly = 0; ly < TERRAIN_PX_PER_CELL; ly++) {
        for (let lx = 0; lx < TERRAIN_PX_PER_CELL; lx++) {
          m = Math.min(m, lum(px(data, N, r, c, lx, ly)))
        }
      }
      return m
    }
    // find the deepest cell
    let deepest = -1
    let best = 0
    for (let i = 0; i < d.length; i++) {
      if (d[i] > best) { best = d[i]; deepest = i }
    }
    expect(best).toBeGreaterThanOrEqual(WATER_DEPTH_MAX)
    const deep = cellMinLum(Math.floor(deepest / N), deepest % N)
    // deepest water lands on base colour × floor multiplier (± base jitter)
    const floorLum = ((WATER_BASE_RGB[0] + WATER_BASE_RGB[1] + WATER_BASE_RGB[2]) /
      3) * WATER_DEPTH_FLOOR
    expect(deep).toBeGreaterThanOrEqual(floorLum - 5)
    expect(deep).toBeLessThanOrEqual(floorLum + 2)
    // a shore cell (dist 1) centre is markedly brighter
    let shoreCell = -1
    for (let i = 0; i < d.length; i++) {
      if (d[i] === 1) { shoreCell = i; break }
    }
    expect(shoreCell).toBeGreaterThanOrEqual(0)
    expect(cellMinLum(Math.floor(shoreCell / N), shoreCell % N)).toBeGreaterThan(deep + 30)
  })
})

describe('bakeWaterDetailPixels — Ufer (#102)', () => {
  const N = 20
  const lake = discLake(N, 7)

  it('every shoreline cell carries foam on its land-facing side', () => {
    const t = stubTerrain(N, 42, lake)
    const data = bake(t)
    const cells = t.snapshot()
    let shoreCells = 0
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!lake(r, c)) continue
        for (const [sIdx, [dr, dc]] of NBR.entries()) {
          const nr = r + dr
          const nc = c + dc
          const facesLand = nr < 0 || nc < 0 || nr >= N || nc >= N || cells[nr][nc].type !== 'water'
          if (!facesLand) continue
          shoreCells++
          // foam band: the outer WATER_FOAM_BLEED_PX of the cell on that side;
          // glints may eat a few pixels, so demand several, not all
          let foam = 0
          for (let k = 0; k < 2; k++) {
            for (let m = 0; m < TERRAIN_PX_PER_CELL; m++) {
              // k=0..1 → the two outermost pixel rows/cols of the band
              const lx = dc !== 0 ? (dc > 0 ? TERRAIN_PX_PER_CELL - 1 - k : k) : m
              const ly = dr !== 0 ? (dr > 0 ? TERRAIN_PX_PER_CELL - 1 - k : k) : m
              if (isFoam(px(data, N, r, c, lx, ly))) foam++
            }
          }
          expect(foam, `cell (${r},${c}) side ${sIdx} lacks foam`).toBeGreaterThanOrEqual(3)
        }
      }
    }
    expect(shoreCells).toBeGreaterThan(0)
  })

  it('open water stays foam-free', () => {
    const t = stubTerrain(N, 42, lake)
    const data = bake(t)
    const cells = t.snapshot()
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!lake(r, c) || landAdjacent(cells, N, r, c)) continue
        for (let ly = 0; ly < TERRAIN_PX_PER_CELL; ly++) {
          for (let lx = 0; lx < TERRAIN_PX_PER_CELL; lx++) {
            expect(isFoam(px(data, N, r, c, lx, ly))).toBe(false)
          }
        }
      }
    }
  })

  it('foam fades inward: band pixels are never stronger than the cell rim', () => {
    const t = stubTerrain(N, 42, lake)
    const data = bake(t)
    // pick a north-facing shore cell whose other three sides face water —
    // then only the north band can contribute warmth. Row-max sampling keeps
    // a single glint-eaten pixel from skewing the comparison.
    let cell = -1
    for (let r = 1; r < N - 1 && cell < 0; r++) {
      for (let c = 1; c < N - 1; c++) {
        if (lake(r, c) && !lake(r - 1, c) && lake(r, c - 1) && lake(r, c + 1) && lake(r + 1, c)) {
          cell = r * N + c
          break
        }
      }
    }
    expect(cell).toBeGreaterThanOrEqual(0)
    const r = Math.floor(cell / N)
    const c = cell % N
    const warmth = (ly: number): number => {
      let m = -Infinity
      for (let lx = 0; lx < TERRAIN_PX_PER_CELL; lx++) {
        const [rr, , bb] = px(data, N, r, c, lx, ly)
        m = Math.max(m, rr - bb)
      }
      return m
    }
    expect(warmth(0)).toBeGreaterThanOrEqual(25) // rim: full foam
    expect(warmth(WATER_FOAM_BLEED_PX)).toBeLessThanOrEqual(2) // past the band: plain depth tint
    expect(warmth(0)).toBeGreaterThan(warmth(WATER_FOAM_BLEED_PX - 1) + 5)
  })
})

describe('bakeWaterDetailPixels — Glanz (#102)', () => {
  it('scatters neutral glint speckle over open water', () => {
    const N = 20
    const t = stubTerrain(N, 42, discLake(N, 7))
    const data = bake(t)
    const d = waterDistanceField(t)
    // In deep water (no foam) every pixel shares one base tone; glints lift
    // a sparse subset clearly above the cell's darkest pixel — deterministic,
    // no magic brightness threshold needed.
    let glints = 0
    let plain = 0
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!discLake(N, 7)(r, c) || d[r * N + c] < 3) continue // deep water only
        let cellMin = 255
        for (let ly = 0; ly < TERRAIN_PX_PER_CELL; ly++) {
          for (let lx = 0; lx < TERRAIN_PX_PER_CELL; lx++) {
            cellMin = Math.min(cellMin, lum(px(data, N, r, c, lx, ly)))
          }
        }
        for (let ly = 0; ly < TERRAIN_PX_PER_CELL; ly++) {
          for (let lx = 0; lx < TERRAIN_PX_PER_CELL; lx++) {
            // Glint lifts toward the cool speckle colour — clearly brighter
            // than the cell's darkest pixel.
            if (lum(px(data, N, r, c, lx, ly)) > cellMin + 30) glints++
            else plain++
          }
        }
      }
    }
    expect(glints).toBeGreaterThan(0)
    // glints are the sparse exception, not the rule (~7 % target band)
    expect(glints).toBeLessThan(plain * 0.2)
  })
})

describe('bakeWaterDetailPixels — contract (#102)', () => {
  it('seed-stable: same seed + same lake → identical buffer', () => {
    const N = 16
    const lake = discLake(N, 5)
    const a = bake(stubTerrain(N, 1337, lake))
    const b = bake(stubTerrain(N, 1337, lake))
    expect(Array.from(a)).toEqual(Array.from(b))
  })

  it('seed-dependent: speckle differs between seeds on the same lake', () => {
    const N = 16
    const lake = discLake(N, 5)
    const a = bake(stubTerrain(N, 1337, lake))
    const b = bake(stubTerrain(N, 424242, lake))
    let diff = 0
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff++
    }
    expect(diff).toBeGreaterThan(0)
  })

  it('buffer contract: size² × 4 RGBA, alpha 255, land zeroed, water touched', () => {
    const N = 12
    const lake = (r: number, c: number): boolean => r >= 3 && r <= 8 && c >= 3 && c <= 8
    const t = stubTerrain(N, 42, lake)
    const data = bake(t)
    const size = N * TERRAIN_PX_PER_CELL
    expect(data.length).toBe(size * size * 4)
    const cells = t.snapshot()
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(255)
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (cells[r][c].type !== 'water') {
          // land: RGB stays zeroed (alpha is 255 everywhere — the mask, not
          // this texture, decides what is visible)
          for (let dy = 0; dy < TERRAIN_PX_PER_CELL; dy++) {
            const rowBase = ((r * TERRAIN_PX_PER_CELL + dy) * size + c * TERRAIN_PX_PER_CELL) * 4
            for (let k = 0; k < TERRAIN_PX_PER_CELL * 4; k++) {
              if (k % 4 !== 3) expect(data[rowBase + k]).toBe(0)
            }
          }
        } else {
          const base = (r * TERRAIN_PX_PER_CELL * size + c * TERRAIN_PX_PER_CELL) * 4
          expect(data[base] + data[base + 1] + data[base + 2]).toBeGreaterThan(0)
        }
      }
    }
  })

  it('visual-only: the bake never mutates the terrain', () => {
    const N = 16
    const t = stubTerrain(N, 42, discLake(N, 5))
    const before = JSON.stringify(t.snapshot())
    bake(t)
    expect(JSON.stringify(t.snapshot())).toBe(before)
  })

  it('real maps bake clean across all seeds', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      const cells = t.snapshot()
      const data = bake(t)
      const size = 40 * TERRAIN_PX_PER_CELL
      expect(data.length).toBe(size * size * 4)
      let foamPixels = 0
      for (let r = 0; r < 40; r++) {
        for (let c = 0; c < 40; c++) {
          if (cells[r][c].type !== 'water') continue
          for (let ly = 0; ly < TERRAIN_PX_PER_CELL; ly++) {
            for (let lx = 0; lx < TERRAIN_PX_PER_CELL; lx++) {
              if (isFoam(px(data, 40, r, c, lx, ly))) foamPixels++
            }
          }
        }
      }
      // every generated map has shorelines, so foam must exist somewhere
      expect(foamPixels, `seed ${seed}`).toBeGreaterThan(0)
    }
  })
})