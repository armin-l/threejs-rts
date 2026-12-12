// ============================================================
// Issue #71 — Zeitlimit-Option im Hauptmenü + HUD-Match-Uhr und
// Einheiten-/Gebäudezähler pro Fraktion.
//
// Before: `timeLimitSeconds` was only reachable via StoreOptions
// (test harness) — players could never pick a limit, and the HUD
// showed wood/gold only, so neither the match clock nor the
// tiebreak criteria (#16: Gebäude → Einheiten → Ressourcen) were
// visible during a match.
//
// Coverage: WinConditionSystem setTimeLimit/getTimeLimit; the menu →
// startMatch plumbing (the choice reaches the system and ends the
// match at the limit, null clears it, an absent option keeps the
// harness limit, restarts keep the choice); and the HUD rendering
// (clock counting up without / down with a limit, zero clamp,
// per-faction counters, #18 resource counters not regressed).
// ============================================================

import { describe, expect, it, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import { createGameStore, gameStore } from '../src/store/gameStore'
import { WinConditionSystem } from '../src/systems/WinConditionSystem'
import { MainMenu } from '../src/components/MainMenu'
import { HUDOverlaySimple } from '../src/components/HUDOverlay'
import { simulate } from './helpers/simClock'
import type { BaseEntity, Building, FactionValue, Unit } from '../src/types'

function makeBuilding(
  id: string,
  pos: { x: number; y: number; z: number },
  faction: FactionValue,
): Building {
  return {
    id, type: 'building', buildingType: 'barracks', faction,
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

describe('WinConditionSystem time-limit accessors (#71)', () => {
  it('starts unlimited and can be armed/disarmed via setTimeLimit', () => {
    const win = new WinConditionSystem()
    expect(win.getTimeLimitSeconds()).toBeUndefined()

    const entities = new Map<string, BaseEntity>([
      ['p1', makeBuilding('p1', { x: 4, y: 0, z: 4 }, 'player_1')],
      ['ai', makeBuilding('ai', { x: 30, y: 0, z: 30 }, 'neutral_ai')],
    ])
    expect(win.evaluate(entities, undefined, { elapsedSeconds: 9999 }).winner).toBeNull()

    win.setTimeLimit(100)
    expect(win.getTimeLimitSeconds()).toBe(100)
    // Same semantics as the #16 block: fires at elapsed >= limit, tie → draw.
    expect(win.evaluate(entities, undefined, { elapsedSeconds: 99 }).winner).toBeNull()
    expect(win.evaluate(entities, undefined, { elapsedSeconds: 100 })).toEqual({
      winner: 'draw',
      reason: 'time_limit',
    })

    win.setTimeLimit(undefined)
    expect(win.evaluate(entities, undefined, { elapsedSeconds: 9999 }).winner).toBeNull()
  })
})

describe('main-menu time limit → startMatch plumbing (#71)', () => {
  it('startMatch({ timeLimitSeconds }) ends the match at the limit', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ timeLimitSeconds: 30 })
    expect(store.getState().timeLimitSeconds).toBe(30)
    // startMatch() already re-seeded the world (resetMatch → seedWorld) —
    // same balance as the #16 harness tests: player_1 leads on buildings.
    simulate(store, 35)
    const s = store.getState()
    expect(s.phaseConfig.phase).toBe('gameover')
    expect(s.phaseConfig.reason).toBe('time_limit')
    expect(s.phaseConfig.winner).toBe('player_1')
  })

  it('timeLimitSeconds: null clears a harness-configured limit', () => {
    const store = createGameStore(undefined, { timeLimitSeconds: 30 })
    store.getState().startMatch({ timeLimitSeconds: null })
    expect(store.getState().timeLimitSeconds).toBeUndefined()
    simulate(store, 35)
    // No limit → the match keeps running (cf. the #16 "match still running
    // before the limit" test — nothing else ends the match this fast).
    expect(store.getState().phaseConfig.phase).toBe('playing')
  })

  it('an absent option keeps the store-configured limit', () => {
    const store = createGameStore(undefined, { timeLimitSeconds: 30 })
    store.getState().startMatch({ seed: 5 })
    expect(store.getState().timeLimitSeconds).toBe(30)
  })

  it('resetMatch keeps the menu-chosen limit (restart semantics)', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ timeLimitSeconds: 600 })
    store.getState().resetMatch()
    expect(store.getState().timeLimitSeconds).toBe(600)
    expect(store.getState().phaseConfig.phase).toBe('playing')
  })
})

describe('HUD match clock + faction counters (#71)', () => {
  beforeEach(() => {
    cleanup()
    gameStore.setState({
      matchElapsedSeconds: 0,
      timeLimitSeconds: undefined,
      entitiesById: new Map(),
      entityVersion: 0,
      playerResources: { wood: 0, gold: 0 },
    })
  })

  it('counts UP the elapsed time while no limit is set', () => {
    render(<HUDOverlaySimple wood={120} gold={45} />)
    expect(screen.getByTestId('hud-clock').textContent).toContain('00:00')
    act(() => { gameStore.setState({ matchElapsedSeconds: 254 }) })
    expect(screen.getByTestId('hud-clock').textContent).toContain('04:14')
  })

  it('counts DOWN the remaining time once a limit is set', () => {
    render(<HUDOverlaySimple wood={0} gold={0} />)
    act(() => { gameStore.setState({ matchElapsedSeconds: 254, timeLimitSeconds: 600 }) })
    expect(screen.getByTestId('hud-clock').textContent).toContain('05:46')
    // Past the limit the clock clamps at zero (the match ends there anyway).
    act(() => { gameStore.setState({ matchElapsedSeconds: 640 }) })
    expect(screen.getByTestId('hud-clock').textContent).toContain('00:00')
  })

  it('shows per-faction unit and building counts', () => {
    const entities = new Map<string, BaseEntity>([
      ['u1', makeUnit('u1', { x: 4, y: 0, z: 4 }, 'player_1')],
      ['u2', makeUnit('u2', { x: 5, y: 0, z: 5 }, 'player_1')],
      ['u3', makeUnit('u3', { x: 30, y: 0, z: 30 }, 'neutral_ai')],
      ['b1', makeBuilding('b1', { x: 4, y: 0, z: 6 }, 'player_1')],
    ])
    gameStore.setState({ entitiesById: entities, entityVersion: 1 })
    render(<HUDOverlaySimple wood={0} gold={0} />)
    expect(screen.getByTestId('hud-units-player_1').textContent).toContain('2')
    expect(screen.getByTestId('hud-buildings-player_1').textContent).toContain('1')
    expect(screen.getByTestId('hud-units-neutral_ai').textContent).toContain('1')
    // A faction without entities gets no chip at all.
    expect(screen.queryByTestId('hud-faction-player_2')).toBeNull()
  })

  it('keeps the #18 resource counters (no regression)', () => {
    render(<HUDOverlaySimple wood={120} gold={45} />)
    const overlay = document.getElementById('rts-hud-overlay')
    expect(overlay).not.toBeNull()
    expect(overlay!.textContent).toContain('120')
    expect(overlay!.textContent).toContain('45')
  })
})

describe('main menu — time-limit presets (#71)', () => {
  it('offers Aus/10/20/30 min, defaults to Aus, and the choice reaches startMatch', () => {
    render(<MainMenu />)
    // All four presets render; "Aus" is the default selection.
    screen.getByTestId('menu-timelimit-off')
    screen.getByTestId('menu-timelimit-600')
    screen.getByTestId('menu-timelimit-1200')
    screen.getByTestId('menu-timelimit-1800')
    expect(screen.getByTestId('menu-timelimit-off').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('menu-timelimit-600').getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByTestId('menu-timelimit-1200'))
    expect(screen.getByTestId('menu-timelimit-1200').getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByTestId('menu-start'))
    // The singleton store (what MainMenu drives) picked up the choice.
    expect(gameStore.getState().timeLimitSeconds).toBe(1200)
    expect(gameStore.getState().phaseConfig.phase).toBe('playing')
  })
})