// ============================================================
// Three.js RTS Game — World Seeding (Issue #18 / #39)
//
// Builds the initial match world: player base, resource nodes, two
// gathering units and the far-away AI base. Extracted from main.tsx
// so that resetMatch() can re-run it idempotently — before, seeding
// only ever happened at module import time.
// ============================================================

import type { BaseEntity, BuildingTypeValue, FactionValue, Unit, Vector3 } from '../types'

interface TerrainLike { snapshot(): { passable: boolean }[][] }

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

/** Farthest passable terrain cell from (px, pz) — deterministic via the
 *  seeded terrain generator. Used to place the AI base across the map. */
function findFarPassableCell(
  terrain: TerrainLike,
  px: number,
  pz: number,
): { x: number; y: number; z: number } | null {
  const cells = terrain.snapshot()
  let best: { x: number; y: number; z: number } | null = null
  let bestD = -1
  for (let r = 0; r < cells.length; r++) {
    for (let c = 0; c < cells[r].length; c++) {
      if (!cells[r][c].passable) continue
      const d = Math.hypot(c - px, r - pz)
      if (d > bestD) {
        bestD = d
        best = { x: c, y: 0, z: r }
      }
    }
  }
  return bestD >= 15 ? best : null
}

/** Passable cell within [minD, maxD] of (cx, cz), preferring cells closest
 *  to minD (so the AI barracks sits near its town center). */
function findPassableCellNear(
  terrain: TerrainLike,
  cx: number,
  cz: number,
  minD: number,
  maxD: number,
): { x: number; y: number; z: number } | null {
  const cells = terrain.snapshot()
  let best: { x: number; y: number; z: number } | null = null
  let bestScore = Infinity
  for (let r = 0; r < cells.length; r++) {
    for (let c = 0; c < cells[r].length; c++) {
      if (!cells[r][c].passable) continue
      const d = Math.hypot(c - cx, r - cz)
      if (d < minD || d > maxD) continue
      const score = Math.abs(d - minD)
      if (score < bestScore) {
        bestScore = score
        best = { x: c, y: 0, z: r }
      }
    }
  }
  return best
}

/** Seed the initial match world into the given (store) state.
 *  Call exactly once per match — from module setup AND from resetMatch(). */
export function seedWorld(store: SeedWorldState): void {
  // #64: starting bases are pre-built (instant) — no ghost-building
  // window when a match loads.
  store.addBuilding({ buildingType: 'towncenter', position: { x: 16, y: 0, z: 16 }, instant: true })
  store.addBuilding({ buildingType: 'barracks', position: { x: 32, y: 0, z: 24 }, instant: true })

  const goldNode = store.addResourceNode({ position: { x: 12, y: 0, z: 28 }, resourceType: 'gold' })
  const woodNode = store.addResourceNode({ position: { x: 28, y: 0, z: 12 }, resourceType: 'wood' })

  // Spawn two workers and send them to gather (#82: workers harvest
  // either resource — the node type decides)
  const u1 = store.addUnit({ unitType: 'worker', position: { x: 8, y: 0, z: 8 } })
  const u2 = store.addUnit({ unitType: 'worker', position: { x: 24, y: 0, z: 16 } })

  const node1 = store.entitiesById.get(goldNode)!
  const node2 = store.entitiesById.get(woodNode)!
  store.moveUnit(u1, node1.position, goldNode)
  store.moveUnit(u2, node2.position, woodNode)

  // AI base: without any buildings the win condition would instantly declare
  // the player victorious, and AISystem would have nothing to produce from.
  const aiTcSpot = findFarPassableCell(store.terrain, 16, 16)
  if (aiTcSpot) {
    store.addBuilding({ buildingType: 'towncenter', position: aiTcSpot, faction: 'neutral_ai', instant: true })
    const aiBarracksSpot = findPassableCellNear(store.terrain, aiTcSpot.x, aiTcSpot.z, 2, 6)
    if (aiBarracksSpot) {
      store.addBuilding({ buildingType: 'barracks', position: aiBarracksSpot, faction: 'neutral_ai', instant: true })
    }
  }
}
