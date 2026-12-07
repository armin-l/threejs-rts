// ============================================================
// Three.js RTS Game — Placement System
// Building placement on the grid with collision detection:
// a cell already occupied by another building cannot be used.
// ============================================================

import type { AStarPathfinder } from './AStarPathfinder'
import type { Vector3 } from '../types'

export class PlacementSystem {
  private readonly pathfinder: AStarPathfinder

  constructor(pathfinder: AStarPathfinder) {
    this.pathfinder = pathfinder
  }

  /** Grid cell (row, col) for a world position; null if out of bounds */
  cellOf(pos: Vector3): [number, number] | null {
    return this.pathfinder.toGrid(pos)
  }

  /** True if a building footprint fits at pos (cell passable) */
  canPlace(pos: Vector3): boolean {
    const cell = this.cellOf(pos)
    if (!cell) return false
    const [r, c] = cell
    const grid = this.pathfinder.grid
    return r >= 0 && r < grid.length && c >= 0 && c < grid[r].length && grid[r][c]
  }

  /** Place a building: mark its cell blocked in the pathfinding grid */
  place(buildingId: string, pos: Vector3): boolean {
    const cell = this.cellOf(pos)
    if (!cell) return false
    const [r, c] = cell
    if (!this.pathfinder.grid[r][c]) return false
    this.pathfinder.blockCells(buildingId, r, r, c, c)
    return true
  }

  /** Nearest free (passable, unoccupied) cell around `center`, scanned
   *  in square rings r = 1..maxRadius (#14 AI expansions). */
  nearestFreeSpot(center: Vector3, maxRadius = 10): Vector3 | null {
    for (let r = 1; r <= maxRadius; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
          const pos = { x: center.x + dx, y: center.y, z: center.z + dz }
          if (this.canPlace(pos)) return pos
        }
      }
    }
    return null
  }

  /** Remove a building: free its cells again */
  remove(buildingId: string): void {
    this.pathfinder.unblockCells(buildingId)
  }
}
