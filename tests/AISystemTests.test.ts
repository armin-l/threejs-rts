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
    // #75 economy-first: the barracks idles until the gatherer target is
    // met — seed the worker target so the military branch is reachable.
    for (let i = 0; i < 4; i++) {
      entities.set(`w${i}`, makeUnit(`w${i}`, 'worker', 'neutral_ai', { x: 6 + i, y: 0, z: 5 }))
    }
    // #75: production is paid — the wallet stub always approves.
    new AISystem('normal').enqueueProduction(entities, { tryPay: () => true })
    expect(b.productionQueue).toHaveLength(1)
    expect(b.productionQueue[0].unitTypeId).toBe('warrior')
    expect(b.productionQueue[0].buildTimeSeconds).toBe(20)
  })

  it('difficulty controls build time', () => {
    const b = makeBarracks('b1', 'neutral_ai', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    // #75 economy-first: seed the worker target for HARD (AI_WORKER_TARGET.hard = 5).
    for (let i = 0; i < 5; i++) {
      entities.set(`w${i}`, makeUnit(`w${i}`, 'worker', 'neutral_ai', { x: 6 + i, y: 0, z: 5 }))
    }
    new AISystem('hard').enqueueProduction(entities, { tryPay: () => true })
    expect(b.productionQueue[0].buildTimeSeconds).toBe(10)
  })

  it('does not double-enqueue while a queue is running', () => {
    const b = makeBarracks('b1', 'neutral_ai', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    // #75 economy-first: seed the normal-difficulty worker target (4).
    for (let i = 0; i < 4; i++) {
      entities.set(`w${i}`, makeUnit(`w${i}`, 'worker', 'neutral_ai', { x: 6 + i, y: 0, z: 5 }))
    }
    const ai = new AISystem()
    const wallet = { tryPay: () => true }
    ai.enqueueProduction(entities, wallet)
    ai.enqueueProduction(entities, wallet)
    expect(b.productionQueue).toHaveLength(1)
  })

  it('ignores player-owned barracks', () => {
    const b = makeBarracks('b1', 'player_1', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    new AISystem().enqueueProduction(entities, { tryPay: () => true })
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

// #75: paid production + the gatherer dial.
describe('AISystem production wallet (#75)', () => {
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    entities = new Map()
  })

  it('does not enqueue when the wallet cannot pay', () => {
    const b = makeBarracks('b1', 'neutral_ai', { x: 5, y: 0, z: 5 })
    entities.set('b1', b)
    // #88: seed the gatherer target so the economy-first guard does not
    // skip the barracks before the wallet is reached — without workers
    // the test would pass even if wallet refusal were ignored.
    for (let i = 0; i < 4; i++) {
      entities.set(`w${i}`, makeUnit(`w${i}`, 'worker', 'neutral_ai', { x: 6 + i, y: 0, z: 5 }))
    }
    let attempts = 0
    new AISystem('normal').enqueueProduction(entities, {
      tryPay: () => {
        attempts++
        return false
      },
    })
    expect(attempts).toBe(1)
    expect(b.productionQueue).toHaveLength(0)
  })

  it('town center trains workers up to the difficulty target', () => {
    const tc: Building = { ...makeBarracks('t1', 'neutral_ai', { x: 5, y: 0, z: 5 }), buildingType: 'towncenter' }
    entities.set('t1', tc)
    const ai = new AISystem('normal') // AI_WORKER_TARGET.normal = 4
    const paid: string[] = []
    const wallet = {
      tryPay: (unitTypeId: string) => {
        paid.push(unitTypeId)
        return true
      },
    }
    ai.enqueueProduction(entities, wallet)
    expect(tc.productionQueue).toHaveLength(1)
    expect(tc.productionQueue[0].unitTypeId).toBe('worker')
    expect(tc.productionQueue[0].buildTimeSeconds).toBe(10)
    expect(paid).toEqual(['worker'])
    // Queue non-empty → no further enqueue this tick.
    ai.enqueueProduction(entities, wallet)
    expect(tc.productionQueue).toHaveLength(1)
  })

  it('stops training workers at the difficulty target', () => {
    const tc: Building = { ...makeBarracks('t1', 'neutral_ai', { x: 5, y: 0, z: 5 }), buildingType: 'towncenter' }
    entities.set('t1', tc)
    for (let i = 0; i < 4; i++) {
      entities.set(`w${i}`, makeUnit(`w${i}`, 'worker', 'neutral_ai', { x: 6 + i, y: 0, z: 5 }))
    }
    new AISystem('normal').enqueueProduction(entities, { tryPay: () => true })
    expect(tc.productionQueue).toHaveLength(0)
  })

  it('construction sites do not train (and do not pay) — #64', () => {
    // #88: a town-center site — the TC branch has no worker-target
    // prerequisite, so a removed site guard would pay and enqueue here.
    // (A worker-less barracks site is suppressed by economy-first either
    // way, so that fixture could not detect the regression.)
    const site: Building = {
      ...makeBarracks('s1', 'neutral_ai', { x: 5, y: 0, z: 5 }),
      buildingType: 'towncenter',
      state: 'site',
    }
    entities.set('s1', site)
    let pays = 0
    new AISystem('normal').enqueueProduction(entities, {
      tryPay: () => {
        pays++
        return true
      },
    })
    expect(site.productionQueue).toHaveLength(0)
    expect(pays).toBe(0)
  })

  it('counts queued workers across TCs — staggered queues do not overshoot (#88)', () => {
    const tc1: Building = { ...makeBarracks('t1', 'neutral_ai', { x: 5, y: 0, z: 5 }), buildingType: 'towncenter' }
    const tc2: Building = { ...makeBarracks('t2', 'neutral_ai', { x: 12, y: 0, z: 12 }), buildingType: 'towncenter' }
    entities.set('t1', tc1)
    entities.set('t2', tc2)
    // 3 living workers + tc1 already training the 4th meet the normal
    // target of 4 — the idle tc2 must not pay for a 5th worker.
    for (let i = 0; i < 3; i++) {
      entities.set(`w${i}`, makeUnit(`w${i}`, 'worker', 'neutral_ai', { x: 6 + i, y: 0, z: 5 }))
    }
    tc1.productionQueue.push({ unitTypeId: 'worker', buildTimeSeconds: 10, elapsedSeconds: 0 })
    let pays = 0
    new AISystem('normal').enqueueProduction(entities, {
      tryPay: () => {
        pays++
        return true
      },
    })
    expect(tc2.productionQueue).toHaveLength(0)
    expect(pays).toBe(0)
  })
})
