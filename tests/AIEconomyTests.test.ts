// ============================================================
// #75: AI-owned resources + gatherer cycle (Option A)
// The AI faction funds its economy through the same faction-neutral
// gathering systems the player uses: workers auto-assign to nodes,
// deposit into aiResources, and every queued unit is paid for via
// payForFaction — no more free production.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { AI_START_RESOURCES, AI_WORKER_TARGET } from '../src/systems/AISystem'
import { seedSimWorld, findEntity, simulate, type GameStore } from './helpers/simClock'
import type { Building, ResourceNode, Unit } from '../src/types'

function aiUnits(store: GameStore, unitType?: Unit['unitType']): Unit[] {
  return [...store.getState().entitiesById.values()].filter(
    (e): e is Unit =>
      e.type === 'unit' &&
      e.faction === 'neutral_ai' &&
      (unitType === undefined || e.unitType === unitType),
  )
}

describe('#75 AI starting purse', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  it('seeds the AI pool with the starting grant', () => {
    const s = store.getState()
    expect(s.aiResources.neutral_ai).toEqual(AI_START_RESOURCES)
    // The grant must not leak into the player pool.
    expect(s.playerResources).toEqual({ wood: 0, gold: 0 })
  })

  it('resetMatch re-grants the purse without carry-over', () => {
    simulate(store, 60) // AI spends and earns during the run
    store.getState().resetMatch()
    expect(store.getState().aiResources.neutral_ai).toEqual(AI_START_RESOURCES)
  })
})

describe('#75 faction-routed economy actions', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  it('creditFaction routes player_1 to playerResources, AI factions to aiResources', () => {
    store.setState({ aiResources: {} }) // isolate the routing from the seeded purse
    const s = () => store.getState()
    s().creditFaction('player_1', 10, 20)
    s().creditFaction('neutral_ai', 5, 15)
    s().creditFaction('neutral_ai', 1, 2)
    expect(s().playerResources).toEqual({ wood: 10, gold: 20 })
    expect(s().aiResources.neutral_ai).toEqual({ wood: 6, gold: 17 })
  })

  it('payForFaction deducts costs and refuses unaffordable / wrong-building units', () => {
    store.setState({ aiResources: { neutral_ai: { wood: 0, gold: 60 } } })
    const s = () => store.getState()
    // A warrior costs exactly 60 gold — affordable, gets deducted.
    expect(s().payForFaction('neutral_ai', 'warrior', 'barracks')).toBe(true)
    expect(s().aiResources.neutral_ai).toEqual({ wood: 0, gold: 0 })
    // Broke now: refused, balances never go negative.
    expect(s().payForFaction('neutral_ai', 'warrior', 'barracks')).toBe(false)
    expect(s().aiResources.neutral_ai).toEqual({ wood: 0, gold: 0 })
    // Wrong building for the unit / unknown unit type refuse too.
    expect(s().payForFaction('neutral_ai', 'worker', 'barracks')).toBe(false)
    expect(s().payForFaction('neutral_ai', 'dragon', 'barracks')).toBe(false)
  })
})

describe('#75 AI gatherer cycle (deposits fund the AI pool)', () => {
  it('a manually placed AI worker gathers and deposits into aiResources', () => {
    const store = createGameStore()
    seedSimWorld(store)
    // Zero the purse and hand the AI one worker directly: every coin in
    // the pool afterwards can only come from gatherer deposits.
    store.setState({ aiResources: { neutral_ai: { wood: 0, gold: 0 } } })
    const s = store.getState()
    const aiTc = findEntity<Building>(
      store,
      (e) =>
        e.type === 'building' &&
        e.faction === 'neutral_ai' &&
        (e as Building).buildingType === 'towncenter',
    )
    const node = [...s.entitiesById.values()].find(
      (e) => e.type === 'resource_node',
    ) as ResourceNode
    const workerId = s.addUnit({
      unitType: 'worker',
      faction: 'neutral_ai',
      position: { x: node.position.x, y: 0, z: node.position.z },
      baseId: aiTc.id,
    })
    s.moveUnit(workerId, node.position, node.id)
    simulate(store, 60)
    const pool = store.getState().aiResources.neutral_ai
    expect(pool.wood + pool.gold, 'deposits credited the AI pool').toBeGreaterThan(0)
    const worker = store.getState().entitiesById.get(workerId) as Unit
    expect(worker.dying).toBeFalsy() // the cycle kept it alive
  })

  it('AI military production is paid from the pool — balances stay >= 0', () => {
    const store = createGameStore()
    seedSimWorld(store)
    // Fund the pool beyond the worker target so the barracks can pay too.
    store.setState({ aiResources: { neutral_ai: { wood: 0, gold: 500 } } })
    let minGold = Infinity
    let minWood = Infinity
    let maxMilitary = 0
    simulate(store, 90, {
      onTick: (st) => {
        const r = st.aiResources.neutral_ai
        minGold = Math.min(minGold, r?.gold ?? 0)
        minWood = Math.min(minWood, r?.wood ?? 0)
        let military = 0
        for (const e of st.entitiesById.values()) {
          if (e.type === 'unit' && e.faction === 'neutral_ai' && e.unitType !== 'worker') military++
        }
        maxMilitary = Math.max(maxMilitary, military)
      },
    })
    expect(minGold, 'AI gold never goes negative').toBeGreaterThanOrEqual(0)
    expect(minWood, 'AI wood never goes negative').toBeGreaterThanOrEqual(0)
    expect(maxMilitary, 'AI trained paid warriors').toBeGreaterThan(0)
  })

  it('AI keeps its worker count at the difficulty target (gatherer dial)', () => {
    const store = createGameStore()
    seedSimWorld(store)
    simulate(store, 150)
    const workers = aiUnits(store, 'worker')
    // normal → target 4: reached, never wildly overshooting.
    expect(workers.length).toBeGreaterThanOrEqual(AI_WORKER_TARGET.normal - 1)
    expect(workers.length).toBeLessThanOrEqual(AI_WORKER_TARGET.normal + 1)
  })
})