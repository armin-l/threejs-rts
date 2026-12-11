import { describe, it, expect, vi } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { seedSimWorld, simulate, findEntity } from './helpers/simClock'
import type { Building } from '../src/types'

// ============================================================
// Three.js RTS Game — #29 sound wiring tests
// The new sound events fire at exactly the right store places:
// rally (setRallyPoint), place_invalid (rejected placement),
// tech_researched (research completion), gameover (match end),
// production (unit finished training, #72).
// ============================================================

function firstPlayerBuildingId(store: ReturnType<typeof createGameStore>): string {
  const e = [...store.getState().entitiesById.values()].find(
    (x) => x.type === 'building' && x.faction === 'player_1',
  )
  if (!e) throw new Error('kein player_1-Gebäude im Seed-World')
  return e.id
}

describe('#29 sound wiring — events fire at the right store places', () => {
  it('setRallyPoint fires "rally"', () => {
    const store = createGameStore()
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    const buildingId = firstPlayerBuildingId(store)
    store.getState().setRallyPoint(buildingId, { x: 20, y: 0, z: 20 })
    expect(spy).toHaveBeenCalledWith('rally')
  })

  it('a rejected placement fires "place_invalid"', () => {
    const store = createGameStore()
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    store.getState().setBuildMode('barracks')
    // -5/-5 is out of bounds -> placementSystem.place fails -> reject()
    const id = store.getState().placeBuilding('barracks', { x: -5, y: 0, z: -5 })
    expect(id).toBeNull()
    expect(spy).toHaveBeenCalledWith('place_invalid')
  })

  it('a successful placement does NOT fire "place_invalid"', () => {
    const store = createGameStore()
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    store.getState().gatherWood(500)
    store.getState().gatherGold(500)
    store.getState().setBuildMode('barracks')
    const id = store.getState().placeBuilding('barracks', { x: 20, y: 0, z: 12 })
    expect(id).not.toBeNull()
    expect(spy).not.toHaveBeenCalledWith('place_invalid')
  })

  it('completed research fires "tech_researched"', () => {
    const store = createGameStore()
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    store.getState().gatherGold(500)
    expect(store.getState().startResearch('economy')).toBe(true)
    simulate(store, 20) // economy tier 1 needs 10 research seconds
    expect(spy).toHaveBeenCalledWith('tech_researched')
  })

  it('research that never completes fires nothing', () => {
    const store = createGameStore()
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    // no gold -> startResearch rejects -> no research runs
    expect(store.getState().startResearch('economy')).toBe(false)
    simulate(store, 5)
    expect(spy).not.toHaveBeenCalledWith('tech_researched')
  })

  it('match end fires "gameover"', () => {
    const store = createGameStore(undefined, { timeLimitSeconds: 30 })
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    simulate(store, 35) // time limit expires -> winner decided
    expect(store.getState().phaseConfig.phase).toBe('gameover')
    expect(spy).toHaveBeenCalledWith('gameover')
  })

  // #72: the "production" profile was defined but never wired —
  // productionPhase must play it when a queued unit finishes.
  it('a finished unit fires "production"', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    const tc = findEntity<Building>(
      store,
      (e) => e.type === 'building' && e.buildingType === 'towncenter' && e.faction === 'player_1',
    )
    store.getState().gatherGold(500) // worker costs 50 gold
    expect(store.getState().queueProduction(tc.id, 'worker')).toBe(true)
    simulate(store, 12) // default worker build time is 10s
    expect(spy).toHaveBeenCalledWith('production')
  })

  it('a queue that never completes fires nothing', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    seedSimWorld(store)
    const spy = vi.spyOn(store.getState().sound, 'play')
    store.setState({ playerResources: { wood: 0, gold: 0 } })
    const tc = findEntity<Building>(
      store,
      (e) => e.type === 'building' && e.buildingType === 'towncenter' && e.faction === 'player_1',
    )
    // unaffordable -> queueProduction refuses -> nothing ever completes
    expect(store.getState().queueProduction(tc.id, 'worker')).toBe(false)
    simulate(store, 5)
    expect(spy).not.toHaveBeenCalledWith('production')
  })
})