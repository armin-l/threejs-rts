// ============================================================
// Three.js RTS Game — Build Menu Logic
// Pure, store-independent helpers for the build menu:
// which building types are buildable, their costs, and an
// affordability check. Rendering lives in components/BuildMenu.tsx.
// ============================================================

import type { Building, BuildingTypeValue, Resources, Vector3 } from '../types'

/** Building types the player can place from scratch.
 *  Towncenter is the starting HQ and is NOT buildable. */
export const BUILDABLE_TYPES: BuildingTypeValue[] = [
  'barracks',
  'bow_caserne',
  'mine_fortress',
  'watchtower',
  'fortress',
  'mill',
  'house', // #69: +5 pop cap per finished house
]

/** Resource cost to place each buildable building. */
export const BUILD_COST: Record<BuildingTypeValue, { wood: number; gold: number }> = {
  barracks:      { wood: 50, gold: 20 },
  bow_caserne:   { wood: 40, gold: 30 },
  mine_fortress: { wood: 30, gold: 40 },
  watchtower:    { wood: 20, gold: 20 },
  fortress:      { wood: 60, gold: 60 },
  mill:          { wood: 25, gold: 15 },
  house:         { wood: 30, gold: 10 }, // #69: wood-first pop building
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
  house:         400, // #69: flimsy — losing pop is the real cost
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
// #64: construction — buildings are placed as a site (Baustelle)
// and finish after BUILD_SECONDS of sim time. While a site: 25 % HP
// (attackable, counter-play), no production/mill/base function.
// ------------------------------------------------------------

/** Construction time per building type, in sim seconds. */
export const BUILD_SECONDS: Record<BuildingTypeValue, number> = {
  mill:          10,
  house:         10, // #69: simple building, like the mill
  watchtower:    10,
  barracks:      15,
  bow_caserne:   15,
  fortress:      20,
  mine_fortress: 20,
  towncenter:    30,
}

/** A site starts at this fraction of the building's max HP. */
export const SITE_HP_FRACTION = 0.25

/** Cancelling a site refunds this fraction of the build cost
 *  (same pattern as QUEUE_CANCEL_REFUND_RATE for units). */
export const CONSTRUCTION_CANCEL_REFUND_RATE = 0.5

/** Construction fraction 0..1 for a building; 1 for finished ones. */
export function constructionProgress(b: Building): number {
  if (b.state !== 'site') return 1
  const total = BUILD_SECONDS[b.buildingType] ?? 0
  if (total <= 0) return 1
  const remaining = b.buildRemaining ?? total
  return Math.min(1, Math.max(0, 1 - remaining / total))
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
