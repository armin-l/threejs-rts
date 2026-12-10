// ============================================================
// Production regression tests (#3: costs, #5: gatherer production)
// Written FIRST per TDD — observed failing before implementation.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import {
  UNIT_COSTS,
  unitCost,
  canAffordUnit,
  PRODUCIBLE_UNITS,
  canProduce,
} from '../src/systems/ProductionLogic'
import { createGameStore } from '../src/store/gameStore'
import { seedSimWorld, findEntity, simulate, type GameStore } from './helpers/simClock'
import type { Building, Unit } from '../src/types'

describe('ProductionLogic (pure)', () => {
  it('every producible unit type has a cost entry (#3)', () => {
    const producible = new Set(Object.values(PRODUCIBLE_UNITS).flat())
    expect(producible.size).toBeGreaterThan(0)
    for (const u of producible) {
      expect(unitCost(u), `missing cost for ${u}`).not.toBeNull()
      const c = UNIT_COSTS[u]
      expect(c.gold + c.wood).toBeGreaterThan(0)
      expect(Number.isFinite(c.gold)).toBe(true)
      expect(Number.isFinite(c.wood)).toBe(true)
    }
  })

  it('canAffordUnit requires both resources', () => {
    const res = { wood: 100, gold: 100 }
    expect(canAffordUnit(res, 'worker')).toBe(true)
    expect(canAffordUnit({ wood: 0, gold: 50 }, 'worker')).toBe(true)
    expect(canAffordUnit({ wood: 100, gold: 10 }, 'worker')).toBe(false)
    // archer costs wood too
    expect(canAffordUnit({ wood: 0, gold: 1000 }, 'archer')).toBe(false)
    // unknown unit type is never affordable
    expect(canAffordUnit(res, 'sapper')).toBe(false)
  })

  it('town center produces gatherers (#5, #82: workers gather both resources)', () => {
    expect(canProduce('towncenter', 'worker')).toBe(true)
    expect(canProduce('towncenter', 'lumberjack')).toBe(false) // type removed (#82)
    expect(PRODUCIBLE_UNITS.towncenter).toContain('worker')
  })

  it('military buildings cannot produce gatherers', () => {
    expect(canProduce('barracks', 'worker')).toBe(false)
    expect(canProduce('bow_caserne', 'worker')).toBe(false)
    expect(canProduce('barracks', 'warrior')).toBe(true)
  })
})

describe('queueProduction charges costs (#3)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
    store.setState({ playerResources: { wood: 100, gold: 200 } })
  })

  const tc = () =>
    findEntity<Building>(
      store,
      (e) => e.type === 'building' && e.buildingType === 'towncenter' && e.faction === 'player_1',
    )
  const barracks = () =>
    findEntity<Building>(
      store,
      (e) => e.type === 'building' && e.buildingType === 'barracks' && e.faction === 'player_1',
    )

  it('queues a worker at the town center and deducts the cost', () => {
    const cost = UNIT_COSTS.worker
    expect(store.getState().queueProduction(tc().id, 'worker')).toBe(true)
    expect(store.getState().playerResources.gold).toBe(200 - cost.gold)
    expect(tc().productionQueue).toHaveLength(1)
  })

  it('refuses and charges nothing when unaffordable', () => {
    store.setState({ playerResources: { wood: 0, gold: 10 } })
    expect(store.getState().queueProduction(tc().id, 'worker')).toBe(false)
    expect(store.getState().playerResources.gold).toBe(10)
    expect(tc().productionQueue).toHaveLength(0)
  })

  it('refuses units the building cannot produce', () => {
    expect(store.getState().queueProduction(barracks().id, 'worker')).toBe(false)
    expect(barracks().productionQueue).toHaveLength(0)
    expect(store.getState().playerResources.gold).toBe(200)
  })

  it('refuses unit types with no cost entry (e.g. sapper)', () => {
    expect(store.getState().queueProduction(tc().id, 'sapper')).toBe(false)
    expect(store.getState().playerResources.gold).toBe(200)
  })
})

describe('economy recovers after total gatherer loss (#5)', () => {
  it('respawned workers auto-gather and income resumes', () => {
    const store = createGameStore()
    seedSimWorld(store)
    store.setState({ playerResources: { wood: 50, gold: 200 } })

    // Kill every gatherer — the classic "unsaveable" state from #5
    for (const [id, e] of Array.from(store.getState().entitiesById.entries())) {
      if (e.type === 'unit' && (e as Unit).unitType === 'worker') {
        store.getState().removeUnit(id)
      }
    }
    simulate(store, 5)
    // No gatherers left: income is dead, gold untouched
    expect(store.getState().playerResources.gold).toBe(200)

    // Produce a new worker at the town center
    const tc = findEntity<Building>(
      store,
      (e) => e.type === 'building' && e.buildingType === 'towncenter' && e.faction === 'player_1',
    )
    expect(store.getState().queueProduction(tc.id, 'worker')).toBe(true)

    simulate(store, 12)
    const worker = findEntity<Unit>(
      store,
      (e) => e.type === 'unit' && e.unitType === 'worker',
    )
    // Spawned (~10s build) and auto-assigned to a gold node — never idle again
    expect(worker.action).not.toBe('idle')

    simulate(store, 28)
    // First deposit cycle completed: income resumed
    expect(store.getState().playerResources.gold).toBeGreaterThan(150)
  })
})