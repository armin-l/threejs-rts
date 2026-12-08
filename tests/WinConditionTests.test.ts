// ============================================================
// Issue #16 — Win-Condition: Draw/Tiebreak + Zeitlimit-Option
//
// Before: with several surviving opponents the loser's winner was
// arbitrarily `opponents[0]`; no time limit existed and a draw was
// impossible. These tests pin the deterministic tiebreak
// (buildings -> units -> resources -> draw) and the optional
// time limit (score win at the limit, draw on ties), including a
// fake-clock store integration via the sim harness (#40/#41).
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { WinConditionSystem } from '../src/systems/WinConditionSystem'
import { createGameStore } from '../src/store/gameStore'
import type { BaseEntity, Building, Unit, FactionValue } from '../src/types'
import { seedSimWorld, simulate } from './helpers/simClock'

function makeBuilding(
  id: string,
  pos: { x: number; y: number; z: number },
  faction: FactionValue,
  buildingType = 'barracks',
): Building {
  return {
    id, type: 'building', buildingType, faction,
    hp: 100, maxHp: 100, productionQueue: [], researchProgress: {},
    position: { ...pos },
  }
}

function makeUnit(id: string, pos: { x: number; y: number; z: number }, faction: FactionValue): Unit {
  return {
    id, type: 'unit', unitType: 'warrior', faction,
    action: 'idle', inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 1, hp: 100, maxHp: 100,
    position: { ...pos },
  }
}

const F3: FactionValue[] = ['player_1', 'player_2', 'neutral_ai']

describe('WinConditionSystem deterministic tiebreak (#16)', () => {
  let win: WinConditionSystem
  let entities: Map<string, BaseEntity>

  beforeEach(() => {
    win = new WinConditionSystem()
    entities = new Map()
  })

  it('picks the strongest opponent by buildings, not opponents[0]', () => {
    // player_1 lost its town center; player_2 and neutral_ai survive.
    // opponents[0] would be player_2 — the tiebreak must pick neutral_ai (2 > 1).
    win.markTownCenterOwned('player_1')
    entities.set('p2a', makeBuilding('p2a', { x: 30, y: 0, z: 30 }, 'player_2'))
    entities.set('aia', makeBuilding('aia', { x: 36, y: 0, z: 36 }, 'neutral_ai'))
    entities.set('aib', makeBuilding('aib', { x: 37, y: 0, z: 36 }, 'neutral_ai'))
    expect(win.evaluate(entities, F3)).toEqual({
      winner: 'neutral_ai',
      reason: 'town_center_destroyed',
    })
  })

  it('falls back to unit count when buildings tie', () => {
    win.markTownCenterOwned('player_1')
    entities.set('p2a', makeBuilding('p2a', { x: 30, y: 0, z: 30 }, 'player_2'))
    entities.set('p2b', makeBuilding('p2b', { x: 31, y: 0, z: 30 }, 'player_2'))
    entities.set('aia', makeBuilding('aia', { x: 36, y: 0, z: 36 }, 'neutral_ai'))
    entities.set('aib', makeBuilding('aib', { x: 37, y: 0, z: 36 }, 'neutral_ai'))
    entities.set('au1', makeUnit('au1', { x: 35, y: 0, z: 35 }, 'neutral_ai'))
    entities.set('au2', makeUnit('au2', { x: 35, y: 0, z: 37 }, 'neutral_ai'))
    entities.set('au3', makeUnit('au3', { x: 37, y: 0, z: 35 }, 'neutral_ai'))
    expect(win.evaluate(entities, F3).winner).toBe('neutral_ai')
  })

  it('falls back to injected resources when buildings and units tie', () => {
    win.markTownCenterOwned('player_1')
    entities.set('p2a', makeBuilding('p2a', { x: 30, y: 0, z: 30 }, 'player_2'))
    entities.set('aia', makeBuilding('aia', { x: 36, y: 0, z: 36 }, 'neutral_ai'))
    const res = { player_1: 0, player_2: 10, neutral_ai: 50 }
    expect(win.evaluate(entities, F3, { resourcesByFaction: res }).winner).toBe('neutral_ai')
  })

  it('returns draw when opponents are fully tied', () => {
    win.markTownCenterOwned('player_1')
    entities.set('p2a', makeBuilding('p2a', { x: 30, y: 0, z: 30 }, 'player_2'))
    entities.set('aia', makeBuilding('aia', { x: 36, y: 0, z: 36 }, 'neutral_ai'))
    expect(win.evaluate(entities, F3)).toEqual({
      winner: 'draw',
      reason: 'town_center_destroyed',
    })
  })

  it('single opponent still wins outright (regression)', () => {
    win.markTownCenterOwned('player_1')
    entities.set('p1b', makeBuilding('p1b', { x: 16, y: 0, z: 16 }, 'player_1'))
    entities.set('ai', makeBuilding('ai', { x: 36, y: 0, z: 36 }, 'neutral_ai'))
    expect(win.evaluate(entities)).toEqual({
      winner: 'neutral_ai',
      reason: 'town_center_destroyed',
    })
  })
})

describe('WinConditionSystem time limit (#16)', () => {
  it('no winner before the limit', () => {
    const win = new WinConditionSystem({ timeLimitSeconds: 100 })
    const entities: Map<string, BaseEntity> = new Map([
      ['p1', makeBuilding('p1', { x: 16, y: 0, z: 16 }, 'player_1')],
      ['ai', makeBuilding('ai', { x: 36, y: 0, z: 36 }, 'neutral_ai')],
    ])
    expect(win.evaluate(entities, undefined, { elapsedSeconds: 99 }).winner).toBeNull()
  })

  it('stronger faction wins at the limit', () => {
    const win = new WinConditionSystem({ timeLimitSeconds: 100 })
    const entities: Map<string, BaseEntity> = new Map([
      ['p1', makeBuilding('p1', { x: 16, y: 0, z: 16 }, 'player_1')],
      ['p1b', makeBuilding('p1b', { x: 17, y: 0, z: 16 }, 'player_1')],
      ['ai', makeBuilding('ai', { x: 36, y: 0, z: 36 }, 'neutral_ai')],
    ])
    expect(win.evaluate(entities, undefined, { elapsedSeconds: 100 })).toEqual({
      winner: 'player_1',
      reason: 'time_limit',
    })
  })

  it('draw at the limit when scores tie', () => {
    const win = new WinConditionSystem({ timeLimitSeconds: 100 })
    const entities: Map<string, BaseEntity> = new Map([
      ['p1', makeBuilding('p1', { x: 16, y: 0, z: 16 }, 'player_1')],
      ['ai', makeBuilding('ai', { x: 36, y: 0, z: 36 }, 'neutral_ai')],
    ])
    expect(win.evaluate(entities, undefined, { elapsedSeconds: 120 })).toEqual({
      winner: 'draw',
      reason: 'time_limit',
    })
  })
})

describe('store time-limit integration — fake clock (#16)', () => {
  it('match ends with reason time_limit once game time runs out', () => {
    const store = createGameStore(undefined, { timeLimitSeconds: 30 })
    seedSimWorld(store)
    simulate(store, 35)
    const s = store.getState()
    // seedSimWorld: player_1 has TC + barracks (2 buildings, 2 units),
    // neutral_ai only a TC (1 building) — and the normal AI does not expand
    // before its 60 s interval, so player_1 leads on buildings.
    expect(s.phaseConfig.phase).toBe('gameover')
    expect(s.phaseConfig.reason).toBe('time_limit')
    expect(s.phaseConfig.winner).toBe('player_1')
  })

  it('match still running before the limit', () => {
    const store = createGameStore(undefined, { timeLimitSeconds: 60 })
    seedSimWorld(store)
    simulate(store, 30)
    expect(store.getState().phaseConfig.phase).toBe('playing')
  })
})