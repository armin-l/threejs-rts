// ============================================================
// Three.js RTS Game — Gathering System
// Units with action 'gathering' accumulate resources per tick.
// MVP rule: worker → gold, lumberjack → wood.
// ============================================================

import type { BaseEntity, Unit, Resources } from '../types'

export type GatherResource = 'wood' | 'gold'
export type GatherCallback = (unit: Unit, resource: GatherResource, amount: number) => void

/** Gather rate per unit type — resource units per SECOND (#4: rates are
 *  time-based and scaled by dt, so yield no longer depends on frame rate). */
const GATHER_RATE: Record<string, number> = {
  worker: 2,      // gold per second at mine
  lumberjack: 2,  // wood per second at forest
}

export class GatheringSystem {
  /**
   * One game tick: for every unit currently gathering, push its
   * yield-through-the-callback = rate × dt (store handles accumulation).
   */
  tick(
    entities: Map<string, BaseEntity>,
    _resources: Resources,
    cb: GatherCallback,
    dtSeconds: number,
  ): void {
    for (const e of entities.values()) {
      if (e.type !== 'unit') continue
      const u = e as Unit
      if (u.action !== 'gathering') continue

      const resource: GatherResource = u.unitType === 'lumberjack' ? 'wood' : 'gold'
      const rate = u.gatherRate ?? GATHER_RATE[u.unitType] ?? 1
      cb(u, resource, rate * dtSeconds)
    }
  }
}
