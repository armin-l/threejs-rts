// ============================================================
// Three.js RTS Game — Build Menu Logic
// Pure, store-independent helpers for the build menu:
// which building types are buildable, their costs, and an
// affordability check. Rendering lives in components/BuildMenu.tsx.
// ============================================================

import type { BuildingTypeValue, Resources, Vector3 } from '../types'

/** Building types the player can place from scratch.
 *  Towncenter is the starting HQ and is NOT buildable. */
export const BUILDABLE_TYPES: BuildingTypeValue[] = [
  'barracks',
  'bow_caserne',
  'mine_fortress',
  'watchtower',
  'fortress',
  'mill',
]

/** Resource cost to place each buildable building. */
export const BUILD_COST: Record<BuildingTypeValue, { wood: number; gold: number }> = {
  barracks:      { wood: 50, gold: 20 },
  bow_caserne:   { wood: 40, gold: 30 },
  mine_fortress: { wood: 30, gold: 40 },
  watchtower:    { wood: 20, gold: 20 },
  fortress:      { wood: 60, gold: 60 },
  mill:          { wood: 25, gold: 15 },
  towncenter:    { wood: 0, gold: 0 }, // not buildable, kept for completeness
}

/** Hit points per building type (#13) — defence spending must matter. */
export const BUILDING_HP: Record<BuildingTypeValue, number> = {
  towncenter:    1500,
  barracks:      800,
  bow_caserne:   700,
  mine_fortress: 900,
  watchtower:    600,
  fortress:      1200,
  mill:          500,
}

/** True if the player can afford `type` with the given resources. */
export function canAfford(resources: Resources, type: BuildingTypeValue): boolean {
  const cost = BUILD_COST[type]
  if (!cost) return false
  return resources.wood >= cost.wood && resources.gold >= cost.gold
}

/** True if `type` is placeable from the build menu. */
export function isBuildable(type: BuildingTypeValue): boolean {
  return BUILDABLE_TYPES.includes(type)
}

// ------------------------------------------------------------
// #21: single source of truth for "can this building go here?"
// Used by the build ghost preview AND placeBuilding, so the ghost
// can never lie about the outcome of a click.
// ------------------------------------------------------------

export type PlacementReason = 'not_buildable' | 'unaffordable' | 'blocked'

export interface PlacementVerdict {
  ok: boolean
  reason: PlacementReason | null
}

/** Evaluate a placement: buildable → affordable → cell free. */
export function evaluatePlacement(
  type: BuildingTypeValue,
  position: Vector3,
  resources: Resources,
  canPlaceAt: (pos: Vector3) => boolean,
): PlacementVerdict {
  if (!isBuildable(type)) return { ok: false, reason: 'not_buildable' }
  if (!canAfford(resources, type)) return { ok: false, reason: 'unaffordable' }
  if (!canPlaceAt(position)) return { ok: false, reason: 'blocked' }
  return { ok: true, reason: null }
}
