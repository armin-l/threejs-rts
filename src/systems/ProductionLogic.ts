// ============================================================
// Three.js RTS Game — Production Logic (pure, no store access)
// #3: unit production costs resources (charged when queued).
// #5: the town center produces gatherers (worker/lumberjack).
// Values are a first balancing pass — Epic 3 (#15) will tune
// them with simulation data.
// ============================================================

export interface ResourceCost {
  wood: number
  gold: number
}

/** Cost per producible unit type. Unknown types (e.g. sapper) have no
 *  cost entry and therefore cannot be queued. */
export const UNIT_COSTS: Record<string, ResourceCost> = {
  worker: { wood: 0, gold: 50 },
  lumberjack: { wood: 0, gold: 50 },
  warrior: { wood: 0, gold: 60 },
  archer: { wood: 25, gold: 30 },
}

/** Which building produces which unit types (#5: town center added). */
export const PRODUCIBLE_UNITS: Record<string, string[]> = {
  towncenter: ['worker', 'lumberjack'],
  barracks: ['warrior'],
  bow_caserne: ['archer'],
}

/** Preferred resource node per gatherer unit type — used by the
 *  auto-assignment pass so respawned workers resume the economy
 *  without a command layer (#5). */
export const GATHERER_PREFERRED_NODE: Record<string, 'gold' | 'wood'> = {
  worker: 'gold',
  lumberjack: 'wood',
}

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

export function refundForUnit(unitTypeId: string): ResourceCost {
  const c = UNIT_COSTS[unitTypeId]
  if (!c) return { wood: 0, gold: 0 }
  return {
    wood: Math.floor(c.wood * QUEUE_CANCEL_REFUND_RATE),
    gold: Math.floor(c.gold * QUEUE_CANCEL_REFUND_RATE),
  }
}