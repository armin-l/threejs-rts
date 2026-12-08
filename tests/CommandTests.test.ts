// ============================================================
// Right-click command tests (#8: move / attack / gather orders)
// Written FIRST per TDD — observed failing before implementation.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import type { GameStore } from './helpers/simClock'
import { resolveOrders } from '../src/systems/CommandSystem'
import { UNIT_COMBAT_STATS } from '../src/systems/CombatSystem'

describe('resolveOrders (pure command resolution, #8)', () => {
  const mkStore = () => createGameStore()

  it('ground target: every selected unit gets a move order', () => {
    const s = mkStore()
    const a = s.getState().addUnit({ unitType: 'worker', position: { x: 5, y: 0, z: 5 } })
    const b = s.getState().addUnit({ unitType: 'warrior', position: { x: 6, y: 0, z: 5 } })
    s.getState().selectUnits([a, b])
    const orders = resolveOrders([a, b], s.getState().entitiesById, { kind: 'ground', position: { x: 9, z: 9 } })
    expect(orders).toHaveLength(2)
    expect(orders.every((o) => o.kind === 'move')).toBe(true)
  })

  it('enemy unit: combat units attack, gatherers reposition', () => {
    const s = mkStore()
    const w = s.getState().addUnit({ unitType: 'warrior', position: { x: 5, y: 0, z: 5 } })
    const g = s.getState().addUnit({ unitType: 'worker', position: { x: 5, y: 0, z: 6 } })
    const enemy = s.getState().addUnit({
      unitType: 'warrior',
      position: { x: 20, y: 0, z: 20 },
      faction: 'neutral_ai',
    })
    const orders = resolveOrders([w, g], s.getState().entitiesById, { kind: 'entity', id: enemy })
    const byUnit = Object.fromEntries(orders.map((o) => [o.unitId, o]))
    expect(byUnit[w].kind).toBe('attack')
    expect(byUnit[g].kind).toBe('move')
  })

  it('enemy building: combat units attack it', () => {
    const s = mkStore()
    const w = s.getState().addUnit({ unitType: 'warrior', position: { x: 5, y: 0, z: 5 } })
    // #15: the connectivity guard rejects placements that would split the map
    // — (20,20) is an articulation point on the seed-1337 terrain. Place on
    // the first cell that accepts the building instead of a fixed coordinate.
    let tc: string | null = null
    for (let r = 2; r < 48 && !tc; r++) {
      for (let c = 2; c < 48 && !tc; c++) {
        tc = s.getState().addBuilding({ buildingType: 'towncenter', position: { x: c + 0.5, y: 0, z: r + 0.5 }, faction: 'neutral_ai' })
      }
    }
    expect(tc).not.toBeNull()
    const orders = resolveOrders([w], s.getState().entitiesById, { kind: 'entity', id: tc! })
    expect(orders[0]).toMatchObject({ kind: 'attack', targetId: tc })
  })

  it('resource node: gatherers gather, combat units move there', () => {
    const s = mkStore()
    const g = s.getState().addUnit({ unitType: 'worker', position: { x: 5, y: 0, z: 5 } })
    const w = s.getState().addUnit({ unitType: 'warrior', position: { x: 5, y: 0, z: 6 } })
    const node = s.getState().addResourceNode({ position: { x: 12, y: 0, z: 12 }, resourceType: 'gold' })
    const orders = resolveOrders([g, w], s.getState().entitiesById, { kind: 'entity', id: node })
    const byUnit = Object.fromEntries(orders.map((o) => [o.unitId, o]))
    expect(byUnit[g].kind).toBe('gather')
    expect(byUnit[g]).toMatchObject({ nodeId: node })
    expect(byUnit[w].kind).toBe('move')
  })

  it('friendly target: everyone moves there', () => {
    const s = mkStore()
    const a = s.getState().addUnit({ unitType: 'worker', position: { x: 5, y: 0, z: 5 } })
    const b = s.getState().addUnit({ unitType: 'warrior', position: { x: 20, y: 0, z: 20 } })
    const orders = resolveOrders([a], s.getState().entitiesById, { kind: 'entity', id: b })
    expect(orders[0]).toMatchObject({ kind: 'move' })
  })

  it('empty or foreign selection: no orders', () => {
    const s = mkStore()
    const enemy = s.getState().addUnit({ unitType: 'warrior', position: { x: 1, y: 0, z: 1 }, faction: 'neutral_ai' })
    expect(resolveOrders([], s.getState().entitiesById, { kind: 'ground', position: { x: 2, z: 2 } })).toEqual([])
    // enemy units never receive orders even if "selected"
    expect(resolveOrders([enemy], s.getState().entitiesById, { kind: 'ground', position: { x: 2, z: 2 } })).toEqual([])
    // unknown ids are ignored
    expect(resolveOrders(['nope'], s.getState().entitiesById, { kind: 'ground', position: { x: 2, z: 2 } })).toEqual([])
  })

  it('every combat unit type is covered by the combat filter', () => {
    // guard: if a new combat unit type ships, it must be in COMBAT stats
    for (const t of Object.keys(UNIT_COMBAT_STATS)) {
      const s = mkStore()
      const u = s.getState().addUnit({ unitType: t, position: { x: 5, y: 0, z: 5 } })
      const enemy = s.getState().addUnit({ unitType: 'warrior', position: { x: 9, y: 0, z: 9 }, faction: 'neutral_ai' })
      const orders = resolveOrders([u], s.getState().entitiesById, { kind: 'entity', id: enemy })
      expect(orders[0].kind, `${t} should attack`).toBe('attack')
    }
  })
})

describe('rightClickCommand store action (#8)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
  })

  it('ground: selected units get moving orders toward the point', () => {
    const u = store.getState().addUnit({ unitType: 'worker', position: { x: 5, y: 0, z: 5 } })
    store.getState().selectUnits([u])
    const n = store.getState().rightClickCommand({ kind: 'ground', position: { x: 9, z: 9 } })
    expect(n).toBe(1)
    const unit = store.getState().entitiesById.get(u)! as { action: string; target: { x: number; z: number } }
    expect(unit.action).toBe('moving')
    expect(unit.target).toMatchObject({ x: 9, z: 9 })
  })

  it('node: gatherers receive the node id as gather target', () => {
    const u = store.getState().addUnit({ unitType: 'worker', position: { x: 5, y: 0, z: 5 } })
    const node = store.getState().addResourceNode({ position: { x: 12, y: 0, z: 12 }, resourceType: 'gold' })
    store.getState().selectUnits([u])
    store.getState().rightClickCommand({ kind: 'entity', id: node })
    const unit = store.getState().entitiesById.get(u)! as { targetNodeId?: string }
    expect(unit.targetNodeId).toBe(node)
  })

  it('enemy: combat units switch to attacking', () => {
    const u = store.getState().addUnit({ unitType: 'warrior', position: { x: 5, y: 0, z: 5 } })
    const enemy = store.getState().addUnit({ unitType: 'warrior', position: { x: 9, y: 0, z: 9 }, faction: 'neutral_ai' })
    store.getState().selectUnits([u])
    store.getState().rightClickCommand({ kind: 'entity', id: enemy })
    const unit = store.getState().entitiesById.get(u)! as { action: string; targetId?: string }
    expect(unit.action).toBe('attacking')
    expect(unit.targetId).toBe(enemy)
  })

  it('empty selection: no-op returning 0', () => {
    expect(store.getState().rightClickCommand({ kind: 'ground', position: { x: 1, z: 1 } })).toBe(0)
  })

  it('explicit ground move disables auto-gather re-assignment (#5 interplay)', () => {
    const u = store.getState().addUnit({ unitType: 'worker', position: { x: 5, y: 0, z: 5 } })
    store.getState().addResourceNode({ position: { x: 30, y: 0, z: 30 }, resourceType: 'gold' })
    store.getState().selectUnits([u])
    store.getState().rightClickCommand({ kind: 'ground', position: { x: 6, z: 6 } })
    // teleport-arrive: clear the path so the unit is idle at the destination
    const raw = store.getState().entitiesById.get(u)! as { path: unknown[]; action: string }
    raw.path = []
    raw.action = 'idle'
    store.getState().tickTurn(0.016)
    const unit = store.getState().entitiesById.get(u)! as { targetNodeId?: string; action: string }
    // the auto-assign pass must NOT pull the worker back to the node
    expect(unit.targetNodeId).toBeUndefined()
  })
})