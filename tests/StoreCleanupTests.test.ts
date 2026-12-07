// #27(b): the fog-of-war visibility sets were never read by any
// renderer or selector — dead state, removed per user decision.
// This test guards against re-introduction.

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'

describe('store state hygiene (#27b)', () => {
  it('has no fog-of-war visibility sets', () => {
    const s = createGameStore().getState() as unknown as Record<string, unknown>
    expect('visibleUnitIds' in s).toBe(false)
    expect('visibleBuildingIds' in s).toBe(false)
    expect('visibleResourceNodes' in s).toBe(false)
  })
})