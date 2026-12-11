// #14: AI build cycle — the AI must expand beyond its starting town
// center, and never on impassable terrain.

import { describe, it, expect, beforeEach } from 'vitest'
import { AISystem } from '../src/systems/AISystem'
import { createGameStore } from '../src/store/gameStore'
import { seedSimWorld, simulate } from './helpers/simClock'
import type { BaseEntity, Building, BuildingTypeValue } from '../src/types'

function aiBuilding(type: BuildingTypeValue, id: string): Building {
  return {
    id, type: 'building', buildingType: type, faction: 'neutral_ai',
    position: { x: 40, y: 0, z: 40 }, hp: 100, maxHp: 100,
    productionQueue: [], researchProgress: {},
  } as Building
}

describe('AISystem build planning (#14)', () => {
  it('plans nothing before the build interval elapsed', () => {
    const ai = new AISystem('normal')
    const entities: Map<string, BaseEntity> = new Map([['tc', aiBuilding('towncenter', 'tc')]])
    expect(ai.planNextBuilding(entities, 30)).toBeNull()
  })

  it('plans barracks first, then watchtower, after each interval', () => {
    const ai = new AISystem('normal')
    const entities: Map<string, BaseEntity> = new Map([['tc', aiBuilding('towncenter', 'tc')]])
    expect(ai.planNextBuilding(entities, 61)).toBe('barracks')
    ai.confirmBuild()
    entities.set('b1', aiBuilding('barracks', 'b1'))
    expect(ai.planNextBuilding(entities, 61)).toBe('watchtower')
    ai.confirmBuild()
    entities.set('w1', aiBuilding('watchtower', 'w1'))
    expect(ai.planNextBuilding(entities, 61)).toBe('barracks')
  })

  it('respects the building cap', () => {
    const ai = new AISystem('normal')
    const entities: Map<string, BaseEntity> = new Map()
    for (let i = 0; i < 6; i++) entities.set(`b${i}`, aiBuilding('barracks', `b${i}`))
    expect(ai.planNextBuilding(entities, 10_000)).toBeNull()
  })
})

describe('AI build cycle end to end (#14)', () => {
  let store: ReturnType<typeof createGameStore>
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  const aiBuildings = () =>
    [...store.getState().entitiesById.values()].filter(
      (e): e is Building => e.type === 'building' && e.faction === 'neutral_ai',
    )

  it('owns at least one extra building after enough simulated time', () => {
    // #77: the harness now seeds the REAL world — AI starts with town
    // center + barracks, so the baseline is 2, not 1.
    expect(aiBuildings()).toHaveLength(2) // seeded town center + barracks
    simulate(store, 65) // > 60s normal-difficulty build interval
    expect(aiBuildings().length).toBeGreaterThanOrEqual(3)
  })

  it('never builds on impassable terrain', () => {
    // #77: compare against the pre-sim buildings — the seeded barracks
    // is not something the AI "built" during the simulation.
    const before = new Set(aiBuildings().map((b) => b.id))
    simulate(store, 65)
    const built = aiBuildings().filter((b) => !before.has(b.id))
    expect(built.length).toBeGreaterThanOrEqual(1)
    const grid = store.getState().terrain.snapshot()
    for (const b of built) {
      const cell = grid[Math.round(b.position.z)]?.[Math.round(b.position.x)]
      expect(cell?.passable).toBe(true)
    }
  })
})