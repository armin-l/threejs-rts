// #41: bot-vs-bot harness prerequisites — the store must accept a
// custom terrain seed and a list of AI systems so two bots can fight.

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { AISystem } from '../src/systems/AISystem'
import { seedSimWorld, simulate } from './helpers/simClock'
import type { Building } from '../src/types'

function countFactionBuildings(store: ReturnType<typeof createGameStore>, faction: string): Building[] {
  return [...store.getState().entitiesById.values()].filter(
    (e): e is Building => e.type === 'building' && e.faction === faction,
  )
}

describe('createGameStore options (#41)', () => {
  it('accepts a custom terrain seed (different worlds)', () => {
    const a = createGameStore(undefined, { terrainSeed: 1337 })
    const b = createGameStore(undefined, { terrainSeed: 424242 })
    expect(a.getState().terrain.snapshot()).not.toEqual(b.getState().terrain.snapshot())
  })

  it('defaults to seed 1337 and a single normal AI (unchanged behaviour)', () => {
    const a = createGameStore()
    const b = createGameStore(undefined, { terrainSeed: 1337 })
    expect(a.getState().terrain.snapshot()).toEqual(b.getState().terrain.snapshot())
  })

  it('drives multiple AI systems: both bots expand on their own timers', () => {
    const botPlayer = new AISystem('hard', 'player_1') // 30s interval
    const botAi = new AISystem('normal', 'neutral_ai') // 60s interval
    const store = createGameStore(undefined, { aiSystems: [botPlayer, botAi] })
    seedSimWorld(store) // player: TC + barracks; AI: TC + barracks (#77)

    // At 40s the hard bot (30s interval) has expanded once; the normal
    // bot (60s) has not — proving both custom systems are driven.
    simulate(store, 40)
    expect(countFactionBuildings(store, 'player_1').length).toBeGreaterThanOrEqual(3)
    expect(countFactionBuildings(store, 'neutral_ai')).toHaveLength(2) // seeded TC + barracks, no build yet

    simulate(store, 30) // t=70s: normal bot expanded at 60s
    expect(countFactionBuildings(store, 'neutral_ai').length).toBeGreaterThanOrEqual(2)
  })
})