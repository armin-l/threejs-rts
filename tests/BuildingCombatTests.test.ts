// ============================================================
// #60: Defensive buildings fight back — watchtower/fortress have
// BUILDING_COMBAT_STATS and shoot the nearest living enemy unit in
// range. Pure-system tests + one store-integration test (unit in
// tower range takes damage over a simulated stretch).
// ============================================================
import { describe, it, expect, beforeEach } from 'vitest'
import { CombatSystem, BUILDING_COMBAT_STATS } from '../src/systems/CombatSystem'
import type { Unit, Building, BaseEntity, Vector3, FactionValue } from '../src/types'
import { createGameStore } from '../src/store/gameStore'
import { simulate } from './helpers/simClock'

const pathfinder = {
  findPath: (from: Vector3, to: Vector3): Vector3[] => [{ ...from }, { ...to }],
  toGrid: (pos: Vector3): [number, number] => [Math.round(pos.z), Math.round(pos.x)],
  grid: Array.from({ length: 60 }, () => Array(60).fill(true)),
  cellSize: 1,
}

function makeWarrior(id: string, pos: Vector3, faction: FactionValue, hp = 100): Unit {
  return {
    id, type: 'unit', unitType: 'warrior', faction,
    action: 'idle', inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 1, hp, maxHp: hp,
    position: { ...pos },
  }
}

function makeTower(id: string, pos: Vector3, faction: FactionValue, buildingType: Building['buildingType'] = 'watchtower'): Building {
  return {
    id, type: 'building', buildingType, faction,
    hp: 600, maxHp: 600, productionQueue: [], researchProgress: {},
    position: { ...pos },
  }
}

describe('BUILDING_COMBAT_STATS (#60)', () => {
  it('covers watchtower and fortress', () => {
    expect(BUILDING_COMBAT_STATS.watchtower).toBeDefined()
    expect(BUILDING_COMBAT_STATS.fortress).toBeDefined()
  })

  it('fortress hits harder but slower than the watchtower', () => {
    const wt = BUILDING_COMBAT_STATS.watchtower
    const f = BUILDING_COMBAT_STATS.fortress
    expect(f.damage).toBeGreaterThan(wt.damage)
    expect(f.cooldownMs).toBeGreaterThan(wt.cooldownMs)
  })

  it('has no entry for offensive/economy buildings (defense role only)', () => {
    expect(BUILDING_COMBAT_STATS.towncenter).toBeUndefined()
    expect(BUILDING_COMBAT_STATS.barracks).toBeUndefined()
    expect(BUILDING_COMBAT_STATS.mill).toBeUndefined()
  })
})

describe('CombatSystem.tick — building combat (#60)', () => {
  let combat: CombatSystem
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    combat = new CombatSystem()
    entities = new Map()
  })

  it('shoots an enemy unit inside range on the first tick', () => {
    const tower = makeTower('t1', { x: 10, y: 0, z: 10 }, 'player_1')
    const enemy = makeWarrior('e1', { x: 12, y: 0, z: 10 }, 'neutral_ai')
    entities.set(tower.id, tower)
    entities.set(enemy.id, enemy)

    combat.tick(entities, pathfinder, 1000)
    expect(enemy.hp).toBe(100 - BUILDING_COMBAT_STATS.watchtower.damage)
  })

  it('never shoots its own faction (#12 boundary)', () => {
    const tower = makeTower('t1', { x: 10, y: 0, z: 10 }, 'player_1')
    const ally = makeWarrior('a1', { x: 11, y: 0, z: 10 }, 'player_1')
    entities.set(tower.id, tower)
    entities.set(ally.id, ally)

    combat.tick(entities, pathfinder, 1000)
    expect(ally.hp).toBe(100)
  })

  it('ignores units outside its range', () => {
    const tower = makeTower('t1', { x: 10, y: 0, z: 10 }, 'player_1')
    const far = makeWarrior('e1', { x: 20, y: 0, z: 10 }, 'neutral_ai') // dist 10 > 5
    entities.set(tower.id, tower)
    entities.set(far.id, far)

    combat.tick(entities, pathfinder, 1000)
    expect(far.hp).toBe(100)
  })

  it('respects the per-building cooldown', () => {
    const tower = makeTower('t1', { x: 10, y: 0, z: 10 }, 'player_1')
    const enemy = makeWarrior('e1', { x: 12, y: 0, z: 10 }, 'neutral_ai')
    entities.set(tower.id, tower)
    entities.set(enemy.id, enemy)
    const dmg = BUILDING_COMBAT_STATS.watchtower.damage
    const cd = BUILDING_COMBAT_STATS.watchtower.cooldownMs

    combat.tick(entities, pathfinder, 1000)
    expect(enemy.hp).toBe(100 - dmg)
    combat.tick(entities, pathfinder, 1000 + cd - 1) // still cooling down
    expect(enemy.hp).toBe(100 - dmg)
    combat.tick(entities, pathfinder, 1000 + cd) // cooldown elapsed
    expect(enemy.hp).toBe(100 - 2 * dmg)
  })

  it('targets the NEAREST enemy and skips corpses', () => {
    const tower = makeTower('t1', { x: 10, y: 0, z: 10 }, 'player_1')
    const corpse = makeWarrior('c1', { x: 11, y: 0, z: 10 }, 'neutral_ai', 0) // in range, dead
    const near = makeWarrior('n1', { x: 12, y: 0, z: 10 }, 'neutral_ai') // dist 2
    const far = makeWarrior('f1', { x: 14, y: 0, z: 10 }, 'neutral_ai') // dist 4
    entities.set(tower.id, tower)
    entities.set(corpse.id, corpse)
    entities.set(near.id, near)
    entities.set(far.id, far)

    const killed: string[] = []
    combat.tick(entities, pathfinder, 1000, {
      onKill: (deadId) => killed.push(deadId),
    })
    expect(corpse.hp).toBe(0) // corpse untouched — no double kill
    expect(near.hp).toBe(100 - BUILDING_COMBAT_STATS.watchtower.damage)
    expect(far.hp).toBe(100) // nearest enemy preferred
    expect(killed).toEqual([])
  })

  it('kills a unit that reaches 0 hp (onKill fires once)', () => {
    const tower = makeTower('t1', { x: 10, y: 0, z: 10 }, 'player_1')
    const enemy = makeWarrior('e1', { x: 12, y: 0, z: 10 }, 'neutral_ai', 10)
    entities.set(tower.id, tower)
    entities.set(enemy.id, enemy)

    const kills: string[] = []
    combat.tick(entities, pathfinder, 1000, { onKill: (id) => kills.push(id) })
    expect(enemy.hp).toBe(0)
    expect(kills).toEqual(['e1'])
    // Corpse stays in the map until the store sweep — tower must not re-shoot it.
    const hits: string[] = []
    combat.tick(entities, pathfinder, 1000 + BUILDING_COMBAT_STATS.watchtower.cooldownMs, {
      onHit: (targetId) => hits.push(targetId),
    })
    expect(hits).toEqual([])
  })
})

describe('Store integration — tower defends the base (#60)', () => {
  it('an enemy unit in tower range takes damage over simulated time', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    const s = () => store.getState()
    const towerId = s().addBuilding({ buildingType: 'watchtower', faction: 'player_1', position: { x: 25, y: 0, z: 25 } })
    expect(towerId, 'tower placement failed — test world invalid').not.toBeNull()
    const enemyId = s().addUnit({ unitType: 'warrior', faction: 'neutral_ai', position: { x: 27, y: 0, z: 25 } })
    expect(enemyId).not.toBeNull()
    // Friendly unit beside the tower must be untouched by it.
    const allyId = s().addUnit({ unitType: 'warrior', faction: 'player_1', position: { x: 25, y: 0, z: 27 } })

    simulate(store, 3)

    const enemy = s().entitiesById.get(enemyId)
    const ally = s().entitiesById.get(allyId)
    expect(enemy, 'enemy should still be alive after 3 s').toBeDefined()
    expect((enemy as Unit).hp).toBeLessThan((enemy as Unit).maxHp)
    expect((ally as Unit).hp).toBe((ally as Unit).maxHp)
  })
})