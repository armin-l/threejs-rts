// ============================================================
// Tech regression tests (issue #2). Decision from the user:
// exactly ONE active research path, manually startable, costs
// reserved at start, progress bar in the UI. Written first,
// observed failing against the silent auto-research store.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { simulate, seedSimWorld, type GameStore } from '../helpers/simClock'

describe('Tech regression (#2: silent auto-research drained the economy)', () => {
  it('researches nothing unless the player starts it', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    store.getState().gatherGold(200)

    simulate(store, 60)

    const tech = store.getState().tech.getState()
    expect(tech.completed.economy).toBe(0)
    expect(tech.completed.military).toBe(0)
    expect(tech.completed.defense).toBe(0)
    // Gold must never drop below the starting amount (the old bug drained
    // it silently); the seeded gatherers may only ADD to it.
    expect(store.getState().playerResources.gold).toBeGreaterThanOrEqual(200)
  })

  it('reserves the cost at start and allows only one active path', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    store.getState().gatherGold(200)

    // Store action (new API — does not exist yet, this is the RED phase)
    const started = (store.getState() as unknown as {
      startResearch: (p: 'economy') => boolean
    }).startResearch('economy')
    expect(started).toBe(true)
    // Cost reserved immediately: 200 - 20 (economy tier 1)
    expect(store.getState().playerResources.gold).toBe(180)

    // A second path must be blocked while economy is active
    const second = (store.getState() as unknown as {
      startResearch: (p: 'military') => boolean
    }).startResearch('military')
    expect(second).toBe(false)

    simulate(store, 15)
    const tech = store.getState().tech.getState()
    expect(tech.completed.economy).toBe(1) // 10s tier finished within 15s
    expect(tech.completed.military).toBe(0) // never started
    // No further drain after the reservation (gatherers may only add gold)
    expect(store.getState().playerResources.gold).toBeGreaterThanOrEqual(180)
  })

  it('refuses to start when gold is insufficient', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    // Seeded world starts with 0 gold
    const ok = (store.getState() as unknown as {
      startResearch: (p: 'economy') => boolean
    }).startResearch('economy')
    expect(ok).toBe(false)
    expect(store.getState().tech.getState().activePath).toBeNull()
  })
})