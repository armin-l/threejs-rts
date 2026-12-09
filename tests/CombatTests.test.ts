import { describe, it, expect, beforeEach } from 'vitest'
import { CombatSystem, UNIT_COMBAT_STATS } from '../src/systems/CombatSystem'
import { WinConditionSystem } from '../src/systems/WinConditionSystem'
import type { Unit, Building, BaseEntity, Vector3, FactionValue } from '../src/types'
import { createGameStore } from '../src/store/gameStore'
import { seedSimWorld, simulate } from './helpers/simClock'

const pathfinder = {
  findPath: (from: Vector3, to: Vector3): Vector3[] => [{ ...from }, { ...to }],
  toGrid: (pos: Vector3): [number, number] => [Math.round(pos.z), Math.round(pos.x)],
  grid: Array.from({ length: 10 }, () => Array(10).fill(true)),
  cellSize: 1,
}

function makeWarrior(id: string, pos: Vector3): Unit {
  return {
    id, type: 'unit', unitType: 'warrior', faction: 'player_1',
    action: 'attacking', inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 1, hp: 100, maxHp: 100,
    position: { ...pos },
  }
}

function makeBuilding(id: string, pos: Vector3, faction: FactionValue, buildingType = 'towncenter', hp = 100): Building {
  return {
    id, type: 'building', buildingType, faction,
    hp, maxHp: 100, productionQueue: [], researchProgress: {},
    position: { ...pos },
  }
}

function makeEnemyBuilding(id: string, pos: Vector3, hp = 100): Building {
  return makeBuilding(id, pos, 'neutral_ai', 'towncenter', hp)
}

describe('CombatSystem', () => {
  let combat: CombatSystem
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    combat = new CombatSystem()
    entities = new Map()
  })

  it('deals damage when target is in range and cooldown elapsed', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 })
    w.target = { ...b.position }
    w.targetId = b.id
    entities.set(w.id, w)
    entities.set(b.id, b)

    combat.tick(entities, pathfinder, 1000)
    expect(b.hp).toBe(100 - UNIT_COMBAT_STATS.warrior.damage)
  })

  it('respects attack cooldown between ticks', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 })
    w.target = { ...b.position }
    w.targetId = b.id
    entities.set(w.id, w)
    entities.set(b.id, b)

    combat.tick(entities, pathfinder, 1000)   // first hit
    combat.tick(entities, pathfinder, 1200)   // within 1000ms cooldown -> no hit
    expect(b.hp).toBe(100 - UNIT_COMBAT_STATS.warrior.damage)

    combat.tick(entities, pathfinder, 2100)   // cooldown elapsed -> second hit
    expect(b.hp).toBe(100 - 2 * UNIT_COMBAT_STATS.warrior.damage)
  })

  it('walks toward target when out of range', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 10, y: 0, z: 0 })
    w.target = { ...b.position }
    w.targetId = b.id
    entities.set(w.id, w)
    entities.set(b.id, b)

    combat.tick(entities, pathfinder, 1000)
    expect(w.action).toBe('moving')
    expect(b.hp).toBe(100)
  })

  it('kills target at 0 HP and fires onKill', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 }, 12)
    w.target = { ...b.position }
    w.targetId = b.id
    entities.set(w.id, w)
    entities.set(b.id, b)

    const kills: string[] = []
    combat.tick(entities, pathfinder, 1000, { onKill: (id) => kills.push(id) })
    expect(b.hp).toBe(0)
    expect(kills).toEqual(['b1'])
    expect(entities.has('b1')).toBe(false)
    expect(w.action).toBe('idle')
  })

  it('sappers deal bonus damage to buildings', () => {
    const s = makeWarrior('s1', { x: 0, y: 0, z: 0 })
    s.unitType = 'sapper'
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 })
    s.target = { ...b.position }
    s.targetId = b.id
    entities.set(s.id, s)
    entities.set(b.id, b)

    combat.tick(entities, pathfinder, 1000)
    expect(b.hp).toBe(100 - 20 * 3)
  })

  it('workers cannot attack (no combat stats)', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    w.unitType = 'worker'
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 })
    w.target = { ...b.position }
    w.targetId = b.id
    entities.set(w.id, w)
    entities.set(b.id, b)

    combat.tick(entities, pathfinder, 1000)
    expect(b.hp).toBe(100)
  })
})

describe('WinConditionSystem', () => {
  let win: WinConditionSystem
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    win = new WinConditionSystem()
    entities = new Map()
  })

  it('no winner while both factions have buildings', () => {
    entities.set('p1', makeBuilding('p1', { x: 0, y: 0, z: 0 }, 'player_1'))
    entities.set('ai', makeBuilding('ai', { x: 5, y: 0, z: 0 }, 'neutral_ai'))
    expect(win.evaluate(entities).winner).toBeNull()
  })

  it('wins when all enemy buildings are destroyed', () => {
    entities.set('p1', makeBuilding('p1', { x: 0, y: 0, z: 0 }, 'player_1'))
    entities.set('ai', makeBuilding('ai', { x: 5, y: 0, z: 0 }, 'neutral_ai'))
    // Both sides present -> match still running.
    expect(win.evaluate(entities).winner).toBeNull()
    // AI base wiped out -> player wins.
    entities.delete('ai')
    expect(win.evaluate(entities)).toEqual({
      winner: 'player_1',
      reason: 'enemy_buildings_destroyed',
    })
  })

  it('does not win against a faction that never had any building', () => {
    // A faction that never entered the game must not end the match the
    // instant it loads (regression: instant VICTORY on tick 1).
    entities.set('p1', makeBuilding('p1', { x: 0, y: 0, z: 0 }, 'player_1'))
    expect(win.evaluate(entities).winner).toBeNull()
  })

  it('loses when own town center is destroyed but enemy still has buildings', () => {
    // player had a town center (now destroyed) and only a barracks remains -> defeated
    win.markTownCenterOwned('player_1')
    entities.set('p1b', makeBuilding('p1b', { x: 0, y: 0, z: 0 }, 'player_1', 'barracks'))
    entities.set('ai', makeBuilding('ai', { x: 5, y: 0, z: 0 }, 'neutral_ai'))
    expect(win.evaluate(entities)).toEqual({
      winner: 'neutral_ai',
      reason: 'town_center_destroyed',
    })
  })

  it('a faction that never owned a town center is not defeated by lacking one', () => {
    entities.set('p1b', makeBuilding('p1b', { x: 0, y: 0, z: 0 }, 'player_1', 'barracks'))
    entities.set('ai', makeBuilding('ai', { x: 5, y: 0, z: 0 }, 'neutral_ai', 'barracks'))
    expect(win.evaluate(entities).winner).toBeNull()
  })
})

// ---- #12: faction guard -------------------------------------------------

describe('CombatSystem faction guard (#12)', () => {
  const pf = {
    findPath: (from: Vector3, to: Vector3): Vector3[] => [{ ...from }, { ...to }],
    toGrid: (pos: Vector3): [number, number] => [Math.round(pos.z), Math.round(pos.x)],
    grid: Array.from({ length: 10 }, () => Array(10).fill(true)),
    cellSize: 1,
  }

  function warrior(id: string, pos: Vector3, faction: FactionValue): Unit {
    return {
      id, type: 'unit', unitType: 'warrior', faction,
      action: 'attacking', inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
      target: null, path: [], moveSpeed: 1, hp: 100, maxHp: 100,
      position: { ...pos },
    }
  }

  it('never damages same-faction targets; drops the order', () => {
    const combat = new CombatSystem()
    const entities: Map<string, BaseEntity> = new Map()
    const w = warrior('w1', { x: 0, y: 0, z: 0 }, 'player_1')
    const ally = warrior('w2', { x: 1, y: 0, z: 0 }, 'player_1')
    w.target = { ...ally.position }
    w.targetId = ally.id
    entities.set(w.id, w)
    entities.set(ally.id, ally)

    combat.tick(entities, pf, 1000)

    expect(ally.hp).toBe(100)
    expect(w.action).toBe('idle')
    expect(w.targetId).toBeUndefined()
  })

  it('still damages enemy-faction targets', () => {
    const combat = new CombatSystem()
    const entities: Map<string, BaseEntity> = new Map()
    const w = warrior('w1', { x: 0, y: 0, z: 0 }, 'player_1')
    const enemy = warrior('e1', { x: 1, y: 0, z: 0 }, 'neutral_ai')
    w.target = { ...enemy.position }
    w.targetId = enemy.id
    entities.set(w.id, w)
    entities.set(enemy.id, enemy)

    combat.tick(entities, pf, 1000)

    expect(enemy.hp).toBe(100 - UNIT_COMBAT_STATS.warrior.damage)
  })
})

describe('attackUnit faction guard (#12)', () => {
  let store: ReturnType<typeof createGameStore>
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  it('rejects attacking an ally: false, order unchanged', () => {
    const a = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    const b = store.getState().addUnit({ unitType: 'warrior', position: { x: 12, y: 0, z: 10 } })
    expect(store.getState().attackUnit(a, b)).toBe(false)
    const ua = store.getState().entitiesById.get(a) as Unit
    expect(ua.action).not.toBe('attacking')
    expect(ua.targetId).toBeUndefined()
  })

  it('accepts attacking an enemy unit: true, order set', () => {
    const a = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    const enemy = store.getState().addUnit({
      unitType: 'warrior', position: { x: 30, y: 0, z: 30 }, faction: 'neutral_ai',
    })
    expect(store.getState().attackUnit(a, enemy)).toBe(true)
    const ua = store.getState().entitiesById.get(a) as Unit
    expect(ua.action).toBe('attacking')
    expect(ua.targetId).toBe(enemy)
  })

  it('rejects attacking a nonexistent target', () => {
    const a = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    expect(store.getState().attackUnit(a, 'nope')).toBe(false)
  })
})


describe('#28 combat side — corpse handling', () => {
  let combat: CombatSystem
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    combat = new CombatSystem()
    entities = new Map()
  })

  it('unit kill fires onKill but keeps the entity for the fade', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const e = makeWarrior('e1', { x: 1, y: 0, z: 0 })
    e.faction = 'neutral_ai' // makeWarrior defaults to player_1 — the #12
    e.hp = 5 // ally guard would drop the order; this is an enemy duel
    w.target = { ...e.position }
    w.targetId = e.id
    entities.set(w.id, w)
    entities.set(e.id, e)

    const kills: string[] = []
    combat.tick(entities, pathfinder, 1000, { onKill: (id) => kills.push(id) })
    expect(e.hp).toBe(0)
    expect(kills).toEqual(['e1'])
    // #28: the corpse stays in the map until the store's tick sweep.
    expect(entities.has('e1')).toBe(true)
    expect(w.action).toBe('idle')
  })

  it('building kill still deletes instantly', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 }, 5)
    w.target = { ...b.position }
    w.targetId = b.id
    entities.set(w.id, w)
    entities.set(b.id, b)

    const kills: string[] = []
    combat.tick(entities, pathfinder, 1000, { onKill: (id) => kills.push(id) })
    expect(kills).toEqual(['b1'])
    expect(entities.has('b1')).toBe(false)
  })

  it('a corpse (hp <= 0) is not attacked again', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const corpse = makeWarrior('c1', { x: 1, y: 0, z: 0 })
    corpse.faction = 'neutral_ai' // enemy — otherwise the #12 guard fires first
    corpse.hp = 0
    w.target = { ...corpse.position }
    w.targetId = corpse.id
    entities.set(w.id, w)
    entities.set(corpse.id, corpse)

    let hits = 0
    combat.tick(entities, pathfinder, 1000, { onHit: () => hits++ })
    expect(hits).toBe(0)
    expect(w.action).toBe('idle')
    expect(corpse.hp).toBe(0)
  })
})

describe('#28 store wiring — dying mark, flash drop, sweep', () => {
  it('marks the killed unit dying, keeps it briefly, then sweeps it', () => {
    const store = createGameStore()
    seedSimWorld(store)
    const s = () => store.getState()

    const dummy = s().addUnit({ unitType: 'lumberjack', faction: 'neutral_ai', position: { x: 20, y: 0, z: 20 } })
    ;(s().entitiesById.get(dummy) as { noAutoGather?: boolean }).noAutoGather = true
    const killer = s().addUnit({ unitType: 'warrior', faction: 'player_1', position: { x: 20, y: 0, z: 21 } })
    expect(s().attackUnit(killer, dummy)).toBe(true)
    ;(s().entitiesById.get(killer) as Unit).attackDamage = 999 // one-shot for determinism

    simulate(store, 0.2) // 2 ticks @ 100 ms — the first hit is lethal
    const mid = s().entitiesById.get(dummy)
    expect(mid).toBeDefined() // corpse still inside the fade window
    expect((mid as Unit).dying).toBe(true)
    expect(mid!.hp).toBe(0)
    expect(s().unitFlashes[dummy]).toBeUndefined() // flash dropped on kill

    simulate(store, 0.5) // >= DEATH_FADE_S of sim time -> tick sweep
    expect(s().entitiesById.has(dummy)).toBe(false)
    expect(s().selection.selectedUnitIds).not.toContain(dummy)
  })

  it('resetMatch clears the flash map (#28 no leak across matches)', () => {
    const store = createGameStore()
    seedSimWorld(store)
    store.setState({ unitFlashes: { leftover: 99 } })
    store.getState().resetMatch()
    expect(store.getState().unitFlashes).toEqual({})
  })
})
