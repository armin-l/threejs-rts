// ============================================================
// #78 — cellular automata + seed-driven terrain. Acceptance criteria:
// patch coherence, seed-variable densities, no single-cell islands,
// and two seeds producing distinguishable maps via share + connectivity.
// ============================================================
import { describe, it, expect } from 'vitest'
import { TerrainGenerator, type TerrainCell, type TerrainType } from '../src/systems/TerrainGenerator'

type Field = TerrainCell[][]

function biomeShare(field: Field, type: TerrainType): number {
  let n = 0
  for (const row of field) for (const c of row) if (c.type === type) n++
  return n / (field.length * field[0].length)
}

/** 8-connected blob sizes per biome — the connectivity metric. */
function blobSizes(field: Field): Map<TerrainType, number[]> {
  const sizes = new Map<TerrainType, number[]>()
  const seen = new Set<string>()
  for (let r = 0; r < field.length; r++) {
    for (let c = 0; c < field[0].length; c++) {
      const t = field[r][c].type
      if (t === 'grass' || seen.has(r + '_' + c)) continue
      let size = 0
      const stack = [[r, c]]
      seen.add(r + '_' + c)
      while (stack.length) {
        const [br, bc] = stack.pop()!
        size++
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue
            const nr = br + dr
            const nc = bc + dc
            if (nr < 0 || nr >= field.length || nc < 0 || nc >= field[0].length) continue
            const key = nr + '_' + nc
            if (!seen.has(key) && field[nr][nc].type === t) {
              seen.add(key)
              stack.push([nr, nc])
            }
          }
        }
      }
      const list = sizes.get(t) ?? []
      list.push(size)
      sizes.set(t, list)
    }
  }
  return sizes
}

const SEEDS = [7, 42, 1337, 424242, 777777]

describe('TerrainGenerator — cellular automata patches (#78)', () => {
  it('biome cells form connected patches, not salt-and-pepper', () => {
    for (const seed of SEEDS) {
      const field = new TerrainGenerator(40, 1, seed).snapshot()
      let biome = 0
      let withNeighbour = 0
      for (let r = 0; r < 40; r++) {
        for (let c = 0; c < 40; c++) {
          const t = field[r][c].type
          if (t === 'grass') continue
          biome++
          const hasSame = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dr, dc]) => {
            const cell = field[r + dr]?.[c + dc]
            return cell?.type === t
          })
          if (hasSame) withNeighbour++
        }
      }
      expect(biome).toBeGreaterThanOrEqual(30)             // patches exist at all
      expect(withNeighbour / biome).toBeGreaterThanOrEqual(0.9)
    }
  })

  it('repair pass removes single-cell islands (no blob of size 1)', () => {
    for (const seed of SEEDS) {
      const field = new TerrainGenerator(40, 1, seed).snapshot()
      const sizes = blobSizes(field)
      for (const list of sizes.values()) {
        for (const s of list) expect(s).toBeGreaterThan(1)
        // #78 acceptance: visually recognisable patches (lakes / mountain
        // ranges), not dots — every biome must contain at least one blob.
        expect(Math.max(...list)).toBeGreaterThanOrEqual(4)
      }
    }
  })

  it('densities are seed-driven parameters (vary across seeds, stay in band)', () => {
    const shares = SEEDS.map((seed) => {
      const field = new TerrainGenerator(40, 1, seed).snapshot()
      return biomeShare(field, 'water') + biomeShare(field, 'mountain')
    })
    for (const s of shares) {
      expect(s).toBeGreaterThanOrEqual(0.03)
      expect(s).toBeLessThanOrEqual(0.15)
    }
    // At least two seeds must land on clearly different shares (seed-driven,
    // not the old fixed 8 % / 7 % band).
    expect(new Set(shares.map((s) => Math.round(s * 1000))).size).toBeGreaterThan(1)
  })

  it('two seeds produce distinguishable maps (share + connectivity metric)', () => {
    const a = new TerrainGenerator(40, 1, 1337).snapshot()
    const b = new TerrainGenerator(40, 1, 424242).snapshot()
    const metric = (field: Field) => [
      Math.round(biomeShare(field, 'water') * 1000),
      Math.round(biomeShare(field, 'mountain') * 1000),
      [...blobSizes(field).values()].flat().length, // number of distinct blobs
    ]
    expect(metric(a)).not.toEqual(metric(b))
  })
})
