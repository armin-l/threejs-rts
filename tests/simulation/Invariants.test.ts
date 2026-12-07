// ============================================================
// Economy invariant suite (#40): long fake-clock runs must never
// violate the basic economic laws — no negative resources, no
// silent gold loss without a player action, and no gatherer
// stuck in one action state for an unreasonable time.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { simulate, seedSimWorld, type GameStore } from '../helpers/simClock'
import type { Unit } from '../../src/types'

const GATHERERS = new Set(['worker', 'lumberjack'])
/** A gather cycle is ~12.6s (10s gather + walks); 45s is generous. */
const MAX_SAME_ACTION_SECONDS = 45

describe('Economy invariants (#40)', () => {
  it('player resources never go negative and never drop without a player action', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)
    // No player actions at all — gatherers may only ADD resources.
    let prevGold = store.getState().playerResources.gold
    let prevWood = store.getState().playerResources.wood

    simulate(store, 120, {
      onTick: (state) => {
        const { gold, wood } = state.playerResources
        expect(gold).toBeGreaterThanOrEqual(0)
        expect(wood).toBeGreaterThanOrEqual(0)
        // Monotonic while no spending action exists:
        expect(gold).toBeGreaterThanOrEqual(prevGold)
        expect(wood).toBeGreaterThanOrEqual(prevWood)
        prevGold = gold
        prevWood = wood
      },
    })
  })

  it('no gatherer stays in the same action for more than 45s', () => {
    const store: GameStore = createGameStore()
    seedSimWorld(store)

    const lastAction = new Map<string, { action: string; sinceMs: number }>()
    let violations = 0

    simulate(store, 180, {
      onTick: (state) => {
        const now = state.turnState.tickTimestampMs
        for (const e of state.entitiesById.values()) {
          if (e.type !== 'unit') continue
          const u = e as Unit
          if (!GATHERERS.has(u.unitType)) continue
          const seen = lastAction.get(u.id)
          if (!seen || seen.action !== u.action) {
            lastAction.set(u.id, { action: u.action, sinceMs: now })
          } else if ((now - seen.sinceMs) / 1000 > MAX_SAME_ACTION_SECONDS) {
            violations++
            lastAction.set(u.id, { action: u.action, sinceMs: now }) // report once
          }
        }
      },
    })

    expect(violations).toBe(0)
  })
})