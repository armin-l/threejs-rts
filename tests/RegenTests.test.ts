// ============================================================
// Issue #65 — idle HP regeneration:
//  1. pure eligibility matrix (RegenLogic.ts)
//  2. a damaged idle unit heals over time (store + fake clock)
//  3. healing caps at maxHp
//  4. non-idle units keep their HP
//  5. symmetry: AI units heal too (the rule is faction-agnostic)
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import {
  isRegenEligible,
  regenHealAmount,
  REGEN_HP_PER_SECOND,
  type RegenSubject,
} from '../src/systems/RegenLogic'
import type { AStarPathfinder } from '../src/systems/AStarPathfinder'
import type { Building, Unit } from '../src/types'
import { simulate, type GameStore } from './helpers/simClock'

const cellCenter = (pf: AStarPathfinder, r: number, c: number) => ({
  x: c * pf.cellSize + pf.cellSize / 2,
  y: 0,
  z: r * pf.cellSize + pf.cellSize / 2,
})

/**
 * Passable cell as far as possible from every building — the test unit
 * must not be within reach of any base or AI activity, so regen is the
 * only thing that happens to it during the simulated window.
 */
function secludedPassableCell(pf: AStarPathfinder, buildings: Building[]) {
  let best: { x: number; y: number; z: number } | null = null
  let bestD = -1
  for (let r = 0; r < pf.grid.length; r++) {
    for (let c = 0; c < pf.grid[0].length; c++) {
      if (!pf.grid[r][c]) continue
      const p = cellCenter(pf, r, c)
      let d = Infinity
      for (const b of buildings) d = Math.min(d, Math.hypot(b.position.x - p.x, b.position.z - p.z))
      if (d > bestD) { bestD = d; best = p }
    }
  }
  if (!best) throw new Error('no passable cell found')
  return best
}

function buildingsOf(store: GameStore): Building[] {
  return [...store.getState().entitiesById.values()].filter((e) => e.type === 'building') as Building[]
}

describe('RegenLogic (#65) — pure rule', () => {
  const subject = (over: Partial<RegenSubject> = {}): RegenSubject =>
    ({ action: 'idle', hp: 50, maxHp: 60, ...over })

  it('idle + damaged regenerates', () => {
    expect(isRegenEligible(subject())).toBe(true)
  })

  it('full HP does not regenerate', () => {
    expect(isRegenEligible(subject({ hp: 60 }))).toBe(false)
  })

  it('busy actions do not regenerate', () => {
    for (const action of ['moving', 'gathering', 'returning', 'attacking', 'building'] as const) {
      expect(isRegenEligible(subject({ action })), action).toBe(false)
    }
  })

  it('corpses never regenerate', () => {
    expect(isRegenEligible(subject({ dying: true }))).toBe(false)
  })

  it('heal amount is dt-scaled', () => {
    expect(regenHealAmount(0.1)).toBeCloseTo(REGEN_HP_PER_SECOND * 0.1)
    expect(regenHealAmount(0)).toBe(0)
  })
})

describe('Regen wired into the sim (#65)', () => {
  it('a damaged idle warrior regenerates toward full HP', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6501 })
    const st = store.getState()
    const pos = secludedPassableCell(st.pathfinder, buildingsOf(store))
    const id = st.addUnit({ unitType: 'warrior', faction: 'player_1', position: pos, hp: 30, maxHp: 60 })

    // default tickMs = 100 → dt = 0.1 s per tick → 2 s = 20 ticks = +2 HP
    simulate(store, 2)

    const u = store.getState().entitiesById.get(id) as Unit
    expect(u.hp).toBeCloseTo(32, 5)
    expect(u.action).toBe('idle') // nothing ever ordered it around
  })

  it('healing caps at maxHp', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6502 })
    const st = store.getState()
    const pos = secludedPassableCell(st.pathfinder, buildingsOf(store))
    const id = st.addUnit({ unitType: 'warrior', faction: 'player_1', position: pos, hp: 59.95, maxHp: 60 })

    simulate(store, 2)

    const u = store.getState().entitiesById.get(id) as Unit
    expect(u.hp).toBe(60) // heal() clamps — never above maxHp
  })

  it('a non-idle unit keeps its HP', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6503 })
    const st = store.getState()
    const pos = secludedPassableCell(st.pathfinder, buildingsOf(store))
    const id = st.addUnit({ unitType: 'warrior', faction: 'player_1', position: pos, hp: 30, maxHp: 60 })
    // 'moving' without a target and with an empty path: movementPhase
    // leaves the action untouched (advanceUnit no-ops, the arrival
    // branch needs a target) — the unit stays busy, so no regen.
    const u0 = store.getState().entitiesById.get(id) as Unit
    u0.action = 'moving'

    simulate(store, 2)

    const u = store.getState().entitiesById.get(id) as Unit
    expect(u.action).toBe('moving')
    expect(u.hp).toBe(30)
  })

  it('AI units regenerate symmetrically', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6504 })
    const st = store.getState()
    const pos = secludedPassableCell(st.pathfinder, buildingsOf(store))
    const id = st.addUnit({ unitType: 'worker', faction: 'neutral_ai', position: pos, hp: 30, maxHp: 60 })
    // Worker: no combat stats (aiPhase ignores it) and noAutoGather keeps
    // the #5 auto-gather pass from ordering it around — it stays idle.
    const u0 = store.getState().entitiesById.get(id) as Unit
    u0.noAutoGather = true

    simulate(store, 2)

    const u = store.getState().entitiesById.get(id) as Unit
    expect(u.hp).toBeCloseTo(32, 5)
  })
})