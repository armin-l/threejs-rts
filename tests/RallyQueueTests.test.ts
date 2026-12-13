// ============================================================
// Rally point + queue-cancel tests (#10)
// Written FIRST per TDD — observed failing before implementation.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { refundForUnit, QUEUE_CANCEL_REFUND_RATE } from '../src/systems/ProductionLogic'
import { seedSimWorld, findEntity, simulate, type GameStore } from './helpers/simClock'
import type { Building, Unit } from '../src/types'

function playerTC(store: GameStore): Building {
  return findEntity<Building>(
    store,
    (e) =>
      e.type === 'building' &&
      e.faction === 'player_1' &&
      (e as Building).buildingType === 'towncenter',
  )
}

describe('refundForUnit (pure, #10)', () => {
  it('refunds half of the unit cost, floored', () => {
    expect(QUEUE_CANCEL_REFUND_RATE).toBe(0.5)
    expect(refundForUnit('worker')).toEqual({ wood: 0, gold: 25 }) // 50g -> 25g
    expect(refundForUnit('archer')).toEqual({ wood: 12, gold: 15 }) // 25w/30g -> 12w/15g
    expect(refundForUnit('sapper')).toEqual({ wood: 25, gold: 35 }) // 50w/70g -> 25w/35g (#63: sapper has a cost now)
  })
})

describe('Rally point (#10)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  it('setRallyPoint stores a point per building', () => {
    const tc = playerTC(store)
    expect(store.getState().rallyPoints[tc.id]).toBeUndefined()
    store.getState().setRallyPoint(tc.id, { x: 40, y: 0, z: 40 })
    expect(store.getState().rallyPoints[tc.id]).toEqual({ x: 40, y: 0, z: 40 })
  })

  it('units spawned from a queue head to the rally point', () => {
    const tc = playerTC(store)
    store.getState().gatherGold(500)
    store.getState().setRallyPoint(tc.id, { x: 40, y: 0, z: 40 })
    const before = store.getState().entitiesById.size
    expect(store.getState().queueProduction(tc.id, 'worker', 0.5)).toBe(true)
    simulate(store, 1.0) // buildTime 0.5s -> spawns within 1s
    expect(store.getState().entitiesById.size).toBe(before + 1)

    const spawned = [...store.getState().entitiesById.values()].filter(
      (e): e is Unit =>
        e.type === 'unit' && e.faction === 'player_1' && (e as Unit).baseId === tc.id,
    )
    expect(spawned).toHaveLength(1)
    const u = spawned[0]
    expect(u.action).toBe('moving')
    expect(u.target).toEqual({ x: 40, y: 0, z: 40 })
    // A rally move is an explicit command: it must not be undone by the
    // auto-gather pass once the unit arrives (#5 interplay).
    expect(u.noAutoGather).toBe(true)
  })

  it('rally mode and build mode are mutually exclusive; deselect cancels rally mode', () => {
    store.getState().setRallyMode('b1')
    expect(store.getState().rallyMode).toBe('b1')
    store.getState().deselectAll()
    expect(store.getState().rallyMode).toBeNull()

    store.getState().setRallyMode('b1')
    store.getState().setBuildMode('mill')
    expect(store.getState().rallyMode).toBeNull()
    store.getState().setBuildMode(null)

    store.getState().setRallyMode('b2')
    expect(store.getState().rallyMode).toBe('b2')
    store.getState().setRallyMode(null)
    expect(store.getState().rallyMode).toBeNull()
  })

  it('right-click ground with a building selected (no units) sets the rally point', () => {
    const tc = playerTC(store)
    store.getState().selectBuilding(tc.id)
    store.getState().rightClickCommand({ kind: 'ground', position: { x: 30, y: 0, z: 30 } })
    expect(store.getState().rallyPoints[tc.id]).toEqual({ x: 30, y: 0, z: 30 })
  })

  it('right-click ground with units selected still moves the units (no rally)', () => {
    const tc = playerTC(store)
    const u = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    store.getState().selectBuilding(tc.id)
    store.getState().selectUnits([u])
    store.getState().rightClickCommand({ kind: 'ground', position: { x: 30, y: 0, z: 30 } })
    expect(store.getState().rallyPoints[tc.id]).toBeUndefined()
    const moved = store.getState().entitiesById.get(u) as Unit
    expect(moved.action).toBe('moving')
  })
})

describe('Queue cancel (#10)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  it('cancelQueueItem removes the item and refunds 50% of the cost', () => {
    const tc = playerTC(store)
    store.getState().gatherGold(100)
    const goldBefore = store.getState().playerResources.gold
    expect(store.getState().queueProduction(tc.id, 'worker')).toBe(true)
    expect(store.getState().playerResources.gold).toBe(goldBefore - 50)

    expect(store.getState().cancelQueueItem(tc.id, 0)).toBe(true)
    const b = store.getState().entitiesById.get(tc.id) as Building
    expect(b.productionQueue).toHaveLength(0)
    expect(store.getState().playerResources.gold).toBe(goldBefore - 25)
  })

  it('cancelQueueItem refunds wood too (archer: 25w/30g)', () => {
    const caserne = store.getState().addBuilding({
      buildingType: 'bow_caserne',
      position: { x: 36, y: 0, z: 24 },
      faction: 'player_1',
      instant: true, // #64: this test is about queue refunds, not construction
    })
    expect(caserne).toBeTruthy()
    store.getState().gatherGold(500)
    store.getState().gatherWood(500)
    const before = { ...store.getState().playerResources }
    expect(store.getState().queueProduction(caserne!, 'archer')).toBe(true)
    expect(store.getState().cancelQueueItem(caserne!, 0)).toBe(true)
    const after = store.getState().playerResources
    expect(after.gold).toBe(before.gold - 30 + 15)
    expect(after.wood).toBe(before.wood - 25 + 12)
  })

  it('cancelQueueItem refuses completed items (no refund, item stays)', () => {
    const tc = playerTC(store)
    store.getState().gatherGold(100)
    store.getState().queueProduction(tc.id, 'worker')
    const b = store.getState().entitiesById.get(tc.id) as Building
    b.productionQueue[0].completedAt = Date.now() // simulate "already built"
    const gold = store.getState().playerResources.gold
    expect(store.getState().cancelQueueItem(tc.id, 0)).toBe(false)
    expect(b.productionQueue).toHaveLength(1)
    expect(store.getState().playerResources.gold).toBe(gold)
  })

  it('cancelQueueItem on an AI building refunds the AI pool, not the player (#75)', () => {
    const aiTC = findEntity<Building>(
      store,
      (e) => e.type === 'building' && e.faction === 'neutral_ai',
    )
    const b = store.getState().entitiesById.get(aiTC.id) as Building
    // #75: the AI pays when queueing — pushing an item directly mirrors
    // what AISystem.enqueueProduction does after its wallet deducted.
    b.productionQueue.push({ unitTypeId: 'warrior', buildTimeSeconds: 5, elapsedSeconds: 0 })
    const gold = store.getState().playerResources.gold
    const aiGold = store.getState().aiResources.neutral_ai?.gold ?? 0
    expect(store.getState().cancelQueueItem(aiTC.id, 0)).toBe(true)
    expect(b.productionQueue).toHaveLength(0)
    // Symmetric refund (#75): the AI pool gets 50 % back (warrior 60g →
    // 30g), the player's resources are never touched by AI cancels.
    expect(store.getState().playerResources.gold).toBe(gold)
    expect(store.getState().aiResources.neutral_ai?.gold).toBe(aiGold + 30)
  })

  it('cancelQueueItem with an invalid index or building returns false', () => {
    const tc = playerTC(store)
    expect(store.getState().cancelQueueItem(tc.id, 0)).toBe(false)
    expect(store.getState().cancelQueueItem('nope', 0)).toBe(false)
  })
})