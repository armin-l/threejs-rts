// ============================================================
// Construction regression tests (#64): buildings are placed as
// construction sites (Baustelle) and rise after BUILD_SECONDS of
// sim time. While a site: 25 % HP (attackable), no production,
// no mill bonus, no base function. Written TDD-first — observed
// failing before implementation.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  BUILD_COST,
  BUILD_SECONDS,
  CONSTRUCTION_CANCEL_REFUND_RATE,
  SITE_HP_FRACTION,
  constructionProgress,
} from '../src/systems/BuildMenuLogic'
import { countMills } from '../src/systems/ProductionLogic'
import { createGameStore } from '../src/store/gameStore'
import { seedSimWorld, findEntity, simulate, type GameStore } from './helpers/simClock'
import type { Building, BuildingTypeValue, FactionValue, Unit } from '../src/types'

/** Store with the sim world and NO AI — construction in isolation. */
function mkStore(): GameStore {
  const store = createGameStore(undefined, { aiSystems: [] })
  seedSimWorld(store)
  return store
}

/** Place a building on the first free cell (seeded bases occupy fixed spots). */
function place(
  store: GameStore,
  buildingType: BuildingTypeValue,
  faction: FactionValue,
  instant = false,
): string {
  const s = store.getState()
  for (let r = 2; r < 48; r++) {
    for (let c = 2; c < 48; c++) {
      const id = s.addBuilding({
        buildingType,
        position: { x: c + 0.5, y: 0, z: r + 0.5 },
        faction,
        instant,
      })
      if (id) return id
    }
  }
  throw new Error(`no free cell for ${buildingType}`)
}

const bld = (store: GameStore, id: string): Building =>
  store.getState().entitiesById.get(id) as Building

describe('Construction (#64): placement creates a site', () => {
  it('a new building is a site with 25 % HP and full build time', () => {
    const store = mkStore()
    const id = place(store, 'watchtower', 'player_1')
    const b = bld(store, id)
    expect(b.state).toBe('site')
    expect(b.maxHp).toBe(600)
    expect(b.hp).toBe(Math.round(600 * SITE_HP_FRACTION))
    expect(b.buildRemaining).toBe(BUILD_SECONDS.watchtower)
  })

  it('instant: true produces a finished building (seeder path)', () => {
    const store = mkStore()
    const id = place(store, 'mill', 'player_1', true)
    const b = bld(store, id)
    expect(b.state).toBe('done')
    expect(b.hp).toBe(b.maxHp)
    expect(b.buildRemaining).toBe(0)
  })

  it('seeded starting bases are finished — no build window on load', () => {
    const store = mkStore()
    for (const e of store.getState().entitiesById.values()) {
      if (e.type === 'building') expect((e as Building).state).toBe('done')
    }
  })
})

describe('Construction (#64): progress', () => {
  it('constructionPhase drains buildRemaining; completion restores full HP', () => {
    const store = mkStore()
    const id = place(store, 'barracks', 'player_1')
    simulate(store, BUILD_SECONDS.barracks - 1)
    expect(bld(store, id).state).toBe('site')
    expect(bld(store, id).buildRemaining).toBeGreaterThan(0)

    simulate(store, 2) // past the 15 s mark
    const b = bld(store, id)
    expect(b.state).toBe('done')
    expect(b.hp).toBe(b.maxHp)
    expect(b.buildRemaining).toBe(0)
  })

  it('constructionProgress runs 0 → 1 and stays 1 when finished', () => {
    const store = mkStore()
    const id = place(store, 'mill', 'player_1')
    expect(constructionProgress(bld(store, id))).toBe(0)
    simulate(store, BUILD_SECONDS.mill / 2)
    const mid = constructionProgress(bld(store, id))
    expect(mid).toBeGreaterThan(0.3)
expect(mid).toBeLessThan(0.7)
    simulate(store, BUILD_SECONDS.mill)
    expect(constructionProgress(bld(store, id))).toBe(1)
  })
})

describe('Construction (#64): sites cannot function', () => {
  it('queueProduction refuses a site; accepts once finished', () => {
    const store = mkStore()
    const id = place(store, 'barracks', 'player_1')
    store.getState().gatherGold(200)
    store.getState().gatherWood(200)
    expect(store.getState().queueProduction(id, 'warrior')).toBe(false)
    simulate(store, BUILD_SECONDS.barracks + 1)
    expect(store.getState().queueProduction(id, 'warrior')).toBe(true)
  })

  it('productionPhase freezes a site queue, resumes after completion', () => {
    const store = mkStore()
    const id = place(store, 'barracks', 'player_1')
    // Direct push — the AI's enqueueProduction bypasses queueProduction,
    // so the phase itself must gate on the site state.
    bld(store, id).productionQueue.push({ unitTypeId: 'warrior', buildTimeSeconds: 1, elapsedSeconds: 0 })
    simulate(store, 2) // still a site (< 15 s)
    expect(bld(store, id).productionQueue).toHaveLength(1)
    expect(
      [...store.getState().entitiesById.values()].some(
        (e) => e.type === 'unit' && (e as Unit).unitType === 'warrior' && (e as Unit).faction === 'player_1',
      ),
    ).toBe(false)

    simulate(store, BUILD_SECONDS.barracks + 2) // site finishes, queue runs
    expect(bld(store, id).state).toBe('done')
    expect(
      [...store.getState().entitiesById.values()].some(
        (e) => e.type === 'unit' && (e as Unit).unitType === 'warrior' && (e as Unit).faction === 'player_1',
      ),
    ).toBe(true)
  })

  it('countMills ignores site mills (#61 integration)', () => {
    const store = mkStore()
    const id = place(store, 'mill', 'player_1')
    expect(countMills(store.getState().entitiesById, 'player_1')).toBe(0)
    simulate(store, BUILD_SECONDS.mill + 1)
    expect(countMills(store.getState().entitiesById, 'player_1')).toBe(1)
    expect(bld(store, id).state).toBe('done')
  })

  it('a site is attackable and dies like any building', () => {
    const store = mkStore()
    const id = place(store, 'watchtower', 'player_1')
    // Site HP = 150 — first hit wounds, second kills.
    expect(store.getState().takeDamage(id, 100)).toBe(false)
    expect(store.getState().entitiesById.has(id)).toBe(true)
    expect(store.getState().takeDamage(id, 100)).toBe(true)
    expect(store.getState().entitiesById.has(id)).toBe(false)
  })
})

describe('Construction (#64): cancel', () => {
  it('cancelConstruction removes the site and refunds 50 %', () => {
    const store = mkStore()
    const id = place(store, 'fortress', 'player_1')
    const before = { ...store.getState().playerResources }
    expect(store.getState().cancelConstruction(id)).toBe(true)
    expect(store.getState().entitiesById.has(id)).toBe(false)
    const after = store.getState().playerResources
    expect(after.wood).toBe(before.wood + Math.floor(BUILD_COST.fortress.wood * CONSTRUCTION_CANCEL_REFUND_RATE))
    expect(after.gold).toBe(before.gold + Math.floor(BUILD_COST.fortress.gold * CONSTRUCTION_CANCEL_REFUND_RATE))
  })

  it('cancelConstruction refuses finished buildings and enemy sites', () => {
    const store = mkStore()
    const tc = findEntity<Building>(
      store,
      (e) => e.type === 'building' && e.buildingType === 'towncenter' && e.faction === 'player_1',
    )
    expect(store.getState().cancelConstruction(tc.id)).toBe(false) // done

    const aiSite = place(store, 'mill', 'neutral_ai')
    expect(store.getState().cancelConstruction(aiSite)).toBe(false) // not player_1
    expect(store.getState().entitiesById.has(aiSite)).toBe(true)
  })

  it('cancelling the selected site clears the selection', () => {
    const store = mkStore()
    const id = place(store, 'mill', 'player_1')
    store.getState().selectBuilding(id)
    expect(store.getState().selection.selectedBuildingId).toBe(id)
    store.getState().cancelConstruction(id)
    expect(store.getState().selection.selectedBuildingId).toBeFalsy()
  })
})