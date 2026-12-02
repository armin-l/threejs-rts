// ============================================================
// Three.js RTS Game — TooltipSystem
// Pure logic: builds hover-tooltip content for any entity.
// Rendering (drei Html) lives in components/Tooltip.tsx.
// ============================================================

import type { BaseEntity, Building, ResourceNode, Unit } from '../types'

export interface TooltipContent {
  title: string
  lines: string[]
}

const UNIT_LABELS: Record<string, string> = {
  worker: 'Worker',
  lumberjack: 'Lumberjack',
  warrior: 'Warrior',
  archer: 'Archer',
  sapper: 'Sapper',
}

const BUILDING_LABELS: Record<string, string> = {
  towncenter: 'Town Center',
  barracks: 'Barracks',
  bow_caserne: 'Bow Caserne',
}

/** Build tooltip content for an entity (title + info lines). */
export function tooltipFor(entity: BaseEntity): TooltipContent {
  if (entity.type === 'unit') {
    const u = entity as Unit
    const lines = [`HP: ${u.hp}/${u.maxHp}`, `Action: ${u.action}`]
    const carried = u.inventory.wood + u.inventory.gold
    if (carried > 0) {
      lines.push(`Carrying: 🪵${u.inventory.wood} 💰${u.inventory.gold}`)
    }
    return { title: UNIT_LABELS[u.unitType] ?? u.unitType, lines }
  }

  if (entity.type === 'building') {
    const b = entity as Building
    const lines = [`HP: ${b.hp}/${b.maxHp}`]
    if (b.productionQueue.length > 0) {
      lines.push(`Queue: ${b.productionQueue.length} unit(s)`)
    }
    return { title: BUILDING_LABELS[b.buildingType] ?? b.buildingType, lines }
  }

  const r = entity as ResourceNode
  return {
    title: `${r.resourceType === 'gold' ? '💰 Gold' : '🪵 Wood'} Node`,
    lines: [`Remaining: ${Math.floor(r.amount)}`, `Rate: ${r.ratePerSecond}/s`],
  }
}
