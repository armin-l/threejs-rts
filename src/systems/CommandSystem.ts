// ============================================================
// CommandSystem (#8): pure resolution of right-click targets into
// unit orders. The store applies the orders via its existing
// moveUnit/attackUnit actions.
//
// Smart-command rules (AoE style):
//   - ground            -> every selected unit moves there
//   - enemy unit/building -> combat units attack, the rest reposition
//   - resource node     -> gatherers gather, combat units move there
//   - friendly target   -> everyone moves there
// ============================================================

import type { BaseEntity, FactionValue, Unit } from '../types'
import { UNIT_COMBAT_STATS } from './CombatSystem'
import { GATHERER_UNITS } from './ProductionLogic'

export type CommandTarget =
  | { kind: 'ground'; position: { x: number; z: number } }
  | { kind: 'entity'; id: string }

export type UnitOrder =
  | { unitId: string; kind: 'move'; position: { x: number; y: number; z: number } }
  | { unitId: string; kind: 'attack'; targetId: string; position: { x: number; y: number; z: number } }
  | { unitId: string; kind: 'gather'; nodeId: string; position: { x: number; y: number; z: number } }

const COMBAT_UNIT_TYPES: ReadonlySet<string> = new Set(Object.keys(UNIT_COMBAT_STATS))
// #82: gatherers are the GATHERER_UNITS set — the node's resourceType
// decides what a gather order harvests, not the unit type.
const GATHERER_UNIT_TYPES: ReadonlySet<string> = GATHERER_UNITS

export function resolveOrders(
  selectedIds: string[],
  entities: Map<string, BaseEntity>,
  target: CommandTarget,
  playerFaction: FactionValue = 'player_1',
): UnitOrder[] {
  const orders: UnitOrder[] = []

  // Only the player's own living units ever receive orders.
  const mine: Unit[] = []
  for (const id of selectedIds) {
    const e = entities.get(id)
    if (e && e.type === 'unit' && e.faction === playerFaction) mine.push(e as Unit)
  }
  if (mine.length === 0) return orders

  if (target.kind === 'ground') {
    for (const u of mine) {
      orders.push({ unitId: u.id, kind: 'move', position: { x: target.position.x, y: 0, z: target.position.z } })
    }
    return orders
  }

  const t = entities.get(target.id)
  if (!t) return orders
  const tPos = { x: t.position.x, y: t.position.y ?? 0, z: t.position.z }
  const isEnemy = t.faction !== playerFaction

  if (isEnemy && (t.type === 'unit' || t.type === 'building')) {
    for (const u of mine) {
      if (COMBAT_UNIT_TYPES.has(u.unitType)) {
        orders.push({ unitId: u.id, kind: 'attack', targetId: t.id, position: tPos })
      } else {
        // Gatherers do not attack; they reposition instead.
        orders.push({ unitId: u.id, kind: 'move', position: tPos })
      }
    }
    return orders
  }

  if (t.type === 'resource_node') {
    for (const u of mine) {
      if (GATHERER_UNIT_TYPES.has(u.unitType)) {
        orders.push({ unitId: u.id, kind: 'gather', nodeId: t.id, position: tPos })
      } else {
        orders.push({ unitId: u.id, kind: 'move', position: tPos })
      }
    }
    return orders
  }

  // Friendly unit/building: move there.
  for (const u of mine) {
    orders.push({ unitId: u.id, kind: 'move', position: tPos })
  }
  return orders
}