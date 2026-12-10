// ============================================================
// Three.js RTS Game — Production Logic (pure, no store access)
// #3: unit production costs resources (charged when queued).
// #5: the town center produces gatherers.
// #61: the mill works — each owned mill adds +5 inventory
// capacity to the faction's gatherers (issue option (a)).
// #82: the lumberjack type is gone — workers gather wood AND
// gold (the target node's resourceType decides).
// Values are a first balancing pass — Epic 3 (#15) will tune
// them with simulation data.
// ============================================================

import type { BaseEntity, Building, FactionValue, Unit } from '../types'

export interface ResourceCost {
  wood: number
  gold: number
}

/** Cost per producible unit type. Unknown types have no cost entry
 *  and therefore cannot be queued. #63: sapper added (fortress unit). */
export const UNIT_COSTS: Record<string, ResourceCost> = {
  worker: { wood: 0, gold: 50 },
  warrior: { wood: 0, gold: 60 },
  archer: { wood: 25, gold: 30 },
  sapper: { wood: 50, gold: 70 },
}

/** Which building produces which unit types (#5: town center added,
 *  #63: fortress produces sappers). */
export const PRODUCIBLE_UNITS: Record<string, string[]> = {
  towncenter: ['worker'],
  barracks: ['warrior'],
  bow_caserne: ['archer'],
  fortress: ['sapper'],
}

/** #82: unit types that may auto-assign to resource nodes. Workers are
 *  the only gatherer — the node's resourceType decides what they harvest. */
export const GATHERER_UNITS = new Set(['worker'])

export function unitCost(unitTypeId: string): ResourceCost | null {
  return UNIT_COSTS[unitTypeId] ?? null
}

export function canAffordUnit(
  res: { wood: number; gold: number },
  unitTypeId: string,
): boolean {
  const c = UNIT_COSTS[unitTypeId]
  if (!c) return false
  return res.wood >= c.wood && res.gold >= c.gold
}

export function canProduce(buildingType: string, unitTypeId: string): boolean {
  return (PRODUCIBLE_UNITS[buildingType] ?? []).includes(unitTypeId)
}

/** #10: cancelling a queue item refunds part of the unit's cost. */
export const QUEUE_CANCEL_REFUND_RATE = 0.5

/** #61: each mill a faction owns adds this much carry capacity to that
 *  faction's gatherers (issue option (a): processing bonus, pure logic,
 *  no rate change). Applied dynamically from the mill count — destroying
 *  the mill takes the bonus away again. */
export const MILL_CAPACITY_BONUS = 5

/** #61: count the faction's mills in the entity map.
 *  #64: construction-site mills don't count — the bonus only applies
 *  once the mill is finished. */
export function countMills(entities: Map<string, BaseEntity>, faction: FactionValue): number {
  let n = 0
  for (const e of entities.values()) {
    if (e.type === 'building' && e.faction === faction && (e as Building).buildingType === 'mill' && (e as Building).state !== 'site') n++
  }
  return n
}

/** #61: effective carry capacity = unit base capacity + 5 per owned mill. */
export function effectiveInventoryCapacity(unit: Unit, millCount: number): number {
  return unit.maxInventoryCapacity + MILL_CAPACITY_BONUS * millCount
}

export function refundForUnit(unitTypeId: string): ResourceCost {
  const c = UNIT_COSTS[unitTypeId]
  if (!c) return { wood: 0, gold: 0 }
  return {
    wood: Math.floor(c.wood * QUEUE_CANCEL_REFUND_RATE),
    gold: Math.floor(c.gold * QUEUE_CANCEL_REFUND_RATE),
  }
}