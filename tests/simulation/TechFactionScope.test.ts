// ============================================================
// #62: Tech bonuses must be faction-scoped — the player's tech
// tree belongs to player_1 only. The AI never researches, so it
// must never receive free HP / gather-rate bonuses. Completed
// tiers apply retroactively to existing player_1 entities.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { simulate, seedSimWorld, findEntity, type GameStore } from '../helpers/simClock'
import type { BaseEntity, Building, ResourceNode, Unit } from '../../src/types'

function completeResearch(store: GameStore, path: 'economy' | 'military' | 'defense', seconds: number): void {
  store.getState().gatherGold(500)
  expect(store.getState().startResearch(path)).toBe(true)
  simulate(store, seconds)
  expect(store.getState().tech.getState().completed[path]).toBe(1)
}

describe('#62: tech bonuses are player_1-only', () => {
  it('AI units get no unit-HP bonus from player military research', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    completeResearch(store, 'military', 15)

    const aiWarrior = store.getState().addUnit({ unitType: 'warrior', faction: 'neutral_ai' })
    const playerWarrior = store.getState().addUnit({ unitType: 'warrior' })
    const ai = store.getState().entitiesById.get(aiWarrior) as Unit
    const pl = store.getState().entitiesById.get(playerWarrior) as Unit
    expect(ai.maxHp).toBe(100) // no bonus — AI never researched
    expect(pl.maxHp).toBe(101) // player bonus applies at spawn
  })

  it('AI buildings get no building-HP bonus from player defense research', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    completeResearch(store, 'defense', 18)

    const aiBarracks = store.getState().addBuilding({ buildingType: 'barracks', position: { x: 40, y: 0, z: 40 }, faction: 'neutral_ai' })
    const plBarracks = store.getState().addBuilding({ buildingType: 'barracks', position: { x: 36, y: 0, z: 36 } })
    expect(aiBarracks).not.toBeNull()
    expect(plBarracks).not.toBeNull()
    const ai = store.getState().entitiesById.get(aiBarracks!) as Building
    const pl = store.getState().entitiesById.get(plBarracks!) as Building
    expect(ai.maxHp).toBe(800)
    expect(pl.maxHp).toBe(801)
  })

  it('completed military tier grows EXISTING player units retroactively — AI units stay', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)

    const playerWorker = findEntity<BaseEntity>(store, (e) => e.type === 'unit' && e.faction === 'player_1') as Unit
    const aiUnit = store.getState().addUnit({ unitType: 'worker', faction: 'neutral_ai' })
    const aiWorker = store.getState().entitiesById.get(aiUnit) as Unit
    expect(playerWorker.maxHp).toBe(100)
    expect(aiWorker.maxHp).toBe(100)

    completeResearch(store, 'military', 15)

    expect(playerWorker.maxHp).toBe(101) // retroactive +1
    expect(playerWorker.hp).toBe(101)    // current HP grows with it
    expect(aiWorker.maxHp).toBe(100)     // AI untouched
  })

  it('completed defense tier grows EXISTING player buildings retroactively — AI buildings stay', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)

    const plTc = findEntity<BaseEntity>(store, (e) => e.type === 'building' && e.faction === 'player_1' && (e as Building).buildingType === 'towncenter') as Building
    const aiTc = findEntity<BaseEntity>(store, (e) => e.type === 'building' && e.faction === 'neutral_ai') as Building
    expect(plTc.maxHp).toBe(1500)
    expect(aiTc.maxHp).toBe(1500)

    completeResearch(store, 'defense', 18)

    expect(plTc.maxHp).toBe(1501)
    expect(aiTc.maxHp).toBe(1500)
  })

  it('AI gatherers do not profit from the player economy gather-rate bonus', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    completeResearch(store, 'economy', 12)

    // Park an AI worker and a player worker gathering at the gold node.
    const goldNode = findEntity<BaseEntity>(store, (e) => e.type === 'resource_node' && (e as ResourceNode).resourceType === 'gold') as ResourceNode
    const aiId = store.getState().addUnit({ unitType: 'worker', faction: 'neutral_ai', position: { ...goldNode.position } })
    const aiWorker = store.getState().entitiesById.get(aiId) as Unit
    aiWorker.action = 'gathering'
    aiWorker.targetNodeId = goldNode.id

    const playerId = store.getState().addUnit({ unitType: 'worker', position: { ...goldNode.position } })
    const playerWorker = store.getState().entitiesById.get(playerId) as Unit
    playerWorker.action = 'gathering'
    playerWorker.targetNodeId = goldNode.id

    // 2 s of gathering: player 2+1 = 3/s → ~6; AI stays at the base 2/s → ~4.
    simulate(store, 2)
    expect(playerWorker.inventory.gold).toBeGreaterThan(aiWorker.inventory.gold)
    expect(aiWorker.inventory.gold).toBeLessThanOrEqual(4.5)
    expect(playerWorker.inventory.gold).toBeGreaterThanOrEqual(5.5)
  })
})