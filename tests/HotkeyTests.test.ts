// ============================================================
// Control groups + hotkeys tests (#11)
// Written FIRST per TDD — observed failing before implementation.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import {
  resolveBinding,
  sanitizeSettings,
  keybindingConflicts,
  DEFAULT_SETTINGS,
} from '../src/systems/SettingsSystem'
import { seedSimWorld, findEntity, type GameStore } from './helpers/simClock'
import type { Building } from '../src/types'

function playerBuilding(store: GameStore, buildingType: string): Building {
  return findEntity<Building>(
    store,
    (e) => e.type === 'building' && e.faction === 'player_1' && (e as Building).buildingType === buildingType,
  )
}

describe('resolveBinding extension (#11)', () => {
  it('resolves the new default bindings', () => {
    const kb = DEFAULT_SETTINGS.keybindings
    expect(resolveBinding(kb, 'b')).toBe('goto_base')
    expect(resolveBinding(kb, 'q')).toBe('build_barracks')
    expect(resolveBinding(kb, 'w')).toBe('build_mill')
    expect(resolveBinding(kb, '3')).toBe('group_3')
    expect(resolveBinding(kb, '9')).toBe('group_9')
    expect(resolveBinding(kb, 'a')).toBe('spawn_1')
    // Modifiers are not part of the binding table (handled in handleKey).
    expect(resolveBinding(kb, 'ctrl+1')).toBeNull()
  })

  it('sanitize merges old persisted settings with the new defaults', () => {
    const old = { keybindings: { pause: 'p', deselect: 'escape', settings: ',', save: 's' } }
    const s = sanitizeSettings(old)
    expect(s.keybindings.pause).toBe('p')
    expect(s.keybindings.group_1).toBe('1')
    expect(s.keybindings.goto_base).toBe('b')
    expect(s.keybindings.spawn_1).toBe('a')
  })

  it('conflict detection covers the new actions', () => {
    const kb = { ...DEFAULT_SETTINGS.keybindings, group_5: 'p' }
    expect(keybindingConflicts(kb)).toContain('group_5')
  })
})

describe('Control groups (#11)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  it('ctrl+digit assigns the current selection; digit recalls it', () => {
    const u1 = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    const u2 = store.getState().addUnit({ unitType: 'warrior', position: { x: 12, y: 0, z: 10 } })
    store.getState().selectUnits([u1, u2])

    expect(store.getState().handleKey('1', { ctrl: true })).toBe('group_1')
    expect(store.getState().controlGroups[1]).toEqual([u1, u2])

    store.getState().selectUnits([])
    expect(store.getState().selection.selectedUnitIds).toEqual([])

    expect(store.getState().handleKey('1')).toBe('group_1')
    expect(store.getState().selection.selectedUnitIds).toEqual([u1, u2])
    // The camera jumps to the group centroid.
    expect(store.getState().cameraFocus).toEqual({ x: 11, z: 10 })
  })

  it('recalling an empty group is a no-op', () => {
    expect(store.getState().handleKey('7')).toBe('group_7')
    expect(store.getState().selection.selectedUnitIds).toEqual([])
    expect(store.getState().cameraFocus).toBeNull()
  })

  it('dead or removed units are filtered out on recall', () => {
    const u = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    store.getState().selectUnits([u])
    store.getState().handleKey('2', { ctrl: true })
    store.getState().removeUnit(u)
    store.getState().handleKey('2')
    expect(store.getState().selection.selectedUnitIds).toEqual([])
    expect(store.getState().cameraFocus).toBeNull()
  })
})

describe('Hotkeys (#11)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
    seedSimWorld(store)
  })

  it('b selects the town center and focuses the camera on it', () => {
    const tc = playerBuilding(store, 'towncenter')
    store.getState().handleKey('b')
    expect(store.getState().selection.selectedBuildingId).toBe(tc.id)
    expect(store.getState().cameraFocus).toEqual({ x: tc.position.x, z: tc.position.z })
  })

  it('build hotkeys enter build mode; pressing again cancels', () => {
    store.getState().handleKey('q')
    expect(store.getState().buildMode).toBe('barracks')
    store.getState().handleKey('q')
    expect(store.getState().buildMode).toBeNull()
    store.getState().handleKey('w')
    expect(store.getState().buildMode).toBe('mill')
  })

  it('spawn hotkeys queue the nth producible unit of the selected building', () => {
    const barracks = playerBuilding(store, 'barracks')
    store.getState().selectBuilding(barracks.id)
    store.getState().gatherGold(500)
    expect(store.getState().handleKey('a')).toBe('spawn_1')
    const b = store.getState().entitiesById.get(barracks.id) as Building
    expect(b.productionQueue.map((q) => q.unitTypeId)).toEqual(['warrior'])
  })

  it('spawn hotkeys do nothing without a selected building', () => {
    expect(store.getState().handleKey('a')).toBe('spawn_1')
    // No crash and no queues anywhere:
    store.getState().entitiesById.forEach((e) => {
      if (e.type === 'building') {
        expect((e as Building).productionQueue).toHaveLength(0)
      }
    })
  })
})