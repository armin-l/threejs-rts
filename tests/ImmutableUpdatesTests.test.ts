// ============================================================
// #33: state actions must publish a NEW root reference so zustand
// subscribers (Scene via useStoreState, panels) update immediately —
// without waiting for tickTurn's final set({turnState}).
// Acceptance per issue: reference comparison before/after each
// action + subscribers notified without a tick.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import type { Unit } from '../src/types'
import type { GameStore } from './helpers/simClock'

describe('#33 actions publish fresh state references', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
  })

  const ref = () => store.getState()
  const unitOf = (id: string) => ref().entitiesById.get(id) as Unit

  function spawnWarrior(x = 1, z = 1, faction?: 'player_1' | 'neutral_ai') {
    return store
      .getState()
      .addUnit({ unitType: 'warrior', position: { x, y: 0, z }, faction })
  }

  it('moveUnit publishes a new root reference', () => {
    const id = spawnWarrior()
    const before = ref()
    store.getState().moveUnit(id, { x: 5, y: 0, z: 5 })
    expect(ref()).not.toBe(before)
    expect(unitOf(id).action).toBe('moving')
    expect(unitOf(id).target).toEqual({ x: 5, y: 0, z: 5 })
  })

  it('setTarget publishes a new root reference', () => {
    const id = spawnWarrior()
    const before = ref()
    store.getState().setTarget(id, { x: 4, y: 0, z: 4 })
    expect(ref()).not.toBe(before)
    expect(unitOf(id).action).toBe('moving')
  })

  it('attackUnit publishes a new root reference', () => {
    const id = spawnWarrior()
    const foe = spawnWarrior(3, 3, 'neutral_ai')
    const before = ref()
    expect(store.getState().attackUnit(id, foe)).toBe(true)
    expect(ref()).not.toBe(before)
    expect(unitOf(id).action).toBe('attacking')
  })

  it('takeDamage publishes a new root reference (hit and kill)', () => {
    const id = spawnWarrior()
    const hp0 = unitOf(id).hp
    const beforeHit = ref()
    store.getState().takeDamage(id, 10)
    expect(ref()).not.toBe(beforeHit)
    expect(unitOf(id).hp).toBe(hp0 - 10)
    const beforeKill = ref()
    expect(store.getState().takeDamage(id, hp0 + 1)).toBe(true)
    expect(ref()).not.toBe(beforeKill)
    expect(ref().entitiesById.has(id)).toBe(false)
  })

  it('heal publishes a new root reference', () => {
    const id = spawnWarrior()
    const hp0 = unitOf(id).hp
    store.getState().takeDamage(id, 10)
    const before = ref()
    store.getState().heal(id, 5)
    expect(ref()).not.toBe(before)
    expect(unitOf(id).hp).toBe(hp0 - 5)
  })

  it('removeUnit publishes a new root reference', () => {
    const id = spawnWarrior()
    const before = ref()
    store.getState().removeUnit(id)
    expect(ref()).not.toBe(before)
    expect(ref().entitiesById.has(id)).toBe(false)
  })

  it('clearTargets publishes a new root reference and idles units', () => {
    const id = spawnWarrior()
    store.getState().moveUnit(id, { x: 5, y: 0, z: 5 })
    const before = ref()
    store.getState().clearTargets()
    expect(ref()).not.toBe(before)
    expect(unitOf(id).action).toBe('idle')
    expect(unitOf(id).target).toBeNull()
  })

  it('updatePosition publishes a new root reference', () => {
    const id = spawnWarrior()
    const before = ref()
    store.getState().updatePosition(id, { x: 2, y: 0, z: 2 })
    expect(ref()).not.toBe(before)
    expect(unitOf(id).position).toEqual({ x: 2, y: 0, z: 2 })
  })

  it('addBuilding and addResourceNode publish a new root reference', () => {
    const beforeB = ref()
    const b = store.getState().addBuilding({ buildingType: 'barracks', position: { x: 5, y: 0, z: 5 } })
    expect(b).toBeTruthy()
    expect(ref()).not.toBe(beforeB)
    const beforeN = ref()
    store.getState().addResourceNode({ resourceType: 'wood', position: { x: 12, y: 0, z: 12 } })
    expect(ref()).not.toBe(beforeN)
  })

  it('handleKey(pause) publishes a new root reference', () => {
    const before = ref()
    store.getState().handleKey('p')
    expect(ref()).not.toBe(before)
    expect(ref().phaseConfig.phase).toBe('paused')
    const before2 = ref()
    store.getState().handleKey('p')
    expect(ref()).not.toBe(before2)
    expect(ref().phaseConfig.phase).toBe('playing')
  })

  it('no-op actions keep the same reference (no spurious renders)', () => {
    const before = ref()
    store.getState().takeDamage('does-not-exist', 10)
    expect(ref()).toBe(before)
    store.getState().setTarget('does-not-exist', { x: 1, y: 0, z: 1 })
    expect(ref()).toBe(before)
    store.getState().heal('does-not-exist', 5)
    expect(ref()).toBe(before)
    store.getState().attackUnit('does-not-exist', 'also-missing')
    expect(ref()).toBe(before)
  })

  it('subscribers fire without any tickTurn (acceptance: UI updates directly)', () => {
    const id = spawnWarrior()
    let notifications = 0
    const unsub = store.subscribe(() => {
      notifications++
    })
    // selectUnits already published fresh refs; the command actions only
    // do so after #33 — all must notify WITHOUT a tick.
    store.getState().selectUnits([id])
    expect(notifications).toBe(1)
    store.getState().moveUnit(id, { x: 6, y: 0, z: 6 })
    expect(notifications).toBe(2)
    store.getState().takeDamage(id, 10)
    expect(notifications).toBe(3)
    store.getState().removeUnit(id)
    expect(notifications).toBe(4)
    unsub()
  })
})