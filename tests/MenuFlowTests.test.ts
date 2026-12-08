// ============================================================
// Issue #19 — Hauptmenü + Schwierigkeitswahl (Phase menu)
// RED tests for the menu flow: phase 'menu' freezes the sim,
// startMatch() seeds the world and passes the difficulty through
// to the AISystem roster, optional seed regenerates the terrain,
// resetMatch() keeps the chosen difficulty.
// ============================================================

import { describe, expect, it } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { AISystem } from '../src/systems/AISystem'
import type { Building } from '../src/types'

const townCenters = (store: ReturnType<typeof createGameStore>) =>
  ([...store.getState().entitiesById.values()].filter((e) => e.type === 'building') as Building[])
    .filter((b) => b.buildingType === 'towncenter')

describe('#19 main menu flow', () => {
  it('store starts in the menu phase when startInMenu is set', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    expect(store.getState().phaseConfig.phase).toBe('menu')
    // Nothing is seeded while the menu is up.
    expect(store.getState().entitiesById.size).toBe(0)
  })

  it('default store still starts playing (unit tests + sim compatibility)', () => {
    const store = createGameStore()
    expect(store.getState().phaseConfig.phase).toBe('playing')
  })

  it('the simulation is frozen while the menu is open', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().tickTurn()
    store.getState().tickTurn()
    expect(store.getState().matchElapsedSeconds).toBe(0)
    expect(store.getState().turnState.turnCount).toBe(0)
  })

  it('startMatch seeds the world and passes difficulty to the AI', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ difficulty: 'hard' })
    const s = store.getState()
    expect(s.phaseConfig.phase).toBe('playing')
    expect(s.aiSystems).toHaveLength(1)
    expect(s.aiSystems[0].difficulty).toBe('hard')
    expect(s.aiDifficulty).toBe('hard')
    // Fresh world: player + AI town centers exist.
    expect(townCenters(store).length).toBeGreaterThanOrEqual(2)
  })

  it('startMatch regenerates the terrain when a seed is given', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 4242 })
    const s = store.getState()
    expect(s.terrain.seed).toBe(4242)
    expect(s.phaseConfig.phase).toBe('playing')
    expect(townCenters(store).length).toBeGreaterThanOrEqual(2)
  })

  it('resetMatch keeps the chosen difficulty and re-seeds', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ difficulty: 'easy' })
    store.getState().resetMatch()
    const s = store.getState()
    expect(s.aiSystems[0].difficulty).toBe('easy')
    expect(s.aiDifficulty).toBe('easy')
    expect(s.phaseConfig.phase).toBe('playing')
    expect(townCenters(store).length).toBeGreaterThanOrEqual(2)
  })

  it('custom AI rosters (sim harness) are never replaced by startMatch', () => {
    const custom = createGameStore(undefined, {
      startInMenu: true,
      aiSystems: [new AISystem('hard'), new AISystem('easy')],
    })
    custom.getState().startMatch({ difficulty: 'normal' })
    expect(custom.getState().aiSystems.map((a) => a.difficulty)).toEqual(['hard', 'easy'])
    expect(custom.getState().phaseConfig.phase).toBe('playing')
    expect(townCenters(custom).length).toBeGreaterThanOrEqual(2)
  })
})