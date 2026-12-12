// ============================================================
// Three.js RTS Game — TooltipSystem
// Pure logic: builds hover-tooltip content for any entity.
// Rendering (drei Html) lives in components/Tooltip.tsx.
// ============================================================

import type { BaseEntity, Building, ResourceNode, Unit } from '../types'
import { buildingLabel, unitLabel } from './Labels'
import { BUILD_COST } from './BuildMenuLogic'
import { HOUSE_POP_BONUS, MILL_CAPACITY_BONUS, QUEUE_CAP, UNIT_COSTS, effectiveInventoryCapacity } from './ProductionLogic'

export interface TooltipContent {
  title: string
  lines: string[]
}

/** "Cost: 50w / 20g" — zero parts are omitted; null when nothing costs. */
function costLine(wood: number, gold: number): string | null {
  const parts: string[] = []
  if (wood > 0) parts.push(`${wood}w`)
  if (gold > 0) parts.push(`${gold}g`)
  if (parts.length === 0) return null
  return `Cost: ${parts.join(' / ')}`
}

/** Build tooltip content for an entity (title + info lines).
 *  `millCount` (#61) — the faction's owned mills — makes the mill carry
 *  bonus visible on gatherer tooltips. */
export function tooltipFor(entity: BaseEntity, millCount = 0): TooltipContent {
  if (entity.type === 'unit') {
    const u = entity as Unit
    const lines = [`HP: ${u.hp}/${u.maxHp}`, `Action: ${u.action}`]
    const cost = UNIT_COSTS[u.unitType]
    if (cost) {
      const line = costLine(cost.wood, cost.gold)
      if (line) lines.push(line)
    }
    // #61: gatherers show carried/effective capacity so the mill bonus
    // (MILL_CAPACITY_BONUS per owned mill) is visible at a glance.
    if (u.unitType === 'worker') {
      const carried = u.inventory.wood + u.inventory.gold
      lines.push(`Carry: ${carried}/${effectiveInventoryCapacity(u, millCount)}`)
    } else {
      const carried = u.inventory.wood + u.inventory.gold
      if (carried > 0) {
        lines.push(`Carrying: 🪵${u.inventory.wood} 💰${u.inventory.gold}`)
      }
    }
    return { title: unitLabel(u.unitType), lines }
  }

  if (entity.type === 'building') {
    const b = entity as Building
    const lines = [`HP: ${b.hp}/${b.maxHp}`]
    // #64: construction sites state their remaining build time.
    if (b.state === 'site') {
      lines.push(`Under construction: ${Math.max(0, Math.ceil(b.buildRemaining ?? 0))}s left`)
    }
    // #61: the mill's effect — stated on the mill itself.
    if (b.buildingType === 'mill') {
      lines.push(`Bonus: +${MILL_CAPACITY_BONUS} carry capacity per gatherer`)
    }
    // #69: the house's effect — stated on the house itself.
    if (b.buildingType === 'house') {
      lines.push(`Bonus: +${HOUSE_POP_BONUS} population cap`)
    }
    const cost = BUILD_COST[b.buildingType]
    if (cost) {
      const line = costLine(cost.wood, cost.gold)
      if (line) lines.push(line)
    }
    if (b.productionQueue.length > 0) {
      // #69: show the queue cap (n/m) where the units pile up.
      lines.push(`Queue: ${b.productionQueue.length}/${QUEUE_CAP}`)
    }
    return { title: buildingLabel(b.buildingType), lines }
  }

  const r = entity as ResourceNode
  return {
    title: `${r.resourceType === 'gold' ? '💰 Gold' : '🪵 Wood'} Node`,
    lines: [`Remaining: ${Math.floor(r.amount)}`, `Rate: ${r.ratePerSecond}/s`],
  }
}
