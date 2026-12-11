// ============================================================
// Issue #68 — unit stacking / soft separation:
//  1. pure rule matrix for separateUnits (SeparationSystem.ts):
//     overlap resolves, far units untouched, exact overlaps are
//     deterministic, attacking/dying are excluded, pushes are
//     symmetric, border-straddling pairs are caught
//  2. sim invariant: a group ordered to one point settles with
//     every pair separated and spanning more than one cell
//  3. gatherers spreading around a node stay within gather range
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { separateUnits, MIN_UNIT_SEPARATION, type SeparableUnit } from '../src/systems/SeparationSystem'
import { GATHER_RADIUS } from '../src/store/state'
import type { AStarPathfinder } from '../src/systems/AStarPathfinder'
import type { Building, Unit } from '../src/types'
import { simulate } from './helpers/simClock'

const cellCenter = (pf: AStarPathfinder, r: number, c: number) => ({
  x: c * pf.cellSize + pf.cellSize / 2,
  y: 0,
  z: r * pf.cellSize + pf.cellSize / 2,
})

const mkUnit = (id: string, x: number, z: number, over: Partial<SeparableUnit> = {}): SeparableUnit => ({
  id,
  position: { x, y: 0, z },
  action: 'idle',
  ...over,
})

const dist = (a: SeparableUnit, b: SeparableUnit) =>
  Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)

/** Run the pure pass until the pair reaches equilibrium (or bail out). */
function settle(units: SeparableUnit[], passes = 200, dt = 0.1): void {
  for (let i = 0; i < passes; i++) separateUnits(units, 1, dt)
}

describe('SeparationSystem (#68) — pure rule', () => {
  it('an overlapping pair separates to at least MIN_UNIT_SEPARATION', () => {
    const a = mkUnit('a', 0, 0)
    const b = mkUnit('b', 0.1, 0)
    settle([a, b])
    expect(dist(a, b)).toBeGreaterThanOrEqual(MIN_UNIT_SEPARATION - 1e-9)
  })

  it('an exact overlap resolves along a stable, deterministic direction', () => {
    const run = () => {
      const a = mkUnit('a', 5, 5)
      const b = mkUnit('b', 5, 5)
      settle([a, b])
      return { a: { ...a.position }, b: { ...b.position } }
    }
    const r1 = run()
    const r2 = run()
    expect(r1).toEqual(r2) // deterministic: same ids → same outcome
    expect(Math.hypot(r1.a.x - r1.b.x, r1.a.z - r1.b.z)).toBeGreaterThan(0)
    expect(Math.hypot(r1.a.x - r1.b.x, r1.a.z - r1.b.z)).toBeGreaterThanOrEqual(MIN_UNIT_SEPARATION - 1e-9)
  })

  it('units farther apart than MIN_UNIT_SEPARATION are never touched', () => {
    const a = mkUnit('a', 0, 0)
    const b = mkUnit('b', 5, 0)
    const before = { ...b.position }
    separateUnits([a, b], 1, 0.1)
    expect(a.position).toEqual({ x: 0, y: 0, z: 0 })
    expect(b.position).toEqual(before)
  })

  it('attacking and dying units are excluded from the push', () => {
    const fighter = mkUnit('f', 0, 0, { action: 'attacking' })
    const corpse = mkUnit('c', 0.05, 0, { dying: true })
    const idle = mkUnit('i', 0.1, 0)
    const fBefore = { ...fighter.position }
    const cBefore = { ...corpse.position }
    separateUnits([fighter, corpse, idle], 1, 0.1)
    expect(fighter.position).toEqual(fBefore) // combat owns the fighter
    expect(corpse.position).toEqual(cBefore) // corpses never shove the living
    // the idle unit still separates from the other idle unit if any —
    // here it only had attacking/dying neighbours, so it stays put too
    expect(idle.position).toEqual({ x: 0.1, y: 0, z: 0 })
  })

  it('pushes are symmetric: equal magnitude, opposite directions', () => {
    const a = mkUnit('a', 0, 0)
    const b = mkUnit('b', 0.2, 0)
    separateUnits([a, b], 1, 0.1)
    const dax = a.position.x - 0
    const dax2 = b.position.x - 0.2
    expect(dax).toBeLessThan(0) // a pushed away from b
    expect(dax2).toBeGreaterThan(0) // b pushed away from a
    expect(Math.abs(dax)).toBeCloseTo(Math.abs(dax2), 10)
    expect(a.position.z).toBe(0)
    expect(b.position.z).toBe(0)
  })

  it('pairs straddling a cell border are caught (3×3 bucket scan)', () => {
    const a = mkUnit('a', 0.95, 0.5) // cell 0
    const b = mkUnit('b', 1.05, 0.5) // cell 1 — 0.1 apart across the border
    settle([a, b])
    expect(dist(a, b)).toBeGreaterThanOrEqual(MIN_UNIT_SEPARATION - 1e-9)
  })
})

describe('SeparationSystem (#68) — sim invariants', () => {
  it('a group ordered to one point settles separated and spans >1 cell', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6801 })
    const state = store.getState()
    const pf = state.pathfinder

    // A passable start cell and a passable target ~6 cells away, both
    // away from the TC footprint (buildings block cells).
    const playerTc = ([...state.entitiesById.values()].filter(
      (e) => e.type === 'building',
    ) as Building[]).find(
      (b) => b.buildingType === 'towncenter' && b.faction === 'player_1',
    )!
    const far = (p: { x: number; z: number }) =>
      Math.hypot(p.x - playerTc.position.x, p.z - playerTc.position.z)
    let start: [number, number] | null = null
    let target: [number, number] | null = null
    for (let r = 2; r < pf.grid.length - 2 && !(start && target); r++) {
      for (let c = 2; c < pf.grid[0].length - 2; c++) {
        if (!pf.grid[r][c]) continue
        const p = cellCenter(pf, r, c)
        if (far(p) < 10) continue
        if (!start) { start = [r, c]; continue }
        if (Math.hypot(p.x - cellCenter(pf, start[0], start[1]).x, p.z - cellCenter(pf, start[0], start[1]).z) >= 5) {
          target = [r, c]
          break
        }
      }
    }
    expect(start, 'map has a passable cell away from the base').not.toBeNull()
    expect(target, 'map has a passable cell ≥5 away from the start').not.toBeNull()

    // The stacking case: six units spawned on the exact same point, all
    // ordered to the exact same destination.
    const startP = cellCenter(pf, start![0], start![1])
    const targetP = cellCenter(pf, target![0], target![1])
    const ids: string[] = []
    for (let i = 0; i < 6; i++) {
      ids.push(
        state.addUnit({
          unitType: 'warrior', faction: 'player_1', position: { ...startP },
          hp: 100000, maxHp: 100000,
        }),
      )
    }
    for (const id of ids) state.moveUnit(id, { ...targetP })

    simulate(store, 12) // walk there + settle

    const units = ids.map((id) => store.getState().entitiesById.get(id) as Unit)
    // Invariant 1: no two units closer than the separation minimum.
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const d = Math.hypot(
          units[i].position.x - units[j].position.x,
          units[i].position.z - units[j].position.z,
        )
        expect(d, `units ${i}/${j} must not stack`).toBeGreaterThanOrEqual(MIN_UNIT_SEPARATION - 0.05)
      }
    }
    // Invariant 2: they actually spread — 6 points at ≥0.75 spacing cannot
    // fit in one cell (max 4 corner-ish points), so ≥2 cells is structural.
    const cells = new Set(units.map((u) => `${Math.floor(u.position.x)}_${Math.floor(u.position.z)}`))
    expect(cells.size, 'the group must fan out over more than one cell').toBeGreaterThanOrEqual(2)
  })

  it('gatherers spreading around a node stay within gather range', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6802 })
    const state = store.getState()
    const pf = state.pathfinder

    const playerTc = ([...state.entitiesById.values()].filter(
      (e) => e.type === 'building',
    ) as Building[]).find(
      (b) => b.buildingType === 'towncenter' && b.faction === 'player_1',
    )!
    // A node far enough from the base that the walk is measurable.
    const node = [...state.entitiesById.values()]
      .filter((e) => e.type === 'resource_node')
      .map((e) => e as { position: { x: number; y: number; z: number }; id: string })
      .filter((n) => Math.hypot(n.position.x - playerTc.position.x, n.position.z - playerTc.position.z) >= 8)
      .sort(
        (a, b) =>
          Math.hypot(a.position.x - playerTc.position.x, a.position.z - playerTc.position.z) -
          Math.hypot(b.position.x - playerTc.position.x, b.position.z - playerTc.position.z),
      )[0]!
    expect(node, 'seed 6802: map has a node far enough from the base').toBeDefined()

    // Four workers spawned on the SAME cell next to the node — the exact
    // stacking case the issue reports. Explicit gather orders on the same
    // node so the spread happens around ONE node (auto-gather would
    // legitimately split them onto different nearby nodes once separation
    // has nudged them apart — nearest-node wins, DEC-011).
    const nodeCell = pf.toGrid(node.position)!
    let cell: [number, number] | null = null
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] as const) {
      if (pf.grid[nodeCell[0] + dr]?.[nodeCell[1] + dc]) { cell = [nodeCell[0] + dr, nodeCell[1] + dc]; break }
    }
    expect(cell, 'node has a passable neighbour').not.toBeNull()
    const startP = cellCenter(pf, cell![0], cell![1])
    const ids: string[] = []
    for (let i = 0; i < 4; i++) {
      ids.push(
        state.addUnit({
          unitType: 'worker', faction: 'player_1', position: { ...startP },
          hp: 100000, maxHp: 100000,
        }),
      )
    }
    for (const id of ids) state.moveUnit(id, { ...node.position }, node.id)

    simulate(store, 8) // walk over + gather + settle (inventory stays < cap)

    const units = ids.map((id) => store.getState().entitiesById.get(id) as Unit)
    for (const u of units) {
      expect(u.action, 'workers must be harvesting, not stuck idle').toBe('gathering')
      const dNode = Math.hypot(u.position.x - node.position.x, u.position.z - node.position.z)
      expect(dNode, 'spread gatherers must stay within gather range').toBeLessThanOrEqual(GATHER_RADIUS + 0.6)
    }
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const d = Math.hypot(
          units[i].position.x - units[j].position.x,
          units[i].position.z - units[j].position.z,
        )
        expect(d, `gatherers ${i}/${j} must not stack on the node`).toBeGreaterThanOrEqual(MIN_UNIT_SEPARATION - 0.05)
      }
    }
  })
})