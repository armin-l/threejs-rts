// ============================================================
// Selection regression tests (#7: click selection, shift-add)
// Written FIRST per TDD — observed failing before implementation.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import type { GameStore } from './helpers/simClock'

describe('Additive selection (#7)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
  })

  it('selectUnits replaces the selection by default', () => {
    const a = store.getState().addUnit({ unitType: 'warrior', position: { x: 1, y: 0, z: 1 } })
    const b = store.getState().addUnit({ unitType: 'warrior', position: { x: 2, y: 0, z: 2 } })
    store.getState().selectUnits([a])
    store.getState().selectUnits([b])
    expect(store.getState().selection.selectedUnitIds).toEqual([b])
  })

  it('selectUnits with additive=true merges instead of replacing', () => {
    const a = store.getState().addUnit({ unitType: 'warrior', position: { x: 1, y: 0, z: 1 } })
    const b = store.getState().addUnit({ unitType: 'warrior', position: { x: 2, y: 0, z: 2 } })
    store.getState().selectUnits([a])
    store.getState().selectUnits([b], true)
    expect(store.getState().selection.selectedUnitIds).toEqual([a, b])
    // additive with an already-selected id does not duplicate
    store.getState().selectUnits([a], true)
    expect(store.getState().selection.selectedUnitIds).toEqual([a, b])
  })

  it('selectUnitsInArea supports additive mode', () => {
    const a = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    const b = store.getState().addUnit({ unitType: 'warrior', position: { x: 12, y: 0, z: 10 } })
    const c = store.getState().addUnit({ unitType: 'warrior', position: { x: 30, y: 0, z: 30 } })
    store.getState().selectUnits([c])
    const ids = store.getState().selectUnitsInArea({ x: 11, z: 10 }, 3, true)
    expect(ids.sort()).toEqual([a, b, c].sort())
  })

  it('selectUnitsInArea with faction filter excludes other factions', () => {
    const mine = store.getState().addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    const enemy = store.getState().addUnit({
      unitType: 'warrior',
      position: { x: 11, y: 0, z: 10 },
      faction: 'neutral_ai',
    })
    const ids = store.getState().selectUnitsInArea({ x: 10.5, z: 10 }, 3, false, 'player_1')
    expect(ids).toEqual([mine])
    expect(ids).not.toContain(enemy)
  })

  it('selection actions clear the building selection', () => {
    const b = store.getState().addBuilding({ buildingType: 'barracks', position: { x: 5, y: 0, z: 5 } })
    store.getState().selectBuilding(b!)
    const a = store.getState().addUnit({ unitType: 'warrior', position: { x: 1, y: 0, z: 1 } })
    store.getState().selectUnits([a], true)
    expect(store.getState().selection.selectedBuildingId).toBeUndefined()
  })
})