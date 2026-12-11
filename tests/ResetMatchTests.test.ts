// ============================================================
// Issue #18 — Game Over: resetMatch() restarts the match
//
// Before: seedWorld() only ran at module import in main.tsx, there
// was no way back from 'gameover' to a running match, and the
// per-system match memory (win-condition "ever had" sets, tech
// research, combat cooldowns, AI expansion timer) survived forever.
// These tests pin the store-level contract: resetMatch() rebuilds
// the seeded world, clears per-match state, resets system memory
// and keeps settings + map.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { seedWorld } from '../src/store/seedWorld'
import { simulate } from './helpers/simClock'
import type { Building, ResourceNode, Unit } from '../src/types'

type Store = ReturnType<typeof createGameStore>

/** Tick once (so both factions' "ever had buildings" memory is set),
 *  then destroy the whole AI base and tick again -> player victory. */
function forcePlayerVictory(store: Store): void {
  simulate(store, 1)
  const s = store.getState()
  for (const e of Array.from(s.entitiesById.values())) {
    if (e.faction === 'neutral_ai') s.takeDamage(e.id, 999_999)
  }
  simulate(store, 0.5)
  expect(store.getState().phaseConfig.phase).toBe('gameover')
}

function byType(store: Store, type: string) {
  return Array.from(store.getState().entitiesById.values()).filter((e) => e.type === type)
}

describe('resetMatch (#18)', () => {
  it('returns a finished match to playing with a freshly seeded world', () => {
    const store = createGameStore(undefined)
    seedWorld(store.getState())
    forcePlayerVictory(store)
    expect(store.getState().phaseConfig).toMatchObject({
      phase: 'gameover',
      winner: 'player_1',
      reason: 'enemy_buildings_destroyed',
    })

    store.getState().resetMatch()
    const s = store.getState()
    expect(s.phaseConfig.phase).toBe('playing')
    expect(s.phaseConfig.winner).toBeUndefined()

    // Seeded world is back: player TC + barracks, AI TC, 2 units and the
    // resource nodes (#79: node count scales with map area — no longer
    // the fixed pair of the old 2-node seeder).
    const buildings = byType(store, 'building') as Building[]
    const units = byType(store, 'unit') as Unit[]
    const nodes = byType(store, 'resource_node')
    expect(buildings.filter((b) => b.faction === 'player_1' && b.buildingType === 'towncenter')).toHaveLength(1)
    expect(buildings.filter((b) => b.faction === 'player_1')).toHaveLength(2)
    expect(buildings.filter((b) => b.faction === 'neutral_ai' && b.buildingType === 'towncenter').length).toBeGreaterThanOrEqual(1)
    expect(units).toHaveLength(2)
    expect(nodes.length).toBeGreaterThanOrEqual(2)
    // Both resource types present — the economy contract, whatever the count.
    expect(nodes.some((n) => (n as ResourceNode).resourceType === 'gold')).toBe(true)
    expect(nodes.some((n) => (n as ResourceNode).resourceType === 'wood')).toBe(true)

    // Per-match state is cleared.
    expect(s.playerResources).toEqual({ wood: 0, gold: 0 })
    expect(s.matchElapsedSeconds).toBe(0)
    expect(s.selection.selectedUnitIds).toEqual([])
    expect(s.selection.selectedBuildingId).toBeUndefined()
    expect(s.buildMode).toBeNull()
    expect(s.rallyMode).toBeNull()
    expect(s.rallyPoints).toEqual({})
    expect(s.controlGroups).toEqual({})

    // Match log: fresh record with exactly one match_start, no match_end.
    const types = s.matchLog.getRecord().events.map((e) => e.type)
    expect(types.filter((t) => t === 'match_start')).toHaveLength(1)
    expect(types).not.toContain('match_end')
  })

  it('does not immediately re-declare a winner after reset', () => {
    const store = createGameStore(undefined)
    seedWorld(store.getState())
    forcePlayerVictory(store)

    store.getState().resetMatch()
    simulate(store, 1)
    expect(store.getState().phaseConfig.phase).toBe('playing')
  })

  it('clears selection, build mode, control groups and active research', () => {
    const store = createGameStore(undefined)
    seedWorld(store.getState())
    const s = store.getState()
    const workerId = Array.from(s.entitiesById.values())
      .find((e) => e.type === 'unit' && e.faction === 'player_1')!.id
    s.selectUnits([workerId])
    s.assignControlGroup(1)
    s.setBuildMode('barracks')
    s.gatherGold(100)
    expect(s.startResearch('economy')).toBe(true)
    expect(store.getState().techUi.activePath).toBe('economy')

    store.getState().resetMatch()
    const s2 = store.getState()
    expect(s2.selection.selectedUnitIds).toEqual([])
    expect(s2.buildMode).toBeNull()
    expect(s2.controlGroups).toEqual({})
    expect(s2.tech.getState().activePath).toBeNull()
    expect(s2.techUi.activePath).toBeNull()
  })

  it('resets match time but keeps settings and the map', () => {
    const store = createGameStore(undefined)
    seedWorld(store.getState())
    const mapBefore = JSON.stringify(
      store.getState().terrain.snapshot().map((row) => row.map((c) => (c.passable ? 1 : 0)).join('')),
    )
    store.getState().setAccessibility({ uiScale: 1.25 })
    simulate(store, 2)
    expect(store.getState().matchElapsedSeconds).toBeGreaterThan(0)

    store.getState().resetMatch()
    const s2 = store.getState()
    expect(s2.matchElapsedSeconds).toBe(0)
    expect(s2.settings.settings.accessibility.uiScale).toBe(1.25)
    const mapAfter = JSON.stringify(
      s2.terrain.snapshot().map((row) => row.map((c) => (c.passable ? 1 : 0)).join('')),
    )
    expect(mapAfter).toBe(mapBefore)
  })

  it('brings the simulation back to life (AI produces again after reset)', () => {
    const store = createGameStore(undefined)
    seedWorld(store.getState())
    forcePlayerVictory(store)

    store.getState().resetMatch()
    simulate(store, 90)

    const s = store.getState()
    expect(s.phaseConfig.phase).toBe('playing')
    const aiBuildings = Array.from(s.entitiesById.values())
      .filter((e) => e.type === 'building' && e.faction === 'neutral_ai')
      .length
    const units = byType(store, 'unit').length
    // Either fresh AI production units or an AI expansion building — the
    // AI systems must run again with reset timers.
    expect(units).toBeGreaterThan(2)
    expect(aiBuildings).toBeGreaterThanOrEqual(1)
  })
})
