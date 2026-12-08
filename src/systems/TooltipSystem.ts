// ============================================================
// Three.js RTS Game — TooltipSystem
// Pure logic: builds hover-tooltip content for any entity.
// Rendering (drei Html) lives in components/Tooltip.tsx.
// ============================================================

import type { BaseEntity, Building, ResourceNode, Unit } from '../types'
import { buildingLabel, unitLabel } from './Labels'
import { BUILD_COST } from './BuildMenuLogic'
import { UNIT_COSTS } from './ProductionLogic'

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

/** Build tooltip content for an entity (title + info lines). */
export function tooltipFor(entity: BaseEntity): TooltipContent {
  if (entity.type === 'unit') {
    const u = entity as Unit
    const lines = [`HP: ${u.hp}/${u.maxHp}`, `Action: ${u.action}`]
    const cost = UNIT_COSTS[u.unitType]
    if (cost) {
      const line = costLine(cost.wood, cost.gold)
      if (line) lines.push(line)
    }
    const carried = u.inventory.wood + u.inventory.gold
    if (carried > 0) {
      lines.push(`Carrying: 🪵${u.inventory.wood} 💰${u.inventory.gold}`)
    }
    return { title: unitLabel(u.unitType), lines }
  }

  if (entity.type === 'building') {
    const b = entity as Building
    const lines = [`HP: ${b.hp}/${b.maxHp}`]
    const cost = BUILD_COST[b.buildingType]
    if (cost) {
      const line = costLine(cost.wood, cost.gold)
      if (line) lines.push(line)
    }
    if (b.productionQueue.length > 0) {
      lines.push(`Queue: ${b.productionQueue.length} unit(s)`)
    }
    return { title: buildingLabel(b.buildingType), lines }
  }

  const r = entity as ResourceNode
  return {
    title: `${r.resourceType === 'gold' ? '💰 Gold' : '🪵 Wood'} Node`,
    lines: [`Remaining: ${Math.floor(r.amount)}`, `Rate: ${r.ratePerSecond}/s`],
  }
}
