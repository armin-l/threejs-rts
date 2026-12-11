// #27(b): the fog-of-war visibility sets were never read by any
// renderer or selector — dead state, removed per user decision.
// #80 (#27a): fog of war is now IMPLEMENTED and consumed — the render
// layers (UnitsLayer/BuildingsLayer), the FogOverlay and the minimap all
// read `visibilitySets`. The guard below keeps the old dead keys gone AND
// pins the new consumed state (DEC-020).

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'

describe('store state hygiene (#27b / #80)', () => {
  it('has no legacy dead fog-of-war keys', () => {
    const s = createGameStore().getState() as unknown as Record<string, unknown>
    expect('visibleUnitIds' in s).toBe(false)
    expect('visibleBuildingIds' in s).toBe(false)
    expect('visibleResourceNodes' in s).toBe(false)
  })

  it('publishes the #80 visibility state that renderers consume', () => {
    const store = createGameStore()
    const s = store.getState()
    expect(s.visibilitySets).toBeInstanceOf(Map)
    expect(typeof s.visibilityVersion).toBe('number')
    // resetMatch seeds the world — the player's visible cells must exist
    // and cover the town-center area (vision radius 8 around it).
    store.getState().resetMatch()
    const playerSet = store.getState().visibilitySets.get('player_1')
    expect(playerSet, 'player_1 visibility set published').toBeDefined()
    expect(playerSet!.size).toBeGreaterThan(0)
    // Town center at (16.5, 16.5) → cell 16_16 must be inside player vision.
    expect(playerSet!.has('16_16')).toBe(true)
  })
})