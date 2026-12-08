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

  /** True if a building footprint fits at pos: cell passable AND the
   *  placement does not disconnect the walkable map (#15 connectivity guard). */
  canPlace(pos: Vector3): boolean {
    const cell = this.cellOf(pos)
    if (!cell) return false
    const [r, c] = cell
    const grid = this.pathfinder.grid
    if (r < 0 || r >= grid.length || c < 0 || c >= grid[r].length || !grid[r][c]) return false
    // #15: a building must never seal off a corridor or a base — that left
    // both armies in separate components, nobody could reach anybody and the
    // match could not end (sim seed 900113: 900 s timeout, 58 frozen units).
    // Temporarily block the cell and reject when the number of connected
    // passable components grows. Pre-fragmented terrain (islands) is fine:
    // the component count only reacts to NEW splits.
    const before = this.countComponents()
    grid[r][c] = false
    const after = this.countComponents()
    grid[r][c] = true
    return after <= before
  }

  /** Number of 4-connected components among passable cells (#15 guard). */
  private countComponents(): number {
    const grid = this.pathfinder.grid
    const rows = grid.length
    const cols = grid[0]?.length ?? 0
    const seen = new Uint8Array(rows * cols)
    const stack: number[] = []
    let components = 0
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!grid[r][c] || seen[r * cols + c]) continue
        components++
        seen[r * cols + c] = 1
        stack.push(r * cols + c)
        while (stack.length) {
          const k = stack.pop()!
          const rr = (k / cols) | 0
          const cc = k % cols
          if (rr > 0 && grid[rr - 1][cc] && !seen[(rr - 1) * cols + cc]) { seen[(rr - 1) * cols + cc] = 1; stack.push((rr - 1) * cols + cc) }
          if (rr < rows - 1 && grid[rr + 1][cc] && !seen[(rr + 1) * cols + cc]) { seen[(rr + 1) * cols + cc] = 1; stack.push((rr + 1) * cols + cc) }
          if (cc > 0 && grid[rr][cc - 1] && !seen[rr * cols + cc - 1]) { seen[rr * cols + cc - 1] = 1; stack.push(rr * cols + cc - 1) }
          if (cc < cols - 1 && grid[rr][cc + 1] && !seen[rr * cols + cc + 1]) { seen[rr * cols + cc + 1] = 1; stack.push(rr * cols + cc + 1) }
        }
      }
    }
    return components
  }

  /** Place a building: mark its cell blocked in the pathfinding grid */
  place(buildingId: string, pos: Vector3): boolean {
    if (!this.canPlace(pos)) return false
    const [r, c] = this.cellOf(pos)!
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
