// ============================================================
// Three.js RTS Game — Procedural Terrain Generator
// Generates a grid of terrain types (grass/water/mountain)
// using a seeded PRNG. Water and mountain cells are impassable
// and are marked blocked in the pathfinding grid.
// ============================================================

import type { Vector3 } from '../types'
import type { AStarPathfinder } from './AStarPathfinder'

export type TerrainType = 'grass' | 'water' | 'mountain'

/** Deterministic seeded PRNG (mulberry32) */
function mulberry32(seed: number): () => number {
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

  /** Generate terrain grid. Mostly grass, with water/mountain patches. */
  private generate(): TerrainCell[][] {
    const rng = mulberry32(this.seed)
    const grid: TerrainCell[][] = []
    for (let r = 0; r < this.gridSize; r++) {
      const row: TerrainCell[] = []
      for (let c = 0; c < this.gridSize; c++) {
        const roll = rng()
        let type: TerrainType = 'grass'
        if (roll < 0.08) type = 'water'
        else if (roll < 0.15) type = 'mountain'
        row.push({ type, passable: type === 'grass' })
      }
      grid.push(row)
    }
    // Ensure spawn area (center) is passable grass
    const mid = Math.floor(this.gridSize / 2)
    for (let r = mid - 2; r <= mid + 2; r++)
      for (let c = mid - 2; c <= mid + 2; c++)
        if (grid[r] && grid[r][c]) grid[r][c] = { type: 'grass', passable: true }
    return grid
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
