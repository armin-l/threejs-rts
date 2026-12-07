// ============================================================
// Simulation regression tests (issues #40 harness, one describe
// per fixed bug). Each test was written first and observed to
// fail against the unfixed store before the fix landed.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { simulate, seedSimWorld, findEntity, type GameStore } from '../helpers/simClock'
import type { ResourceNode, Unit } from '../../src/types'

describe('Economy regression (#1: gatherers froze after first deposit)', () => {
  it('gatherers keep cycling gather → return → gather for minutes', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)

    // Count distinct "entered returning" transitions per unit. The freeze
    // bug ended every cycle after the first deposit (units stuck in a
    // phantom 'attacking'), so a healthy economy shows many cycles.
    // Measured via action transitions, not resource totals — resource
    // growth is confounded by the separate tech-drain bug (#2).
    let cycles = 0
    const wasReturning = new Set<string>()
    simulate(store, 120, {
      onTick: (state) => {
        for (const e of state.entitiesById.values()) {
          if (e.type !== 'unit') continue
          const u = e as Unit
          if (u.action === 'returning') {
            if (!wasReturning.has(u.id)) {
              cycles++
              wasReturning.add(u.id)
            }
          } else {
            wasReturning.delete(u.id)
          }
        }
      },
    })

    // Cycle ≈ 12.6s (gather 10s + two short walks) → ~9 per worker in 120s.
    // The frozen bug produced ≤2 (first cycle only).
    expect(cycles).toBeGreaterThanOrEqual(8)
  })

  it('no gatherer ends up stuck in a phantom attack order', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    simulate(store, 120)

    // Only player units matter here: since #14 the AI expands, spawns
    // warriors and sends them at the player — those are legitimately
    // 'attacking'. The regression was about *gatherers* freezing in a
    // phantom attack order after their first deposit.
    const attackers = [...store.getState().entitiesById.values()].filter(
      (e) => e.type === 'unit' && e.faction === 'player_1' && (e as Unit).action === 'attacking',
    )
    expect(attackers).toHaveLength(0)
  })
})

describe('Gathering regression (#4: yield was per-tick, not per-second)', () => {
  it('a lone gatherer yields rate×time regardless of tick rate', () => {
    const run = (tickMs: number): number => {
      const st: GameStore = createGameStore()
      seedSimWorld(st)
      const worker = findEntity<Unit>(st, (e) => e.type === 'unit' && e.unitType === 'worker')
      const node = findEntity<ResourceNode>(st, (e) => e.type === 'resource_node' && e.resourceType === 'gold')
      // Park the worker at the node and straight into gathering so only the
      // yield rate matters — no walking, no deposit cycle within the window.
      worker.position = { ...node.position }
      worker.action = 'gathering'
      simulate(st, 3, { tickMs })
      return worker.inventory.gold
    }

    const slow = run(1000 / 30)
    const fast = run(1000 / 60)
    // Framerate independence: 30fps and 60fps must yield the same gold…
    expect(slow).toBeCloseTo(fast, 3)
    // …and the absolute rate: 3s × 2 gold/s = 6 (not the capped 20 of the
    // old per-tick rate).
    expect(fast).toBeCloseTo(6, 3)
  })
})