// ============================================================
// Simulation harness (issue #40): deterministic fake clock and a
// tick loop so store behaviour can be exercised over game-minutes
// in milliseconds. Mocks Date.now only — no rendering, no DOM.
// ============================================================

import { createGameStore } from '../../src/store/gameStore'
import { seedWorld } from '../../src/store/seedWorld'

export type GameStore = ReturnType<typeof createGameStore>
export type GameState = ReturnType<GameStore['getState']>

/** Fake Date.now clock. start()/stop() swap the global; advance() steps it. */
export class SimClock {
  private now: number
  private originalNow: typeof Date.now
  /** Arrow property so `this` is captured lexically (no-this-alias) */
  private patchedNow = (): number => this.now

  constructor(startMs = 1_000_000) {
    this.now = startMs
    this.originalNow = Date.now
  }

  start(): void {
    Date.now = this.patchedNow
  }

  stop(): void {
    Date.now = this.originalNow
  }

  nowMs(): number {
    return this.now
  }

  advance(ms: number): void {
    this.now += ms
  }
}

export interface SimOptions {
  /** Wall-clock milliseconds per simulated tick (default 100 = 10 ticks/s). */
  tickMs?: number
  /** Called after every tick with the fresh state. */
  onTick?: (state: GameState, tickIndex: number) => void
}

/**
 * Run `seconds` of game time against a store. The fake clock starts at the
 * store's current tick baseline, so consecutive simulate() calls chain
 * correctly and the dt inside tickTurn matches the requested tick rate.
 */
export function simulate(store: GameStore, seconds: number, opts: SimOptions = {}): void {
  const tickMs = opts.tickMs ?? 100
  const clock = new SimClock(store.getState().turnState.tickTimestampMs)
  clock.start()
  try {
    const ticks = Math.max(1, Math.round((seconds * 1000) / tickMs))
    for (let i = 0; i < ticks; i++) {
      clock.advance(tickMs)
      store.getState().tickTurn()
      opts.onTick?.(store.getState(), i)
    }
  } finally {
    clock.stop()
  }
}

/**
 * Seed a world equivalent to main.tsx's seedWorld: player town center +
 * barracks, gold and wood nodes, two workers on gather orders, and an
 * AI town center so the win condition does not end the match immediately.
 *
 * #77: delegates to the REAL seedWorld() — the harness now tests the same
 * terrain-adaptive placement the game ships (the duplicated, fragile
 * fixed coordinates that used to live here are gone).
 */
export function seedSimWorld(store: GameStore): void {
  seedWorld(store.getState())
}

/** Find the first entity matching a predicate, or throw. */
export function findEntity<T>(store: GameStore, predicate: (e: T) => boolean): T {
  for (const e of store.getState().entitiesById.values()) {
    if (predicate(e as T)) return e as T
  }
  throw new Error('findEntity: no matching entity')
}