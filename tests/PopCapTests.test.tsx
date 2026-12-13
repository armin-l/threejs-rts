// ============================================================
// #69: population cap (base 10, +5 per finished house) and the
// per-building production queue cap (5). Owner decision
// 2026-12-12 — see DEC-023 in TODO.md.
// ============================================================
import * as React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'
import {
  POP_CAP_BASE,
  HOUSE_POP_BONUS,
  QUEUE_CAP,
  countHouses,
  countLivingUnits,
  countQueuedUnits,
  popCapFor,
  canTrainUnit,
} from '../src/systems/ProductionLogic'
import { BUILDABLE_TYPES, BUILD_COST, BUILDING_HP, BUILD_SECONDS } from '../src/systems/BuildMenuLogic'
import { createGameStore, gameStore } from '../src/store/gameStore'
import { seedSimWorld, findEntity, simulate, type GameStore } from './helpers/simClock'
import { markDying } from '../src/systems/HitFeedback'
import { PopIndicator } from '../src/components/HUDOverlay'
import { AISystem } from '../src/systems/AISystem'
import type { BaseEntity, Building, Unit, FactionValue } from '../src/types'

function unitEnt(id: string, faction: FactionValue, dying = false): Unit {
  return {
    id, type: 'unit', unitType: 'worker', faction,
    position: { x: 0, y: 0, z: 0 },
    hp: 100, maxHp: 100, action: 'idle',
    inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 10,
    ...(dying ? { dying: true } : {}),
  } as Unit
}

function houseEnt(id: string, faction: FactionValue, site = false): Building {
  return {
    id, type: 'building', buildingType: 'house', faction,
    position: { x: 0, y: 0, z: 0 },
    hp: BUILDING_HP.house, maxHp: BUILDING_HP.house,
    productionQueue: [], researchProgress: {},
    ...(site ? { state: 'site' } : {}),
  } as Building
}

// ------------------------------------------------------------
// Pure rule matrix
// ------------------------------------------------------------
describe('#69 pop cap logic (pure)', () => {
  it('exports the owner-decided constants', () => {
    expect(POP_CAP_BASE).toBe(10)
    expect(HOUSE_POP_BONUS).toBe(5)
    expect(QUEUE_CAP).toBe(5)
  })

  it('base cap is 10; each finished house adds 5', () => {
    const m = new Map<string, BaseEntity>()
    expect(popCapFor(m, 'player_1')).toBe(10)
    m.set('h1', houseEnt('h1', 'player_1'))
    expect(countHouses(m, 'player_1')).toBe(1)
    expect(popCapFor(m, 'player_1')).toBe(15)
    m.set('h2', houseEnt('h2', 'player_1'))
    expect(popCapFor(m, 'player_1')).toBe(20)
  })

  it('construction sites and other factions do not count', () => {
    const m = new Map<string, BaseEntity>()
    m.set('h1', houseEnt('h1', 'player_1', true)) // site — not finished
    m.set('h2', houseEnt('h2', 'neutral_ai'))
    expect(countHouses(m, 'player_1')).toBe(0)
    expect(popCapFor(m, 'player_1')).toBe(POP_CAP_BASE)
  })

  it('dying units hold no pop; the cap blocks at exactly cap', () => {
    const m = new Map<string, BaseEntity>()
    for (let i = 0; i < POP_CAP_BASE; i++) m.set(`u${i}`, unitEnt(`u${i}`, 'player_1'))
    m.set('dead', unitEnt('dead', 'player_1', true)) // corpse — no pop
    expect(countLivingUnits(m, 'player_1')).toBe(POP_CAP_BASE)
    expect(canTrainUnit(m, 'player_1')).toBe(false)
    m.delete('u0')
    expect(canTrainUnit(m, 'player_1')).toBe(true)
  })

  it('#87: unfinished orders reserve pop; finished ones do not', () => {
    const m = new Map<string, BaseEntity>()
    const b = {
      id: 'b1', type: 'building', buildingType: 'barracks', faction: 'player_1',
      position: { x: 0, y: 0, z: 0 }, hp: 800, maxHp: 800,
      productionQueue: [
        { unitTypeId: 'warrior', buildTimeSeconds: 10, elapsedSeconds: 0 },
        { unitTypeId: 'warrior', buildTimeSeconds: 10, elapsedSeconds: 10, completedAt: 123 },
      ],
      researchProgress: {},
    } as Building
    m.set('b1', b)
    expect(countQueuedUnits(m, 'player_1')).toBe(1) // completed item leaves the count
    for (let i = 0; i < POP_CAP_BASE - 1; i++) m.set(`u${i}`, unitEnt(`u${i}`, 'player_1'))
    expect(canTrainUnit(m, 'player_1')).toBe(false) // 9 living + 1 queued = cap
  })
})

describe('#69 house building wiring', () => {
  it('is buildable with a wood-first budget, HP and build time', () => {
    expect(BUILDABLE_TYPES).toContain('house')
    const c = BUILD_COST.house
    expect(c.wood).toBeGreaterThan(0)
    expect(c.wood).toBeGreaterThanOrEqual(c.gold) // wood-first, like the other simple buildings
    expect(BUILDING_HP.house).toBeGreaterThan(0)
    expect(BUILD_SECONDS.house).toBeGreaterThan(0)
  })
})

// ------------------------------------------------------------
// Store enforcement — the real queueProduction gates
// ------------------------------------------------------------
describe('#69 queueProduction cap enforcement', () => {
  let store: GameStore

  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
    store.setState({ playerResources: { wood: 1000, gold: 1000 } })
  })

  function tc(s: GameStore): Building {
    return findEntity<Building>(s, (e) => e.type === 'building' && e.buildingType === 'towncenter' && e.faction === 'player_1')
  }

  function fillPop(s: GameStore, target: number): void {
    let used = countLivingUnits(s.getState().entitiesById, 'player_1')
    while (used < target) {
      s.getState().addUnit({ position: { x: 0, y: 0, z: 0 } })
      used++
    }
  }

  function placeHouse(s: GameStore, instant = true): string {
    const t = tc(s)
    const { x, z } = t.position
    const offsets = [[4, 0], [-4, 0], [0, 4], [0, -4], [4, 4], [-4, 4], [4, -4], [-4, -4], [6, 0], [0, 6], [-6, 0], [0, -6], [8, 0], [0, 8]]
    for (const [dx, dz] of offsets) {
      const id = s.getState().addBuilding({
        buildingType: 'house',
        position: { x: x + dx, y: 0, z: z + dz },
        faction: 'player_1',
        instant,
      })
      if (id) return id
    }
    throw new Error('placeHouse: no free cell around the towncenter')
  }

  it('refuses training at full pop — with no side effects', () => {
    fillPop(store, POP_CAP_BASE)
    const gold = store.getState().playerResources.gold
    expect(store.getState().queueProduction(tc(store).id, 'worker')).toBe(false)
    expect(store.getState().playerResources.gold).toBe(gold) // refusal charges nothing
    expect(tc(store).productionQueue).toHaveLength(0)
  })

  it('a finished house raises the cap and unblocks training', () => {
    placeHouse(store)
    expect(popCapFor(store.getState().entitiesById, 'player_1')).toBe(POP_CAP_BASE + HOUSE_POP_BONUS)
    fillPop(store, POP_CAP_BASE)
    expect(store.getState().queueProduction(tc(store).id, 'worker')).toBe(true)
  })

  it('a construction site does not raise the cap', () => {
    placeHouse(store, false) // site — construction not finished
    expect(countHouses(store.getState().entitiesById, 'player_1')).toBe(0)
    fillPop(store, POP_CAP_BASE)
    expect(store.getState().queueProduction(tc(store).id, 'worker')).toBe(false)
  })

  it('house death lowers the cap; in-flight production is not reset', () => {
    const houseId = placeHouse(store)
    fillPop(store, POP_CAP_BASE)
    expect(store.getState().queueProduction(tc(store).id, 'worker')).toBe(true) // cap 15 — ok
    expect(store.getState().takeDamage(houseId, 99999)).toBe(true) // house destroyed
    expect(popCapFor(store.getState().entitiesById, 'player_1')).toBe(POP_CAP_BASE)
    // cap is full again — NEW training blocked …
    expect(store.getState().queueProduction(tc(store).id, 'worker')).toBe(false)
    // … but the already-running item still completes (#69 decision)
    expect(tc(store).productionQueue).toHaveLength(1)
    simulate(store, 12) // worker builds in 10 s
    expect(tc(store).productionQueue).toHaveLength(0)
    expect(countLivingUnits(store.getState().entitiesById, 'player_1')).toBe(POP_CAP_BASE + 1)
  })

  it('caps the production queue at QUEUE_CAP per building', () => {
    for (let i = 0; i < QUEUE_CAP; i++) {
      expect(store.getState().queueProduction(tc(store).id, 'worker')).toBe(true)
    }
    expect(tc(store).productionQueue).toHaveLength(QUEUE_CAP)
    const gold = store.getState().playerResources.gold
    expect(store.getState().queueProduction(tc(store).id, 'worker')).toBe(false)
    expect(tc(store).productionQueue).toHaveLength(QUEUE_CAP)
    expect(store.getState().playerResources.gold).toBe(gold) // refusal charges nothing
  })

  it('#87: queued orders reserve pop — 9/10 + five orders never complete at 14/10', () => {
    fillPop(store, POP_CAP_BASE - 1) // 9 living, one free slot
    let accepted = 0
    for (let i = 0; i < QUEUE_CAP; i++) {
      if (store.getState().queueProduction(tc(store).id, 'worker')) accepted++
    }
    expect(accepted).toBe(1) // only the single free slot is admitted
    expect(tc(store).productionQueue).toHaveLength(1)
    simulate(store, 12) // worker builds in 10 s
    // the roster ends at the cap — NOT at 14/10 like before the fix
    expect(countLivingUnits(store.getState().entitiesById, 'player_1')).toBe(POP_CAP_BASE)
  })
})

// ------------------------------------------------------------
// AI symmetry — the same cap gates the AI's enqueues
// ------------------------------------------------------------
describe('#69 AI respects the same pop cap', () => {
  it('stops enqueueing at the cap; a house unlocks training again', () => {
    const entities = new Map<string, BaseEntity>()
    const b = {
      id: 'b1', type: 'building', buildingType: 'barracks', faction: 'neutral_ai',
      position: { x: 5, y: 0, z: 5 }, hp: 800, maxHp: 800,
      productionQueue: [], researchProgress: {},
    } as Building
    entities.set('b1', b)
    for (let i = 0; i < POP_CAP_BASE; i++) entities.set(`u${i}`, unitEnt(`u${i}`, 'neutral_ai'))
    // #75: production is paid — the wallet stub always approves, so the
    // pop cap stays the only gate under test here.
    new AISystem('normal').enqueueProduction(entities, { tryPay: () => true })
    expect(b.productionQueue).toHaveLength(0) // cap reached — refused
    entities.set('h1', houseEnt('h1', 'neutral_ai'))
    // #75: production is paid — the wallet stub always approves, so the
    // pop cap stays the only gate under test here.
    new AISystem('normal').enqueueProduction(entities, { tryPay: () => true })
    expect(b.productionQueue).toHaveLength(1) // house lifted the cap
  })

  it('#87: rechecks the cap before each push — later buildings respect earlier reservations', () => {
    const entities = new Map<string, BaseEntity>()
    const mkBarracks = (id: string): Building => ({
      id, type: 'building', buildingType: 'barracks', faction: 'neutral_ai',
      position: { x: 5, y: 0, z: 5 }, hp: 800, maxHp: 800,
      productionQueue: [], researchProgress: {},
    } as Building)
    const b1 = mkBarracks('b1')
    const b2 = mkBarracks('b2')
    entities.set('b1', b1)
    entities.set('b2', b2)
    for (let i = 0; i < POP_CAP_BASE - 1; i++) entities.set(`u${i}`, unitEnt(`u${i}`, 'neutral_ai'))
    // #75: production is paid — the wallet stub always approves, so the
    // pop cap stays the only gate under test here.
    new AISystem('normal').enqueueProduction(entities, { tryPay: () => true })
    // 9 living + one free slot: exactly ONE order across BOTH buildings —
    // the pre-fix loop checked the cap once and pushed at every building.
    expect(b1.productionQueue.length + b2.productionQueue.length).toBe(1)
  })
})

// ------------------------------------------------------------
// UI — the HUD pop indicator (used/cap, entityVersion cadence)
// ------------------------------------------------------------
describe('#69 HUD pop indicator', () => {
  beforeEach(() => {
    cleanup()
    gameStore.setState({ entitiesById: new Map(), entityVersion: 0 })
  })

  it('shows used/cap and updates with the roster', () => {
    const m = new Map<string, BaseEntity>()
    m.set('u1', unitEnt('u1', 'player_1'))
    gameStore.setState({ entitiesById: m, entityVersion: 1 })
    render(<PopIndicator />)
    expect(screen.getByTestId('rts-pop-indicator').textContent).toBe('\u{1F465} 1/10')

    act(() => {
      const m2 = new Map(gameStore.getState().entitiesById)
      m2.set('h1', houseEnt('h1', 'player_1'))
      gameStore.setState({ entitiesById: m2, entityVersion: 2 })
    })
    expect(screen.getByTestId('rts-pop-indicator').textContent).toBe('\u{1F465} 1/15')
  })

  // #87: constructionPhase flips site -> done IN PLACE without bumping
  // entityVersion — a version-only subscription left the cap stale.
  it('#87: a house finishing (site -> done, no version bump) refreshes the cap', () => {
    const house = houseEnt('h1', 'player_1', true) // site
    const m = new Map<string, BaseEntity>([['h1', house]])
    gameStore.setState({ entitiesById: m, entityVersion: 1 })
    render(<PopIndicator />)
    expect(screen.getByTestId('rts-pop-indicator').textContent).toBe('\u{1F465} 0/10')

    act(() => {
      house.state = 'done' // constructionPhase mutation — NO entityVersion bump
      gameStore.setState({}) // the tick's set() — same as in the real loop
    })
    expect(screen.getByTestId('rts-pop-indicator').textContent).toBe('\u{1F465} 0/15')
  })

  // #87: combat marks units dying IN PLACE before the roster version
  // changes — corpses must stop counting without waiting for a bump.
  it('#87: a unit dying (no version bump) refreshes the used count', () => {
    const u = unitEnt('u1', 'player_1')
    const m = new Map<string, BaseEntity>([['u1', u]])
    gameStore.setState({ entitiesById: m, entityVersion: 1 })
    render(<PopIndicator />)
    expect(screen.getByTestId('rts-pop-indicator').textContent).toBe('\u{1F465} 1/10')

    act(() => {
      markDying(u, 0) // combat mutation — NO entityVersion bump
      gameStore.setState({})
    })
    expect(screen.getByTestId('rts-pop-indicator').textContent).toBe('\u{1F465} 0/10')
  })
})
