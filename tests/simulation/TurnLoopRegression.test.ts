// ============================================================
// Turn-loop regression tests (fake-clock harness, issue #40).
// Written first, observed failing, then fixed.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { SimClock, seedSimWorld, type GameStore } from '../helpers/simClock'
import type { Unit } from '../../src/types'

describe('Turn loop regression (#6: unclamped dt)', () => {
  it('a long stall cannot teleport units across the map', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)

    const s = store.getState()
    const id = s.addUnit({ unitType: 'warrior', position: { x: 5, y: 0, z: 5 } })
    const unit = store.getState().entitiesById.get(id) as Unit
    // Waypoints 10 cells apart: an unclamped dt (step = speed*dt = 100)
    // snaps the unit straight to the first waypoint in a single tick.
    unit.path = [{ x: 15, y: 0, z: 5 }, { x: 25, y: 0, z: 5 }]
    unit.action = 'moving'
    unit.target = { x: 25, y: 0, z: 5 }

    const clock = new SimClock()
    clock.start()
    try {
      // Simulate a 10 second stall (tab switch, GC pause, debugger breakpoint)
      store.getState().turnState.tickTimestampMs = clock.nowMs() - 10_000
      clock.advance(16) // one normal frame afterwards
      store.getState().tickTurn()
    } finally {
      clock.stop()
    }

    const moved = Math.hypot(unit.position.x - 5, unit.position.z - 5)
    // dt clamped to 0.1s → at speed 10 a unit moves at most ~1 cell per tick
    expect(moved).toBeLessThanOrEqual(1.01)
    expect(unit.path.length).toBeGreaterThan(0)
  })
})