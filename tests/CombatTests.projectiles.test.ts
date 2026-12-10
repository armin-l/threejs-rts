// ============================================================
// #47: Archer projectiles — ranged attacks no longer deal instant
// damage. Two layers are covered:
//
//   1. CombatSystem (unit level): an archer emits a ProjectileLaunch
//      instead of touching hp; flight time = distance /
//      PROJECTILE_SPEED (floored at 100 ms); the cooldown gates
//      repeated launches; melee stays instant (regression).
//   2. Store integration (fake clock): damage lands only after the
//      flight time, a shot whose target vanishes mid-flight fizzles
//      without touching anything, and a match reset clears the pool.
//
// The store tests were written against the pre-#47 store (instant
// archer damage) first and observed to fail before the fix landed.
// ============================================================
import { describe, it, expect, beforeEach } from 'vitest'
import { CombatSystem, UNIT_COMBAT_STATS, PROJECTILE_SPEED } from '../src/systems/CombatSystem'
import type { ProjectileLaunch } from '../src/systems/CombatSystem'
import type { Unit, Building, BaseEntity, Vector3, FactionValue } from '../src/types'
import { createGameStore } from '../src/store/gameStore'
import { simulate } from './helpers/simClock'

const pathfinder = {
  findPath: (from: Vector3, to: Vector3): Vector3[] => [{ ...from }, { ...to }],
  toGrid: (pos: Vector3): [number, number] => [Math.round(pos.z), Math.round(pos.x)],
  grid: Array.from({ length: 10 }, () => Array(10).fill(true)),
  cellSize: 1,
}

function makeArcher(id: string, pos: Vector3): Unit {
  return {
    id, type: 'unit', unitType: 'archer', faction: 'player_1',
    action: 'attacking', inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 1, hp: 100, maxHp: 100,
    position: { ...pos },
  }
}

function makeWarrior(id: string, pos: Vector3): Unit {
  return {
    id, type: 'unit', unitType: 'warrior', faction: 'player_1',
    action: 'attacking', inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 1, hp: 100, maxHp: 100,
    position: { ...pos },
  }
}

function makeEnemyBuilding(id: string, pos: Vector3, hp = 100): Building {
  const faction: FactionValue = 'neutral_ai'
  return {
    id, type: 'building', buildingType: 'towncenter', faction,
    hp, maxHp: 100, productionQueue: [], researchProgress: {},
    position: { ...pos },
  }
}

describe('CombatSystem — projectile attacks (#47)', () => {
  let combat: CombatSystem
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    combat = new CombatSystem()
    entities = new Map()
  })

  it('archer launches a projectile instead of dealing instant damage', () => {
    const a = makeArcher('a1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 3, y: 0, z: 0 })
    a.target = { ...b.position }
    a.targetId = b.id
    entities.set(a.id, a)
    entities.set(b.id, b)

    const hits: number[] = []
    const launches: ProjectileLaunch[] = []
    combat.tick(entities, pathfinder, 1000, {
      onHit: (_t, _a, dmg) => hits.push(dmg),
      onProjectile: (l) => launches.push(l),
    })

    expect(launches).toHaveLength(1)
    expect(hits).toHaveLength(0)
    expect(b.hp, 'no damage may land at launch time').toBe(100)
    expect(launches[0].sourceId).toBe('a1')
    expect(launches[0].targetId).toBe('b1')
    expect(launches[0].damage).toBe(UNIT_COMBAT_STATS.archer.damage)
    expect(launches[0].durationMs).toBeCloseTo((3 / PROJECTILE_SPEED) * 1000)
  })

  it('flight time matches distance and floors at 100 ms', () => {
    // Far shot: exactly at the archer's 4.0 range → 200 ms flight.
    const a1 = makeArcher('a1', { x: 0, y: 0, z: 0 })
    const far = makeEnemyBuilding('b1', { x: 4, y: 0, z: 0 })
    a1.target = { ...far.position }
    a1.targetId = far.id
    // Close shot: 0.5 away → the 100 ms floor wins over 25 ms.
    const a2 = makeArcher('a2', { x: 10, y: 0, z: 10 })
    const close = makeEnemyBuilding('b2', { x: 10.5, y: 0, z: 10 })
    a2.target = { ...close.position }
    a2.targetId = close.id
    entities.set(a1.id, a1)
    entities.set(a2.id, a2)
    entities.set(far.id, far)
    entities.set(close.id, close)

    const launches: ProjectileLaunch[] = []
    combat.tick(entities, pathfinder, 1000, { onProjectile: (l) => launches.push(l) })

    expect(launches).toHaveLength(2)
    expect(launches.find((l) => l.sourceId === 'a1')!.durationMs).toBeCloseTo(
      (4 / PROJECTILE_SPEED) * 1000,
    )
    expect(launches.find((l) => l.sourceId === 'a2')!.durationMs).toBe(100)
  })

  it('carries an attackDamage override into the launch payload', () => {
    const a = makeArcher('a1', { x: 0, y: 0, z: 0 })
    a.attackDamage = 13
    const b = makeEnemyBuilding('b1', { x: 2, y: 0, z: 0 })
    a.target = { ...b.position }
    a.targetId = b.id
    entities.set(a.id, a)
    entities.set(b.id, b)

    const launches: ProjectileLaunch[] = []
    combat.tick(entities, pathfinder, 1000, { onProjectile: (l) => launches.push(l) })
    expect(launches[0].damage).toBe(13)
  })

  it('cooldown gates repeated launches — and no damage ever lands directly', () => {
    const a = makeArcher('a1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 3, y: 0, z: 0 })
    a.target = { ...b.position }
    a.targetId = b.id
    entities.set(a.id, a)
    entities.set(b.id, b)

    const launches: ProjectileLaunch[] = []
    const onShot = { onProjectile: (l: ProjectileLaunch) => launches.push(l) }
    combat.tick(entities, pathfinder, 1000, onShot) // shot 1
    combat.tick(entities, pathfinder, 1200, onShot) // inside the 1500 ms cooldown
    combat.tick(entities, pathfinder, 2600, onShot) // cooldown elapsed → shot 2

    expect(launches).toHaveLength(2)
    expect(b.hp, 'direct hp never changes for ranged units').toBe(100)
  })

  it('melee attacks stay instant (regression)', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 })
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 })
    w.target = { ...b.position }
    w.targetId = b.id
    entities.set(w.id, w)
    entities.set(b.id, b)

    const launches: ProjectileLaunch[] = []
    combat.tick(entities, pathfinder, 1000, { onProjectile: (l) => launches.push(l) })

    expect(b.hp).toBe(100 - UNIT_COMBAT_STATS.warrior.damage)
    expect(launches).toHaveLength(0)
  })
})

describe('Projectile store integration (#47)', () => {
  /** Bare store (no AI roster) + one archer ordered onto a target 2 units
   *  away (→ 100 ms flight at the floor). `target: 'building'` places an
   *  enemy town center, `'unit'` a neutral lumberjack (no combat stats,
   *  never fights back). */
  function setupDuel(target: 'building' | 'unit' = 'building') {
    const store = createGameStore(undefined, { aiSystems: [] })
    const s = () => store.getState()
    const pos = { x: 16, y: 0, z: 16 }
    const archerId = s().addUnit({
      unitType: 'archer',
      faction: 'player_1',
      position: { x: 18, y: 0, z: 16 },
    })
    const targetId =
      target === 'building'
        ? s().addBuilding({ buildingType: 'towncenter', faction: 'neutral_ai', position: pos })
        : s().addUnit({ unitType: 'lumberjack', faction: 'neutral_ai', position: pos })
    expect(targetId, 'target placement failed — test world invalid').not.toBeNull()
    expect(s().attackUnit(archerId, targetId!), 'attack order must be accepted').toBe(true)
    return { store, archerId, targetId: targetId! }
  }

  it('damage lands only after the flight time (fake clock)', () => {
    const { store, targetId } = setupDuel('building')
    const hp0 = (store.getState().entitiesById.get(targetId) as Building).hp

    // One tick (dt 0.1): the shot leaves the bow, still in flight.
    simulate(store, 0.05)
    const mid = store.getState()
    expect(mid.projectiles).toHaveLength(1)
    expect(mid.projectiles[0].targetId).toBe(targetId)
    expect(mid.projectiles[0].durationMs).toBeCloseTo(100)
    expect((mid.entitiesById.get(targetId) as Building).hp, 'arrow must not have landed yet').toBe(hp0)

    // Second tick: flight window (100 ms) elapsed → impact.
    simulate(store, 0.05)
    const after = store.getState()
    expect(after.projectiles).toHaveLength(0)
    expect((after.entitiesById.get(targetId) as Building).hp).toBe(
      hp0 - UNIT_COMBAT_STATS.archer.damage,
    )
  })

  it('a shot whose target vanishes mid-flight fizzles', () => {
    // Unit duel, no buildings anywhere → the win condition can never fire.
    const { store, targetId } = setupDuel('unit')

    simulate(store, 0.05) // shot in flight
    expect(store.getState().projectiles).toHaveLength(1)

    store.getState().entitiesById.delete(targetId) // target killed by someone else
    simulate(store, 0.15) // flight window elapses → the arrow finds nothing

    expect(store.getState().projectiles).toHaveLength(0)
    // The archer noticed the missing target and dropped the order.
    const archer = store.getState().entitiesById.values().next().value as Unit
    expect(archer.action).toBe('idle')
  })

  it('a match reset clears in-flight projectiles', () => {
    const { store } = setupDuel('building')
    simulate(store, 0.05)
    expect(store.getState().projectiles).toHaveLength(1)

    store.getState().resetMatch()
    expect(store.getState().projectiles).toHaveLength(0)
  })
})