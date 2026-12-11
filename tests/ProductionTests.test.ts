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
  MILL_CAPACITY_BONUS,
  countMills,
  effectiveInventoryCapacity,
} from '../src/systems/ProductionLogic'
import { createGameStore } from '../src/store/gameStore'
import { BUILD_SECONDS } from '../src/systems/BuildMenuLogic'
import { seedSimWorld, findEntity, simulate, type GameStore } from './helpers/simClock'
import type { BaseEntity, Building, Unit } from '../src/types'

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
    // unknown unit types are never affordable (#63: sapper has a cost now)
    expect(canAffordUnit(res, 'dragon')).toBe(false)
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

  it('refuses unit types with no cost entry (unknown type)', () => {
    expect(store.getState().queueProduction(tc().id, 'dragon')).toBe(false)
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
    // Spawned (~10s build) and auto-assigned to its nearest node — never
    // idle again (#79: with nodes scaled across the map the nearest one is
    // no longer necessarily gold — DEC-011 keeps "nearest wins").
    expect(worker.action).not.toBe('idle')

    simulate(store, 28)
    // First deposit cycle completed: income resumed. The auto-gather pass
    // picks the nearest node, which on the new maps can sit right beside
    // the TC — so income resumes on EITHER stream (post-cost baselines:
    // gold 150, wood 50).
    const res = store.getState().playerResources
    expect(res.gold > 150 || res.wood > 50).toBe(true)
  })
})

// ------------------------------------------------------------
// #63: sapper is producible — the fortress builds it
// ------------------------------------------------------------

describe('Sapper production via fortress (#63)', () => {
  it('fortress produces sapper exclusively; no other building can', () => {
    expect(UNIT_COSTS.sapper).toEqual({ wood: 50, gold: 70 })
    expect(canProduce('fortress', 'sapper')).toBe(true)
    expect(canProduce('fortress', 'worker')).toBe(false)
    expect(canProduce('fortress', 'warrior')).toBe(false)
    expect(canProduce('barracks', 'sapper')).toBe(false)
    expect(canProduce('towncenter', 'sapper')).toBe(false)
  })

  it('queueing a sapper at the fortress charges the cost', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    seedSimWorld(store)
    const fortressId = store.getState().addBuilding({
      buildingType: 'fortress', faction: 'player_1', position: { x: 25, y: 0, z: 25 },
    })
    expect(fortressId, 'fortress placement failed').not.toBeNull()
    // #64: the fortress rises first — a site cannot train anything.
    simulate(store, BUILD_SECONDS.fortress + 1)
    const before = { ...store.getState().playerResources }
    store.getState().gatherWood(100)
    store.getState().gatherGold(100)

    expect(store.getState().queueProduction(fortressId!, 'sapper')).toBe(true)
    expect(store.getState().playerResources).toEqual({ wood: before.wood + 100 - 50, gold: before.gold + 100 - 70 })
    const fortress = store.getState().entitiesById.get(fortressId!) as Building
    expect(fortress.productionQueue.map((q) => q.unitTypeId)).toContain('sapper')

    // Town center still refuses sappers even when affordable.
    const tc = findEntity<Building>(store, (e) => e.type === 'building' && e.buildingType === 'towncenter')
    expect(store.getState().queueProduction(tc.id, 'sapper')).toBe(false)
  })

  it('refuses a sapper the player cannot afford (no side effects)', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    seedSimWorld(store)
    const fortressId = store.getState().addBuilding({
      buildingType: 'fortress', faction: 'player_1', position: { x: 25, y: 0, z: 25 },
    })!
    // #64: finish construction so the refusal under test is the
    // affordability path, not the site gate.
    simulate(store, BUILD_SECONDS.fortress + 1)
    store.setState({ playerResources: { wood: 0, gold: 0 } })
    expect(store.getState().queueProduction(fortressId, 'sapper')).toBe(false)
    expect(store.getState().playerResources).toEqual({ wood: 0, gold: 0 })
    const fortress = store.getState().entitiesById.get(fortressId) as Building
    expect(fortress.productionQueue).toHaveLength(0)
  })

  it('a queued sapper spawns through the production phase', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    seedSimWorld(store)
    const fortressId = store.getState().addBuilding({
      buildingType: 'fortress', faction: 'player_1', position: { x: 25, y: 0, z: 25 },
    })!
    // #64: construction first, then queue + spawn.
    simulate(store, BUILD_SECONDS.fortress + 1)
    store.getState().gatherWood(100)
    store.getState().gatherGold(100)
    expect(store.getState().queueProduction(fortressId, 'sapper', 5)).toBe(true)
    simulate(store, 8)
    const sapper = [...store.getState().entitiesById.values()].find(
      (e) => e.type === 'unit' && (e as Unit).unitType === 'sapper' && (e as Unit).faction === 'player_1',
    )
    expect(sapper, 'sapper never spawned').toBeDefined()
  })
})

// ------------------------------------------------------------
// #61: the mill works — +5 carry capacity per owned mill
// ------------------------------------------------------------

describe('Mill capacity bonus (pure, #61)', () => {
  const mkWorker = (): Unit => ({
    id: 'w1', type: 'unit', unitType: 'worker', faction: 'player_1',
    position: { x: 1, y: 0, z: 1 }, hp: 100, maxHp: 100, action: 'gathering',
    inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 10,
  })

  it('MILL_CAPACITY_BONUS is 5 (issue option (a))', () => {
    expect(MILL_CAPACITY_BONUS).toBe(5)
  })

  it('effectiveInventoryCapacity adds the bonus per mill', () => {
    const w = mkWorker()
    expect(effectiveInventoryCapacity(w, 0)).toBe(20)
    expect(effectiveInventoryCapacity(w, 1)).toBe(25)
    expect(effectiveInventoryCapacity(w, 3)).toBe(35)
  })

  it('countMills counts only the faction\'s mills', () => {
    const entities = new Map<string, BaseEntity>()
    entities.set('m1', {
      id: 'm1', type: 'building', buildingType: 'mill', faction: 'player_1',
      position: { x: 0, y: 0, z: 0 }, hp: 500, maxHp: 500,
      productionQueue: [], researchProgress: {},
    } as Building)
    entities.set('m2', {
      id: 'm2', type: 'building', buildingType: 'mill', faction: 'neutral_ai',
      position: { x: 9, y: 0, z: 9 }, hp: 500, maxHp: 500,
      productionQueue: [], researchProgress: {},
    } as Building)
    entities.set('tc', {
      id: 'tc', type: 'building', buildingType: 'towncenter', faction: 'player_1',
      position: { x: 5, y: 0, z: 5 }, hp: 1500, maxHp: 1500,
      productionQueue: [], researchProgress: {},
    } as Building)
    expect(countMills(entities, 'player_1')).toBe(1)
    expect(countMills(entities, 'neutral_ai')).toBe(1)
    expect(countMills(entities, 'player_2')).toBe(0)
  })
})

describe('Mill carry capacity in simulation (#61)', () => {
  /** Peak worker inventory observed across all ticks. */
  function runAndSampleMax(store: GameStore, seconds: number): number {
    let max = 0
    simulate(store, seconds, {
      onTick: (state) => {
        for (const e of state.entitiesById.values()) {
          if (e.type !== 'unit' || (e as Unit).unitType !== 'worker') continue
          const carried = (e as Unit).inventory.wood + (e as Unit).inventory.gold
          if (carried > max) max = carried
        }
      },
    })
    return max
  }

  it('without a mill, workers never exceed the base capacity of 20', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    seedSimWorld(store)
    const max = runAndSampleMax(store, 30)
    expect(max).toBeGreaterThan(0) // sanity: gathering happened
    expect(max).toBeLessThanOrEqual(20)
  })

  it('with a mill, workers carry past 20 up to 25', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    seedSimWorld(store)
    // (25,25) sits in the generator's forced-grass centre — always placeable.
    const millId = store.getState().addBuilding({
      buildingType: 'mill', faction: 'player_1', position: { x: 25, y: 0, z: 25 },
    })
    expect(millId, 'mill placement failed').not.toBeNull()
    const max = runAndSampleMax(store, 30)
    expect(max).toBeGreaterThan(20) // the mill bonus is measurably in effect
    expect(max).toBeLessThanOrEqual(25)
  })
})