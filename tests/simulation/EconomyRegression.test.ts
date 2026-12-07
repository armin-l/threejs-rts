// ============================================================
// Simulation regression tests (issues #40 harness, one describe
// per fixed bug). Each test was written first and observed to
// fail against the unfixed store before the fix landed.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { simulate, seedSimWorld, type GameStore } from '../helpers/simClock'
import type { Unit } from '../../src/types'

describe('Economy regression (#1: gatherers froze after first deposit)', () => {
  it('gatherers keep depositing over minutes instead of freezing', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)

    simulate(store, 30)
    const early = { ...store.getState().playerResources }

    simulate(store, 90)
    const late = store.getState().playerResources

    // Both economies must keep growing well past the first deposit (~15s).
    expect(late.gold).toBeGreaterThan(early.gold)
    expect(late.wood).toBeGreaterThan(early.wood)
    expect(late.gold + late.wood).toBeGreaterThan(100)
  })

  it('no gatherer ends up stuck in a phantom attack order', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    simulate(store, 120)

    const attackers = [...store.getState().entitiesById.values()].filter(
      (e) => e.type === 'unit' && (e as Unit).action === 'attacking',
    )
    expect(attackers).toHaveLength(0)
  })
})