// ============================================================
// Three.js RTS Game — Production Logic (pure, no store access)
// #3: unit production costs resources (charged when queued).
// #5: the town center produces gatherers.
// #61: the mill works — each owned mill adds +5 inventory
// capacity to the faction's gatherers (issue option (a)).
// #82: the lumberjack type is gone — workers gather wood AND
// gold (the target node's resourceType decides).
// #69: population cap (base 10, +5 per finished house) and a
// per-building production queue cap — enforced in economySlice.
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

// ------------------------------------------------------------
// #69: population cap — every faction starts with POP_CAP_BASE
// slots; each FINISHED house adds HOUSE_POP_BONUS. Derived from
// the live roster (DEC-012 countMills pattern): a destroyed house
// lowers the cap again immediately — no bookkeeping, no drift.
// ------------------------------------------------------------

/** #69: base population cap per faction (owner decision 2026-12-12). */
export const POP_CAP_BASE = 10

/** #69: each finished house adds this many pop slots. */
export const HOUSE_POP_BONUS = 5

/** #69: max units in the production queue of one building. */
export const QUEUE_CAP = 5

/** #69: count the faction's finished houses in the entity map.
 *  Construction sites don't count — same rule as countMills (#64). */
export function countHouses(entities: Map<string, BaseEntity>, faction: FactionValue): number {
  let n = 0
  for (const e of entities.values()) {
    if (e.type === 'building' && e.faction === faction && (e as Building).buildingType === 'house' && (e as Building).state !== 'site') n++
  }
  return n
}

/** #69: living units of a faction — `dying` corpses hold no pop. */
export function countLivingUnits(entities: Map<string, BaseEntity>, faction: FactionValue): number {
  let n = 0
  for (const e of entities.values()) {
    if (e.type === 'unit' && e.faction === faction && !(e as Unit).dying) n++
  }
  return n
}

/** #87: count the faction's unfinished production orders — units already
 *  in training reserve a pop slot, so a faction at 9/10 cannot queue its
 *  way past the cap. Items with `completedAt` set are about to leave the
 *  queue (their unit is already on the roster at that point), so they
 *  don't count — no double reservation. */
export function countQueuedUnits(entities: Map<string, BaseEntity>, faction: FactionValue): number {
  let n = 0
  for (const e of entities.values()) {
    if (e.type === 'building' && e.faction === faction) {
      for (const item of (e as Building).productionQueue) {
        if (item.completedAt === undefined) n++
      }
    }
  }
  return n
}

/** #69: effective pop cap = base + 5 per finished house. */
export function popCapFor(entities: Map<string, BaseEntity>, faction: FactionValue): number {
  return POP_CAP_BASE + HOUSE_POP_BONUS * countHouses(entities, faction)
}

/** #69: true while the faction may start NEW unit training.
 *  #87: queued (in-training) units reserve pop too — accepted orders
 *  still finish after a house loss (productionPhase never re-checks the
 *  cap), but no NEW order may push the faction past its cap. */
export function canTrainUnit(entities: Map<string, BaseEntity>, faction: FactionValue): boolean {
  return countLivingUnits(entities, faction) + countQueuedUnits(entities, faction) < popCapFor(entities, faction)
}

export function refundForUnit(unitTypeId: string): ResourceCost {
  const c = UNIT_COSTS[unitTypeId]
  if (!c) return { wood: 0, gold: 0 }
  return {
    wood: Math.floor(c.wood * QUEUE_CANCEL_REFUND_RATE),
    gold: Math.floor(c.gold * QUEUE_CANCEL_REFUND_RATE),
  }
}