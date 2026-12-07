import { describe, it, expect, beforeEach } from 'vitest'
import { AISystem } from '../src/systems/AISystem'
import type { Unit, Building, BaseEntity, Vector3, FactionValue } from '../src/types'

function makeUnit(id: string, unitType: Unit['unitType'], faction: FactionValue, pos: Vector3, action: Unit['action'] = 'idle'): Unit {
  return {
    id, type: 'unit', unitType, faction, position: { ...pos },
    hp: 100, maxHp: 100, action,
    inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 10,
  }
}

function makeBarracks(id: string, faction: FactionValue, pos: Vector3): Building {
  return {
    id, type: 'building', buildingType: 'barracks', faction,
    position: { ...pos }, hp: 100, maxHp: 100,
    productionQueue: [], researchProgress: {},
  }
}

describe('AISystem', () => {
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    entities = new Map()
  })

  it('enqueues production at idle AI barracks', () => {
    const b = makeBarracks('b1', 'neutral_ai', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    new AISystem('normal').enqueueProduction(entities)
    expect(b.productionQueue).toHaveLength(1)
    expect(b.productionQueue[0].unitTypeId).toBe('warrior')
    expect(b.productionQueue[0].buildTimeSeconds).toBe(20)
  })

  it('difficulty controls build time', () => {
    const b = makeBarracks('b1', 'neutral_ai', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    new AISystem('hard').enqueueProduction(entities)
    expect(b.productionQueue[0].buildTimeSeconds).toBe(10)
  })

  it('does not double-enqueue while a queue is running', () => {
    const b = makeBarracks('b1', 'neutral_ai', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    const ai = new AISystem()
    ai.enqueueProduction(entities)
    ai.enqueueProduction(entities)
    expect(b.productionQueue).toHaveLength(1)
  })

  it('ignores player-owned barracks', () => {
    const b = makeBarracks('b1', 'player_1', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    new AISystem().enqueueProduction(entities)
    expect(b.productionQueue).toHaveLength(0)
  })

  it('idle AI combat units target the nearest player entity', () => {
    entities.set('u1', makeUnit('u1', 'warrior', 'neutral_ai', { x: 2, y: 0, z: 2 }))
    entities.set('p1', makeUnit('p1', 'worker', 'player_1', { x: 4, y: 0, z: 2 }))
    entities.set('p2', makeUnit('p2', 'worker', 'player_1', { x: 9, y: 0, z: 2 }))
    new AISystem().tick(entities)
    const u = entities.get('u1') as Unit
    expect(u.action).toBe('attacking')
    expect(u.targetId).toBe('p1')
  })

  it('does not act for non-combat AI units', () => {
    entities.set('u1', makeUnit('u1', 'worker', 'neutral_ai', { x: 2, y: 0, z: 2 }))
    new AISystem().tick(entities)
    expect((entities.get('u1') as Unit).action).toBe('idle')
  })

  it('does not retarget units already busy', () => {
    const u = makeUnit('u1', 'warrior', 'neutral_ai', { x: 2, y: 0, z: 2 }, 'attacking')
    u.targetId = 'p1'
    entities.set('u1', u)
    entities.set('p1', makeUnit('p1', 'worker', 'player_1', { x: 4, y: 0, z: 2 }))
    new AISystem().tick(entities)
    expect((entities.get('u1') as Unit).targetId).toBe('p1')
  })

  it('difficulty scales AI combat damage', () => {
    entities.set('u1', makeUnit('u1', 'warrior', 'neutral_ai', { x: 2, y: 0, z: 2 }))
    entities.set('p1', makeUnit('p1', 'worker', 'player_1', { x: 4, y: 0, z: 2 }))
    new AISystem('hard').tick(entities)
    expect((entities.get('u1') as Unit).attackDamage).toBe(16) // 12 * 1.3

    entities.clear()
    entities.set('u2', makeUnit('u2', 'warrior', 'neutral_ai', { x: 2, y: 0, z: 2 }))
    entities.set('p2', makeUnit('p2', 'worker', 'player_1', { x: 4, y: 0, z: 2 }))
    new AISystem('easy').tick(entities)
    expect((entities.get('u2') as Unit).attackDamage).toBe(8) // 12 * 0.7

    entities.clear()
    entities.set('u3', makeUnit('u3', 'warrior', 'neutral_ai', { x: 2, y: 0, z: 2 }))
    entities.set('p3', makeUnit('p3', 'worker', 'player_1', { x: 4, y: 0, z: 2 }))
    new AISystem('normal').tick(entities)
    expect((entities.get('u3') as Unit).attackDamage).toBe(12) // unchanged
  })
})
