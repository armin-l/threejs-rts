// ============================================================
// Three.js RTS Game — World Seeding (Issue #18 / #39 / #77)
//
// Builds the initial match world: player base, resource nodes, two
// gathering units and the far-away AI base. Extracted from main.tsx
// so that resetMatch() can re-run it idempotently — before, seeding
// only ever happened at module import time.
//
// #77: the preferred spots below (16,16 / 32,24 / 12,28 / 28,12) are
// HINTS, not promises. The seeded terrain is salt-and-pepper noise
// (~15 % water/mountain per cell), so a hardcoded base landed on
// impassable ground in ~1 match out of 7: addBuilding returned null
// (no player town center), resource nodes sat on water (unreachable
// economy) and workers spawned inside mountains. Every placement now
// falls back to the nearest valid cell, and everything player-side is
// seeded inside the town center's reachable component (BFS), so the
// economy can always run. All scans have deterministic tie-breaking.
// ============================================================

import type { BaseEntity, BuildingTypeValue, FactionValue, Unit, Vector3 } from '../types'

interface TerrainLike {
  snapshot(): { passable: boolean }[][]
  /** Terrain cell lookup — present on TerrainGenerator (row = z, col = x). */
  cellAt(row: number, col: number): { passable: boolean } | null
}

/** The subset of the store state seedWorld touches. Structured typing keeps
 *  this module free of a runtime import cycle with gameStore.ts. */
export interface SeedWorldState {
  entitiesById: Map<string, BaseEntity>
  terrain: TerrainLike
  addBuilding(opts: { buildingType: BuildingTypeValue; position: Vector3; faction?: FactionValue; instant?: boolean }): string | null
  addResourceNode(opts: { position: Vector3; resourceType: 'gold' | 'wood'; amount?: number }): string
  addUnit(opts?: Partial<Unit>): string
  moveUnit(unitId: string, target: Vector3, targetNodeId?: string): void
}

/** A terrain cell in world coordinates (x = col, z = row). */
interface Cell { x: number; z: number }

const cellKey = (c: Cell): string => `${c.x},${c.z}`
const dist = (a: Cell, b: Cell): number => Math.hypot(a.x - b.x, a.z - b.z)

/** All passable cells of the terrain snapshot. */
function passableCells(terrain: TerrainLike): Cell[] {
  const cells = terrain.snapshot()
  const out: Cell[] = []
  for (let r = 0; r < cells.length; r++) {
    for (let c = 0; c < cells[r].length; c++) {
      if (cells[r][c].passable) out.push({ x: c, z: r })
    }
  }
  return out
}

/** Passable cells around (cx, cz) ordered by square ring (nearest ring
 *  first), then Euclidean distance, then coordinates — deterministic. */
function ringCells(terrain: TerrainLike, cx: number, cz: number, maxR: number): Cell[] {
  const cheb = (c: Cell) => Math.max(Math.abs(c.x - cx), Math.abs(c.z - cz))
  return passableCells(terrain)
    .filter((c) => cheb(c) <= maxR)
    .sort((a, b) => cheb(a) - cheb(b) || dist(a, { x: cx, z: cz }) - dist(b, { x: cx, z: cz }) || a.x - b.x || a.z - b.z)
}

/** Passable cells whose Euclidean distance from (cx, cz) lies within
 *  [minD, maxD], ordered by proximity to the inner bound (so the closest
 *  viable ring comes first), then distance, then coordinates. */
function cellsInRange(terrain: TerrainLike, cx: number, cz: number, minD: number, maxD: number): Cell[] {
  return passableCells(terrain)
    .map((c) => ({ c, d: dist(c, { x: cx, z: cz }) }))
    .filter(({ d }) => d >= minD && d <= maxD)
    .sort((a, b) => Math.abs(a.d - minD) - Math.abs(b.d - minD) || a.d - b.d || a.c.x - b.c.x || a.c.z - b.c.z)
    .map(({ c }) => c)
}

/** Passable cells at least minD away from (px, pz), FARTHEST first —
 *  used to put the AI base across the map. */
function cellsFar(terrain: TerrainLike, px: number, pz: number, minD: number): Cell[] {
  return passableCells(terrain)
    .map((c) => ({ c, d: dist(c, { x: px, z: pz }) }))
    .filter(({ d }) => d >= minD)
    .sort((a, b) => b.d - a.d || a.c.x - b.c.x || a.c.z - b.c.z)
    .map(({ c }) => c)
}

/** 4-connected flood fill over passable terrain cells — the component
 *  (cx, cz) lives in. Buildings are NOT considered here; occupancy is
 *  tracked separately so nodes/workers never land on a blocked cell. */
function reachableMask(terrain: TerrainLike, r0: number, c0: number): Uint8Array {
  const cells = terrain.snapshot()
  const rows = cells.length
  const cols = cells[0]?.length ?? 0
  const mask = new Uint8Array(rows * cols)
  if (r0 < 0 || r0 >= rows || c0 < 0 || c0 >= cols || !cells[r0][c0].passable) return mask
  const stack: number[] = [r0 * cols + c0]
  mask[r0 * cols + c0] = 1
  while (stack.length) {
    const k = stack.pop()!
    const r = (k / cols) | 0
    const c = k % cols
    const push = (rr: number, cc: number) => {
      if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) return
      const idx = rr * cols + cc
      if (mask[idx] || !cells[rr][cc].passable) return
      mask[idx] = 1
      stack.push(idx)
    }
    push(r - 1, c); push(r + 1, c); push(r, c - 1); push(r, c + 1)
  }
  return mask
}

/** Try candidates in order until addBuilding accepts one (the placement
 *  system's connectivity guard can reject even passable cells). */
function placeBuilding(
  store: SeedWorldState,
  buildingType: BuildingTypeValue,
  faction: FactionValue,
  candidates: Cell[],
): string | null {
  for (const c of candidates) {
    // #64: starting bases are pre-built (instant) — no ghost-building
    // window when a match loads.
    const id = store.addBuilding({ buildingType, position: { x: c.x, y: 0, z: c.z }, faction, instant: true })
    if (id) return id
  }
  return null
}

/** Nearest reachable, unoccupied cell to `preferred` within [minD, maxD]
 *  of the town center. */
function findNodeSpot(
  store: SeedWorldState,
  preferred: Cell,
  tc: Cell,
  mask: Uint8Array,
  occupied: Set<string>,
  minD: number,
  maxD: number,
): Cell | null {
  const cols = store.terrain.snapshot()[0]?.length ?? 0
  const candidates = passableCells(store.terrain)
    .filter((c) => mask[c.z * cols + c.x] === 1 && !occupied.has(cellKey(c)))
    .map((c) => ({ c, dTc: dist(c, tc), dPref: dist(c, preferred) }))
    .filter(({ dTc }) => dTc >= minD && dTc <= maxD)
    .sort((a, b) => a.dPref - b.dPref || a.dTc - b.dTc || a.c.x - b.c.x || a.c.z - b.c.z)
  return candidates[0]?.c ?? null
}

/** Cell of a placed entity, for occupancy tracking. */
function cellOf(e: BaseEntity | undefined): Cell | null {
  if (!e) return null
  return { x: e.position.x, z: e.position.z }
}

/** Seed the initial match world into the given (store) state.
 *  Call exactly once per match — from module setup AND from resetMatch(). */
export function seedWorld(store: SeedWorldState): void {
  const terrain = store.terrain
  const occupied = new Set<string>()

  const markOccupied = (id: string | null): Cell | null => {
    const c = cellOf(id ? store.entitiesById.get(id) : undefined)
    if (c) occupied.add(cellKey(c))
    return c
  }

  // 1) Player town center — preferred (16,16), nearest valid cell otherwise.
  //    The generator guarantees grass in the centre 5×5, so a placement
  //    within ring 20 always exists in practice; the throw keeps a corrupt
  //    terrain loud instead of silently starting a broken match.
  const tcId = placeBuilding(store, 'towncenter', 'player_1', ringCells(terrain, 16, 16, 20))
  if (!tcId) throw new Error('#77: no placeable town-center cell found — terrain seed is corrupt')
  const tc = markOccupied(tcId)!

  // 2) Player barracks — preferred (32,24) when its ground is valid,
  //    otherwise the nearest ring around the (possibly moved) TC.
  const barracksPref: Cell = { x: 32, z: 24 }
  const barracksCandidates = [
    ...(terrain.cellAt(barracksPref.z, barracksPref.x)?.passable ? [barracksPref] : []),
    ...ringCells(terrain, tc.x, tc.z, 12).filter((c) => !occupied.has(cellKey(c))),
  ]
  markOccupied(placeBuilding(store, 'barracks', 'player_1', barracksCandidates))

  // 3) AI base across the map — the win condition needs its town center,
  //    so retry down the "farthest first" list until one sticks.
  const aiTc = markOccupied(placeBuilding(store, 'towncenter', 'neutral_ai', cellsFar(terrain, tc.x, tc.z, 15)))
  if (aiTc) {
    markOccupied(placeBuilding(
      store, 'barracks', 'neutral_ai',
      cellsInRange(terrain, aiTc.x, aiTc.z, 2, 6).filter((c) => !occupied.has(cellKey(c))),
    ))
  }

  // 4) Reachability mask from the TC — nodes and workers must live inside
  //    it, otherwise the economy is walled off (#77).
  const cells = terrain.snapshot()
  const cols = cells[0]?.length ?? 0
  const mask = reachableMask(terrain, tc.z, tc.x)
  const reachable = (c: Cell): boolean => mask[c.z * cols + c.x] === 1

  // 5) Resource nodes — preferred (12,28) gold / (28,12) wood, snapped to
  //    the nearest reachable cell within [6, 26] of the TC. Each node is
  //    registered as occupied before the next search so the two never
  //    share a cell.
  const goldSpot = findNodeSpot(store, { x: 12, z: 28 }, tc, mask, occupied, 6, 26)
  if (goldSpot) occupied.add(cellKey(goldSpot))
  const woodSpot = findNodeSpot(store, { x: 28, z: 12 }, tc, mask, occupied, 6, 26)
  if (woodSpot) occupied.add(cellKey(woodSpot))

  const goldNode = goldSpot
    ? store.addResourceNode({ position: { x: goldSpot.x, y: 0, z: goldSpot.z }, resourceType: 'gold' })
    : null
  const woodNode = woodSpot
    ? store.addResourceNode({ position: { x: woodSpot.x, y: 0, z: woodSpot.z }, resourceType: 'wood' })
    : null

  // 6) Two workers on reachable cells next to the TC, each sent to a node
  //    (#82: workers harvest either resource — the node type decides).
  //    Preferred spots (8,8)/(24,16) first — but only while the TC still
  //    lives near them; a relocated TC spawns its workers around itself.
  const workerPrefs: Cell[] = [{ x: 8, z: 8 }, { x: 24, z: 16 }]
  const prefOk = (c: Cell): boolean => reachable(c) && !occupied.has(cellKey(c)) && dist(c, tc) <= 12
  const ringSpots = ringCells(terrain, tc.x, tc.z, 4)
    .filter((c) => reachable(c) && !occupied.has(cellKey(c)) && dist(c, tc) >= 1)
  const spawnSpots = [
    ...workerPrefs.filter(prefOk),
    ...ringSpots.filter((c) => !workerPrefs.some((p) => cellKey(p) === cellKey(c))),
  ]
  const node1 = goldNode ? store.entitiesById.get(goldNode) : undefined
  const node2 = woodNode ? store.entitiesById.get(woodNode) : undefined
  const u1 = store.addUnit({ unitType: 'worker', position: spawnSpots[0] ? { x: spawnSpots[0].x, y: 0, z: spawnSpots[0].z } : { x: tc.x, y: 0, z: tc.z } })
  const u2 = store.addUnit({ unitType: 'worker', position: spawnSpots[1] ? { x: spawnSpots[1].x, y: 0, z: spawnSpots[1].z } : { x: tc.x, y: 0, z: tc.z } })
  if (spawnSpots[0]) occupied.add(cellKey(spawnSpots[0]))
  if (spawnSpots[1]) occupied.add(cellKey(spawnSpots[1]))
  if (node1) store.moveUnit(u1, node1.position, goldNode!)
  if (node2) store.moveUnit(u2, node2.position, woodNode!)
}