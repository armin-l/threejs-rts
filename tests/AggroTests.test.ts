// ============================================================
// Issue #66 — aggro/retaliation:
//  1. pure rule matrix for decideAggro (AggroLogic.ts)
//  2. an attacked warrior fights back (melee)
//  3. a gathered worker flees to base instead of standing dead
//  4. arrow hits aggro too (projectile phase wiring)
//  5. symmetry: AI units retaliate as well
//  6. explicit move orders are not broken by aggro
//  7. sim-harness scenario: a wave against an idle army gets
//     fought back (acceptance: "AI-Welle vs. idle Armee")
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { decideAggro, type AggroSubject } from '../src/systems/AggroLogic'
import { findBaseFor } from '../src/store/state'
import type { AStarPathfinder } from '../src/systems/AStarPathfinder'
import type { Building, Unit } from '../src/types'
import { simulate } from './helpers/simClock'

const GATHERERS = new Set(['worker'])

const cellCenter = (pf: AStarPathfinder, r: number, c: number) => ({
  x: c * pf.cellSize + pf.cellSize / 2,
  y: 0,
  z: r * pf.cellSize + pf.cellSize / 2,
})

/** First pair of horizontally adjacent passable cells (rows scanned). */
function adjacentPassablePair(pf: AStarPathfinder, rowFrom = 15): [number, number, number, number] {
  for (let r = rowFrom; r < pf.grid.length - 1; r++) {
    for (let c = 1; c < pf.grid[0].length - 1; c++) {
      if (pf.grid[r][c] && pf.grid[r][c + 1]) return [r, c, r, c + 1]
    }
  }
  throw new Error('no adjacent passable pair found')
}

/** Several non-overlapping adjacent pairs (for the 4v4 scenario). */
function adjacentPassablePairs(pf: AStarPathfinder, count: number, rowFrom = 15): Array<[number, number, number, number]> {
  const pairs: Array<[number, number, number, number]> = []
  for (let r = rowFrom; r < pf.grid.length - 1 && pairs.length < count; r++) {
    for (let c = 1; c < pf.grid[0].length - 1 && pairs.length < count; c++) {
      if (pf.grid[r][c] && pf.grid[r][c + 1] && !pairs.some(([r2, c2]) => r2 === r && Math.abs(c2 - c) <= 1)) {
        pairs.push([r, c, r, c + 1])
      }
    }
  }
  if (pairs.length < count) throw new Error(`only ${pairs.length}/${count} pairs found`)
  return pairs
}

/** First passable cell within [minD, maxD] world units of a position. */
function passableCellInRange(pf: AStarPathfinder, pos: { x: number; z: number }, minD: number, maxD: number) {
  for (let r = 0; r < pf.grid.length; r++) {
    for (let c = 0; c < pf.grid[0].length; c++) {
      if (!pf.grid[r][c]) continue
      const p = cellCenter(pf, r, c)
      const d = Math.hypot(p.x - pos.x, p.z - pos.z)
      if (d >= minD && d <= maxD) return [r, c] as const
    }
  }
  throw new Error('no passable cell in range band')
}

/** First passable cell in a row within a column band. */
function passableCellInRowBand(pf: AStarPathfinder, row: number, cMin: number, cMax: number) {
  for (let c = cMin; c <= cMax; c++) {
    if (pf.grid[row][c]) return [row, c] as const
  }
  throw new Error('no passable cell in row band')
}

describe('AggroLogic (#66) — pure rule', () => {
  const unit = (over: Partial<AggroSubject> = {}): AggroSubject =>
    ({ id: 's', type: 'unit', faction: 'player_1', action: 'idle', hp: 100, ...over })
  const foe = (over: Partial<AggroSubject> = {}): AggroSubject =>
    ({ id: 'a', type: 'unit', faction: 'neutral_ai', hp: 100, ...over })

  it('an idle warrior retaliates, a gatherer flees', () => {
    expect(decideAggro(unit(), foe(), GATHERERS)).toEqual({ kind: 'retaliate', targetId: 'a' })
    expect(decideAggro(unit({ unitType: 'worker' }), foe(), GATHERERS)).toEqual({ kind: 'flee' })
    expect(decideAggro(unit({ unitType: 'worker', action: 'gathering' }), foe(), GATHERERS)).toEqual({ kind: 'flee' })
  })

  it('busy units keep their course', () => {
    expect(decideAggro(unit({ action: 'attacking', targetId: 'other' }), foe(), GATHERERS)).toEqual({ kind: 'none' })
    expect(decideAggro(unit({ action: 'returning' }), foe(), GATHERERS)).toEqual({ kind: 'none' })
    expect(decideAggro(unit({ targetId: 'chase' }), foe(), GATHERERS)).toEqual({ kind: 'none' })
    // an explicit move order wins…
    expect(decideAggro(unit({ action: 'moving', noAutoGather: true }), foe(), GATHERERS)).toEqual({ kind: 'none' })
    // …but auto-gather transit is passive: gatherers flee, warriors fight back
    expect(decideAggro(unit({ action: 'moving', unitType: 'worker' }), foe(), GATHERERS)).toEqual({ kind: 'flee' })
    expect(decideAggro(unit({ action: 'moving' }), foe(), GATHERERS)).toEqual({ kind: 'retaliate', targetId: 'a' })
  })

  it('dead things and allies do not react', () => {
    expect(decideAggro(undefined, foe(), GATHERERS)).toEqual({ kind: 'none' })
    expect(decideAggro(unit(), undefined, GATHERERS)).toEqual({ kind: 'none' })
    expect(decideAggro(unit({ hp: 0 }), foe(), GATHERERS)).toEqual({ kind: 'none' }) // this hit killed it
    expect(decideAggro(unit({ dying: true }), foe(), GATHERERS)).toEqual({ kind: 'none' })
    expect(decideAggro(unit(), foe({ hp: 0 }), GATHERERS)).toEqual({ kind: 'none' }) // threat gone
    expect(decideAggro(unit(), foe({ dying: true }), GATHERERS)).toEqual({ kind: 'none' })
    expect(decideAggro(unit(), foe({ faction: 'player_1' }), GATHERERS)).toEqual({ kind: 'none' }) // #12
    expect(decideAggro({ ...unit(), type: 'building' }, foe(), GATHERERS)).toEqual({ kind: 'none' })
  })
})

describe('Aggro wired into the sim (#66)', () => {
  it('an attacked warrior fights back', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6601 })
    const pf = store.getState().pathfinder
    const [r1, c1, r2, c2] = adjacentPassablePair(pf)
    const victim = store.getState().addUnit({
      unitType: 'warrior', faction: 'player_1', position: cellCenter(pf, r1, c1), hp: 100000, maxHp: 100000,
    })
    const attacker = store.getState().addUnit({
      unitType: 'warrior', faction: 'neutral_ai', position: cellCenter(pf, r2, c2), hp: 100000, maxHp: 100000,
    })
    expect(store.getState().attackUnit(attacker, victim)).toBe(true)

    simulate(store, 0.2) // first hit lands → aggro fires
    const v = store.getState().entitiesById.get(victim) as Unit
    expect(v.action).toBe('attacking')
    expect(v.targetId).toBe(attacker)

    simulate(store, 3) // the duel continues
    const a = store.getState().entitiesById.get(attacker) as Unit
    expect(a.hp, 'the victim must deal damage back').toBeLessThan(a.maxHp)
  })

  it('a gathered worker flees to base instead of standing dead', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6602 })
    const pf = store.getState().pathfinder
    const state = store.getState()

    // #79: nodes now scale with the map and some sit right beside the TC —
    // a flee from there is over before the assertion samples (the worker is
    // home again and the auto-gather pass re-assigns it). Take the nearest
    // node FAR ENOUGH from the base that the flight is still in progress
    // after the first hit — the original contract of this test.
    const playerTc = ([...state.entitiesById.values()].filter(
      (e) => e.type === 'building',
    ) as Building[]).find(
      (b) => b.buildingType === 'towncenter' && b.faction === 'player_1',
    )!
    const distToTc = (n: { position: { x: number; z: number } }) =>
      Math.hypot(n.position.x - playerTc.position.x, n.position.z - playerTc.position.z)
    const node = [...state.entitiesById.values()]
      .filter((e) => e.type === 'resource_node' && distToTc(e) >= 8)
      .sort((a, b) => distToTc(a) - distToTc(b))[0]!
    expect(node, 'seed 6602: map has a node far enough from the base to flee from').toBeDefined()
    const nodeCell = pf.toGrid(node.position)!
    // Worker stands on a passable cell next to the node and harvests it.
    let workerCell: [number, number] | null = null
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const [r, c] = [nodeCell[0] + dr, nodeCell[1] + dc]
      if (pf.grid[r]?.[c]) { workerCell = [r, c]; break }
    }
    expect(workerCell, 'node has no passable neighbour').not.toBeNull()
    const worker = state.addUnit({
      unitType: 'worker', faction: 'player_1', position: cellCenter(pf, workerCell![0], workerCell![1]),
      hp: 100000, maxHp: 100000,
    })
    state.moveUnit(worker, node.position, node.id)
    simulate(store, 2) // arrive + start gathering
    expect((store.getState().entitiesById.get(worker) as Unit).action).toBe('gathering')

    // An enemy warrior shows up next to the worker and swings.
    const [ar, ac] = passableCellInRange(pf, cellCenter(pf, workerCell![0], workerCell![1]), 0.9, 1.45)
    const attacker = store.getState().addUnit({
      unitType: 'warrior', faction: 'neutral_ai', position: cellCenter(pf, ar, ac), hp: 100000, maxHp: 100000,
    })
    store.getState().attackUnit(attacker, worker)
    simulate(store, 0.2) // first hit → aggro

    const w = store.getState().entitiesById.get(worker) as Unit
    expect(w.action, 'worker must flee, not stand and die').not.toBe('idle')
    expect(w.action).toBe('returning')
    expect(w.targetNodeId, 'fleeing worker must not walk back to the node').toBeUndefined()
    // The flee target is the nearest home base (TC preferred).
    const base = findBaseFor('player_1', store.getState().entitiesById)!
    const dToBase = Math.hypot(w.target!.x - base.position.x, w.target!.z - base.position.z)
    expect(dToBase, 'worker must run toward its base').toBeLessThanOrEqual(1.6)
  })

  it('arrow hits aggro too: a worker shot by an archer flees', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6603 })
    const pf = store.getState().pathfinder
    const [r, c] = passableCellInRowBand(pf, 25, 5, 40)
    const worker = store.getState().addUnit({
      unitType: 'worker', faction: 'player_1', position: cellCenter(pf, r, c), hp: 100000, maxHp: 100000,
    })
    // Archer within its 4.0 range but out of the worker's world.
    const [ar, ac] = passableCellInRange(pf, cellCenter(pf, r, c), 2.5, 3.9)
    const archer = store.getState().addUnit({
      unitType: 'archer', faction: 'neutral_ai', position: cellCenter(pf, ar, ac), hp: 100000, maxHp: 100000,
    })
    store.getState().attackUnit(archer, worker)
    simulate(store, 1) // shot launches, flies, lands → aggro on impact

    const w = store.getState().entitiesById.get(worker) as Unit
    expect(w.action, 'projectile hits must aggro too').toBe('returning')
    expect(w.targetNodeId).toBeUndefined()
  })

  it('AI units retaliate too (symmetry)', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6604 })
    const pf = store.getState().pathfinder
    const [r1, c1, r2, c2] = adjacentPassablePair(pf)
    const aiWarrior = store.getState().addUnit({
      unitType: 'warrior', faction: 'neutral_ai', position: cellCenter(pf, r1, c1), hp: 100000, maxHp: 100000,
    })
    const playerWarrior = store.getState().addUnit({
      unitType: 'warrior', faction: 'player_1', position: cellCenter(pf, r2, c2), hp: 100000, maxHp: 100000,
    })
    store.getState().attackUnit(playerWarrior, aiWarrior)
    simulate(store, 0.2)

    const ai = store.getState().entitiesById.get(aiWarrior) as Unit
    expect(ai.action).toBe('attacking')
    expect(ai.targetId).toBe(playerWarrior)
  })

  it('an explicit move order is not broken by aggro', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6606 })
    const pf = store.getState().pathfinder
    const [r1, c1, r2, c2] = adjacentPassablePair(pf)
    const mover = store.getState().addUnit({
      unitType: 'warrior', faction: 'player_1', position: cellCenter(pf, r1, c1), hp: 100000, maxHp: 100000,
    })
    // Explicit ground move (no node → noAutoGather): the order must win.
    const [tr, tc] = passableCellInRowBand(pf, r1, c1 + 8, c1 + 15)
    store.getState().moveUnit(mover, cellCenter(pf, tr, tc))
    const attacker = store.getState().addUnit({
      unitType: 'warrior', faction: 'neutral_ai', position: cellCenter(pf, r2, c2), hp: 100000, maxHp: 100000,
    })
    store.getState().attackUnit(attacker, mover)
    simulate(store, 0.3) // hit lands mid-move

    const m = store.getState().entitiesById.get(mover) as Unit
    expect(m.action, 'explicit move orders are not broken by aggro').toBe('moving')
    expect(m.targetId).toBeUndefined()
  })

  it('sim-harness scenario: a wave against an idle army gets fought back', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6605 })
    const pf = store.getState().pathfinder
    const pairs = adjacentPassablePairs(pf, 4)

    const players: string[] = []
    const enemies: string[] = []
    for (const [r1, c1, r2, c2] of pairs) {
      players.push(store.getState().addUnit({
        unitType: 'warrior', faction: 'player_1', position: cellCenter(pf, r1, c1), hp: 100000, maxHp: 100000,
      }))
      enemies.push(store.getState().addUnit({
        unitType: 'warrior', faction: 'neutral_ai', position: cellCenter(pf, r2, c2), hp: 100000, maxHp: 100000,
      }))
    }
    // The wave: every enemy warrior attacks an idle player warrior.
    for (let i = 0; i < 4; i++) expect(store.getState().attackUnit(enemies[i], players[i])).toBe(true)

    simulate(store, 20)

    // Effect (acceptance): the idle army did NOT stand and die — every
    // survivor is engaged with its attacker, and the wave took return fire.
    const enemySet = new Set(enemies)
    for (const id of players) {
      const u = store.getState().entitiesById.get(id) as Unit | undefined
      if (!u || u.dying) continue
      expect(u.targetId, 'idle army member stood and died').toBeTruthy()
      expect(enemySet.has(u.targetId!), 'retaliation must target the attacker').toBe(true)
    }
    const hpSum = enemies.reduce((s, id) => s + ((store.getState().entitiesById.get(id) as Unit)?.hp ?? 0), 0)
    expect(hpSum, 'the wave must take return damage').toBeLessThan(4 * 100000 - 100)
  })
})