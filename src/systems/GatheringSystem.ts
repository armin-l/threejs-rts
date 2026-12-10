// ============================================================
// Three.js RTS Game — Gathering System
// Units with action 'gathering' accumulate resources per tick.
// #82: the gathered resource comes from the TARGET NODE's
// resourceType — workers can harvest wood AND gold. The old
// unit-type rule (worker → gold, lumberjack → wood) credited the
// wrong pool and drained the wrong node.
// ============================================================

import type { BaseEntity, ResourceNode, Resources, Unit } from '../types'

export type GatherResource = 'wood' | 'gold'
export type GatherCallback = (unit: Unit, resource: GatherResource, amount: number) => void

/** Gather rate per unit type — resource units per SECOND (#4: rates are
 *  time-based and scaled by dt, so yield no longer depends on frame rate).
 *  #82: symmetric — the worker gathers both resources at the same rate;
 *  the node's resourceType decides WHAT is gathered. */
const GATHER_RATE: Record<string, number> = {
  worker: 2,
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

      // #82: derive the resource from the targeted node, never from the
      // unit type. Fallback (should never happen: the store only sets
      // 'gathering' next to a node): worker's default pool.
      const node = u.targetNodeId ? entities.get(u.targetNodeId) : undefined
      const resource: GatherResource =
        node && node.type === 'resource_node' ? (node as ResourceNode).resourceType : 'gold'
      const rate = u.gatherRate ?? GATHER_RATE[u.unitType] ?? 1
      cb(u, resource, rate * dtSeconds)
    }
  }
}