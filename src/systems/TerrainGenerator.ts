// ============================================================
// Three.js RTS Game — Procedural Terrain Generator
// Generates a grid of terrain types (grass/water/mountain)
// using a seeded PRNG. Water and mountain cells are impassable
// and are marked blocked in the pathfinding grid.
//
// #78: the field is NOT an iid per-cell dice roll any more. Patch counts
// and feature sizes are seed-driven parameters (the rest of #45), blobs are
// grown from seeded points and rounded by majority cellular-automata passes;
// a repair pass flattens the single-cell islands. (A pure survival/growth
// CA at ~8 % coverage is unstable — it either decays to zero or takes over
// the map, so the stable form here is seeded blobs + smoothing passes.)
// ============================================================

import type { Vector3 } from '../types'
import type { AStarPathfinder } from './AStarPathfinder'

export type TerrainType = 'grass' | 'water' | 'mountain'

/** Deterministic seeded PRNG (mulberry32) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface TerrainCell {
  type: TerrainType
  passable: boolean
}

export class TerrainGenerator {
  readonly gridSize: number
  readonly cellSize: number
  readonly seed: number
  private cells: TerrainCell[][]

  constructor(gridSize: number, cellSize: number, seed: number) {
    this.gridSize = gridSize
    this.cellSize = cellSize
    this.seed = seed
    this.cells = this.generate()
  }

  /**
   * Generate terrain grid. #78: seed-driven patch counts/sizes + CA smoothing.
   * Target coverage stays around the historical ~8 % water / ~7 % mountain,
   * but as connected lakes and ridges, not salt-and-pepper.
   */
  private generate(): TerrainCell[][] {
    const rng = mulberry32(this.seed)

    // #78 / rest of #45: the per-seed parameters. Patch count scales with
    // map area (like the #79 node rule), feature size varies per seed.
    const area = this.gridSize * this.gridSize
    const blobsWater = Math.max(1, Math.round((area / 900) * (6 + rng() * 6)))
    const blobsMountain = Math.max(1, Math.round((area / 900) * (5 + rng() * 5)))
    const sizeRangeW = 4 + Math.floor(rng() * 6)   // blob sizes 4-9 up to +6
    const sizeRangeM = 3 + Math.floor(rng() * 6)

    let field: TerrainType[][] = []
    for (let r = 0; r < this.gridSize; r++) {
      const row: TerrainType[] = []
      for (let c = 0; c < this.gridSize; c++) row.push('grass')
      field.push(row)
    }

    // 1) grow each patch from a seeded point via a deterministic random walk
    for (const [count, sizeRange, type] of [[blobsWater, sizeRangeW, 'water'], [blobsMountain, sizeRangeM, 'mountain']] as const) {
      for (let b = 0; b < count; b++) {
        let r = Math.floor(rng() * this.gridSize)
        let c = Math.floor(rng() * this.gridSize)
        field[r][c] = type
        const size = 4 + Math.floor(rng() * sizeRange)
        for (let s = 1; s < size; s++) {
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
          const [dr, dc] = dirs[Math.floor(rng() * dirs.length)]
          const nr = Math.min(this.gridSize - 1, Math.max(0, r + dr))
          const nc = Math.min(this.gridSize - 1, Math.max(0, c + dc))
          if (field[nr][nc] === 'grass') {
            field[nr][nc] = type
            r = nr
            c = nc
          }
        }
      }
    }

    // 2) two majority cellular-automata passes (self included, tie goes to the
    // biome) to round the blob edges. Stable here because the blobs, not the
    // coverage, are the CA input.
    for (let p = 0; p < 2; p++) {
      const next: TerrainType[][] = field.map((row) => row.slice())
      for (let r = 0; r < this.gridSize; r++) {
        for (let c = 0; c < this.gridSize; c++) {
          let water = 0
          let mountain = 0
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const t = this.typeAt(field, r + dr, c + dc)
              if (t === 'water') water++
              else if (t === 'mountain') mountain++
            }
          }
          const self = field[r][c]
          if (self === 'grass') {
            if (water > mountain && water >= 4) next[r][c] = 'water'
            else if (mountain > water && mountain >= 4) next[r][c] = 'mountain'
          } else if (self === 'water' && mountain > water) {
            next[r][c] = 'mountain'
          } else if (self === 'mountain' && water > mountain) {
            next[r][c] = 'water'
          }
        }
      }
      field = next
    }

    // 3) repair pass AFTER the center patch: the spawn-safe center 5x5 can
    // strand a single walk cell just outside its edge (#78), so the island
    // cleanup must run last. Gameplay connectivity (spawn reachability) is
    // the seedWorld BFS component, #77/#14.
    const mid = Math.floor(this.gridSize / 2)
    for (let r = mid - 2; r <= mid + 2; r++)
      for (let c = mid - 2; c <= mid + 2; c++) field[r][c] = 'grass'
    field = this.removeTinyBlobs(field)

    const grid: TerrainCell[][] = field.map((row) => row.map((t) => ({ type: t, passable: t === 'grass' })))
    return grid
  }

  private typeAt(field: TerrainType[][], r: number, c: number): TerrainType {
    if (r < 0 || r >= this.gridSize || c < 0 || c >= this.gridSize) return 'grass'
    return field[r][c]
  }

  /** #78 repair: single-cell islands (a walk that landed alone) die back. */
  private removeTinyBlobs(field: TerrainType[][]): TerrainType[][] {
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const t = field[r][c]
        if (t === 'grass') continue
        let same = 0
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue
            if (this.typeAt(field, r + dr, c + dc) === t) same++
          }
        }
        if (same === 0) field[r][c] = 'grass'
      }
    }
    return field
  }

  cellAt(row: number, col: number): TerrainCell | null {
    if (row < 0 || row >= this.gridSize || col < 0 || col >= this.gridSize) return null
    return this.cells[row][col]
  }

  /** World position for a cell center */
  cellCenter(row: number, col: number): Vector3 {
    return { x: col * this.cellSize + this.cellSize / 2, y: 0, z: row * this.cellSize + this.cellSize / 2 }
  }

  /** Apply impassable cells to the pathfinder grid */
  applyToPathfinder(pathfinder: AStarPathfinder): void {
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const cell = this.cells[r][c]
        if (!cell.passable) {
          pathfinder.blockCells(`terrain_${r}_${c}`, r, r, c, c)
        }
      }
    }
  }

  /** Snapshot for rendering */
  snapshot(): TerrainCell[][] {
    return this.cells.map(row => row.map(c => ({ ...c })))
  }
}
