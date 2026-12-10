// ============================================================
// Production regressions (#3, #5) — fake-clock harness per #40.
// NOTE: retroactive — the fixes landed in d724d63b before the
// harness existed, so these tests are green on arrival; the
// red-before-fix observation happened at unit level
// (ProductionTests) and via the E2E suite.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { seedSimWorld, findEntity, type GameStore } from '../helpers/simClock'
import type { Building } from '../../src/types'
import { UNIT_COSTS } from '../../src/systems/ProductionLogic'

function findBuilding(store: GameStore, buildingType: string): Building {
  return findEntity<Building>(store, (e) => e.type === 'building' && (e as Building).buildingType === buildingType)
}

describe('Production regression (#3: units were free / cost not deducted)', () => {
  it('queueing a unit deducts its gold cost immediately', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    store.getState().gatherGold(200)
    const barracks = findBuilding(store, 'barracks')

    const cost = UNIT_COSTS.warrior.gold
    expect(store.getState().queueProduction(barracks.id, 'warrior')).toBe(true)
    expect(store.getState().playerResources.gold).toBe(200 - cost)
    expect(store.getState().queueProduction(barracks.id, 'warrior')).toBe(true)
    expect(store.getState().playerResources.gold).toBe(200 - 2 * cost)
  })

  it('refuses to queue when gold is insufficient (no negative balance)', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    store.getState().gatherGold(50) // less than one warrior (60)
    const barracks = findBuilding(store, 'barracks')

    expect(store.getState().queueProduction(barracks.id, 'warrior')).toBe(false)
    expect(store.getState().playerResources.gold).toBe(50)
  })
})

describe('Production regression (#5: the TC could not train gatherers)', () => {
  it('the town center produces workers (#82: gatherers are one type)', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    store.getState().gatherGold(200)
    const tc = findBuilding(store, 'towncenter')

    expect(store.getState().queueProduction(tc.id, 'worker')).toBe(true)
    expect(store.getState().queueProduction(tc.id, 'worker')).toBe(true)
    // 2 × 50g deducted
    expect(store.getState().playerResources.gold).toBe(200 - 2 * UNIT_COSTS.worker.gold)
  })

  it('a barracks cannot train gatherers', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    store.getState().gatherGold(200)
    const barracks = findBuilding(store, 'barracks')

    expect(store.getState().queueProduction(barracks.id, 'worker')).toBe(false)
    expect(store.getState().playerResources.gold).toBe(200) // untouched
  })
})