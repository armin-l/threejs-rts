// ============================================================
// Three.js RTS Game — Gathering System
// Units with action 'gathering' accumulate resources per tick.
// MVP rule: worker → gold, lumberjack → wood.
// ============================================================

import type { BaseEntity, Unit, Resources } from '../types'

export type GatherResource = 'wood' | 'gold'
export type GatherCallback = (unit: Unit, resource: GatherResource, amount: number) => void

/** Gather rate per unit type (units per tick) */
const GATHER_RATE: Record<string, number> = {
  worker: 5,      // gold per tick at mine
  lumberjack: 2,  // wood per tick at forest
}

export class GatheringSystem {
  /**
   * One game tick: for every unit currently gathering, push its
   * per-tick yield through the callback (store handles accumulation).
   */
  tick(
    entities: Map<string, BaseEntity>,
    _resources: Resources,
    cb: GatherCallback,
  ): void {
    for (const e of entities.values()) {
      if (e.type !== 'unit') continue
      const u = e as Unit
      if (u.action !== 'gathering') continue

      const resource: GatherResource = u.unitType === 'lumberjack' ? 'wood' : 'gold'
      const rate = u.gatherRate ?? GATHER_RATE[u.unitType] ?? 1
      cb(u, resource, rate)
    }
  }
}
