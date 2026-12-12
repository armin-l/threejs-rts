// ============================================================
// Three.js RTS Game — A* Grid-Based Pathfinding
// Buildings block paths; units navigate around them on a discrete grid.
// ============================================================

import type { Vector3 } from '../types'

interface PathfinderConfig {
  gridSize: number       // NxN world-space dimensions (cells)
  cellSize: number       // meters per cell edge
}

/** Public read-only snapshot of navigation state for rendering/UI consumers */
export interface PublicPathGrid {
  get grid(): boolean[][]        // shallow copy each row
  gridSize: number
  cellSize: number
  obstacles: Map<string, Vector3[]>   // building positions mapped to their occupied cells
}

/** Priority-queue node ordered by f-score */
class PriorityNode {
  constructor(
    public g: number,
    public h: number,
    public f: number,
    public row: number,
    public col: number,
    public parent: PriorityNode | null = null,
  ) {}
}

const DIRS: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0]]    // cardinal only

function key(r: number, c: number): string { return `${r},${c}` }

function manhattan(a: [number, number], b: [number, number]): number {
  return Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1])
}

// ---- Min-Heap Priority Queue (correct binary heap) ---------------

class MinHeap {
  private data: PriorityNode[] = []
  get size(): number { return this.data.length }

  push(node: PriorityNode): void {
    this.data.push(node)
    this._siftUp(this.data.length - 1)
  }

  pop(): PriorityNode | undefined {
    if (!this.size) return undefined
    const top = this.data[0]
    const last = this.data.length - 1
    this._swap(0, last)
    this.data.pop()
    this._siftDown(0)
    return top
  }

  private _cmp(a: PriorityNode, b: PriorityNode): number { return a.f - b.f }
  private _swap(i: number, j: number): void {
    const t = this.data[i]; this.data[i] = this.data[j]; this.data[j] = t
  }
  private _left(n: number): number { return 2 * n + 1 }

  private _siftUp(n: number): void {
    while (n > 0) {
      const p = Math.floor((n - 1) / 2)
      if (this._cmp(this.data[n], this.data[p]) < 0) { this._swap(n, p); n = p }
      else break
    }
  }

  private _siftDown(n: number): void {
    const size = this.data.length
    let c = this._left(n)
    while (c < size) {
      if (c + 1 < size && this._cmp(this.data[c + 1], this.data[c]) < 0) c++
      if (this._cmp(this.data[c], this.data[n]) < 0) { this._swap(n, c); n = c; c = this._left(n) }
      else break
    }
  }
}

/** A* pathfinder that works on a walkability grid. Buildings are pre-marked as blocked cells. */
export class AStarPathfinder implements PublicPathGrid {
  readonly config: PathfinderConfig
  /** NxN matrix — false means "blocked by building" */
  grid: boolean[][]        // true = passable, false = blocked
  obstacles: Map<string, Vector3[]>   // id → world-space occupied cell centers
  cachedPaths: Map<string, Vector3[]> = new Map()

  constructor(config: PathfinderConfig) {
    this.config = config
    this.grid = []
    for (let r = 0; r < config.gridSize; r++) {
      const row: boolean[] = []
      for (let c = 0; c < config.gridSize; c++) row.push(true)
      this.grid.push(row)
    }
    this.obstacles = new Map()
  }

  get gridSize(): number { return this.config.gridSize }
  get cellSize(): number { return this.config.cellSize }

  blockCells(obstacleId: string, minR: number, maxR: number, minC: number, maxC: number): void {
    const occupied: Vector3[] = []
    for (let r = Math.max(0, minR); r <= Math.min(this.grid.length - 1, maxR); r++) {
      for (let c = Math.max(0, minC); c <= Math.min(this.grid[0].length - 1, maxC); c++) {
        if (!this.grid[r][c]) continue          // already marked
        this.grid[r][c] = false                   // now blocked
        occupied.push({ x: c * this.config.cellSize + this.config.cellSize / 2, y: 0, z: r * this.config.cellSize + this.config.cellSize / 2 })
      }
    }
    this.obstacles.set(obstacleId, occupied)
    // #67: cached paths were computed against the OLD grid — one crossing a
    // freshly blocked cell would march units straight into the building.
    // Drop the whole cache; A* refills it on demand (cache = optimisation,
    // never correctness).
    if (occupied.length > 0) this.cachedPaths.clear()
  }

  unblockCells(obstacleId: string): void {
    const occ = this.obstacles.get(obstacleId)
    if (!occ) return
    for (const p of occ) {
      const row = Math.floor(p.z / this.config.cellSize - 0.5)
      const col = Math.floor(p.x / this.config.cellSize - 0.5)
      if (row >= 0 && row < this.grid.length && col >= 0 && col < this.grid[row]?.length) {
        this.grid[row][col] = true
      }
    }
    this.obstacles.delete(obstacleId)
    // #67: same staleness rule as blockCells — the terrain changed, the
    // cache was computed against something that no longer exists.
    this.cachedPaths.clear()
  }

  /** #18: Rebuild the grid to its pristine state (match restart) — clears
   *  every building block, the obstacle registry and cached paths. Terrain
   *  blocks must be re-applied afterwards via TerrainGenerator#applyToPathfinder. */
  reset(): void {
    for (const row of this.grid) row.fill(true)
    this.obstacles.clear()
    this.cachedPaths.clear()
  }

  /** #79: Rebuild the grid at a DIFFERENT size (map-size presets: 64/96/128).
   *  Same contract as reset(): terrain blocks must be re-applied afterwards.
   *  No-op when the size is unchanged. */
  resize(gridSize: number): void {
    if (!Number.isFinite(gridSize) || gridSize <= 0 || gridSize === this.config.gridSize) return
    this.config.gridSize = Math.trunc(gridSize)
    this.grid = []
    for (let r = 0; r < this.config.gridSize; r++) {
      const row: boolean[] = []
      for (let c = 0; c < this.config.gridSize; c++) row.push(true)
      this.grid.push(row)
    }
    this.obstacles.clear()
    this.cachedPaths.clear()
  }

  toGrid(pos: Vector3): [number, number] | null {
    const col = Math.round((pos.x - this.config.cellSize * 0.5) / this.config.cellSize)
    const row = Math.round((pos.z - this.config.cellSize * 0.5) / this.config.cellSize)
    if (row < 0 || row >= this.grid.length || col < 0 || col >= this.grid[0]?.length) return null
    return [row, col]
  }

  /** Public snapshot getter — used by gameStore.pathGrid getter */
  get gridSnapshot(): boolean[][] { return this.grid.map(r => [...r]) }

  toPublic(): PublicPathGrid {
    // Arrows capture `this` lexically — an object-literal getter would
    // rebind `this` to the literal itself (regression: grid -> undefined).
    const liveGrid = () => this.gridSnapshot
    const liveObstacles = () => new Map(this.obstacles)
    // Type the literal as PublicPathGrid directly (getters satisfy the
    // interface); Object.freeze then yields Readonly<PublicPathGrid>, which
    // is assignable to PublicPathGrid — no unsafe cast needed (#34).
    const snapshot: PublicPathGrid = {
      get grid() { return liveGrid() },
      gridSize: this.config.gridSize,
      cellSize: this.config.cellSize,
      get obstacles() { return liveObstacles() },
    }
    return Object.freeze(snapshot)
  }

  findPath(startW: Vector3, endW: Vector3): Vector3[] {
    const cacheKey = `${startW.x},${startW.y},${startW.z}_${endW.x},${endW.y},${endW.z}`
    const cached = this.cachedPaths.get(cacheKey)
    if (cached !== undefined && cached.length > 1) return cached

    const s = this.toGrid(startW); if (!s) return []
    const e = this.toGrid(endW);   if (!e) return []

    const openSet = new MinHeap()
    const cameFrom = new Map<string, PriorityNode | null>()
    const gScore = new Map<string, number>()

    const sn = new PriorityNode(0, manhattan(s, e), manhattan(s, e), s[0], s[1])
    gScore.set(key(sn.row, sn.col), 0)
    cameFrom.set(key(sn.row, sn.col), null)
    openSet.push(sn)

    while (openSet.size) {
      const cur = openSet.pop()!
      const ck = key(cur.row, cur.col)
      if (ck === key(e[0], e[1])) break           // reached goal

      for (const [dr, dc] of DIRS) {
        const nr = cur.row + dr, nc = cur.col + dc
        const nk = key(nr, nc)
        if (nr < 0 || nr >= this.grid.length || nc < 0 || nc >= this.grid[nr].length) continue
        if (!this.grid[nr][nc]) continue             // blocked by building

        const tentativeG = (gScore.get(ck) ?? Infinity) + 1
        const existingG = gScore.get(nk) ?? Infinity
        if (tentativeG >= existingG) continue         // not better

        const nh = manhattan([nr, nc], e)
        const neighbor = new PriorityNode(tentativeG, nh, tentativeG + nh, nr, nc, cur)
        cameFrom.set(nk, neighbor)
        gScore.set(nk, tentativeG)
        openSet.push(neighbor)
      }
    }

    // Reconstruct path from end → start via backpointers
    const eKey = key(e[0], e[1])
    const node = cameFrom.get(eKey)
    if (!node) return []

    const waypoints: Vector3[] = []
    let n: PriorityNode | null = node
    while (n) {
      waypoints.unshift({ x: n.col * this.config.cellSize + this.config.cellSize / 2, y: 0, z: n.row * this.config.cellSize + this.config.cellSize / 2 })
      n = n.parent
    }

    this.cachedPaths.set(cacheKey, waypoints)
    return waypoints
  }
}
