// ============================================================
// Simulation harness (issue #40): deterministic fake clock and a
// tick loop so store behaviour can be exercised over game-minutes
// in milliseconds. Mocks Date.now only — no rendering, no DOM.
// ============================================================

import { createGameStore } from '../../src/store/gameStore'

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

/** Farthest passable terrain cell from (px, pz) — mirrors main.tsx so the
 *  sim world matches the real game without importing its side effects. */
function farthestPassableCell(
  terrain: { snapshot(): { passable: boolean }[][] },
  px: number,
  pz: number,
): { x: number; y: number; z: number } | null {
  const cells = terrain.snapshot()
  let best: { x: number; y: number; z: number } | null = null
  let bestD = -1
  for (let r = 0; r < cells.length; r++) {
    for (let c = 0; c < cells[r].length; c++) {
      if (!cells[r][c].passable) continue
      const d = Math.hypot(c - px, r - pz)
      if (d > bestD) {
        bestD = d
        best = { x: c, y: 0, z: r }
      }
    }
  }
  return bestD >= 15 ? best : null
}

/**
 * Seed a world equivalent to main.tsx's seedWorld: player town center +
 * barracks, gold and wood nodes, two workers on gather orders, and an
 * AI town center so the win condition does not end the match immediately.
 */
export function seedSimWorld(store: GameStore): void {
  const s = () => store.getState()
  // #64: starting bases are pre-built (instant), like seedWorld.
  s().addBuilding({ buildingType: 'towncenter', position: { x: 16, y: 0, z: 16 }, instant: true })
  s().addBuilding({ buildingType: 'barracks', position: { x: 32, y: 0, z: 24 }, instant: true })
  const goldNode = s().addResourceNode({ position: { x: 12, y: 0, z: 28 }, resourceType: 'gold' })
  const woodNode = s().addResourceNode({ position: { x: 28, y: 0, z: 12 }, resourceType: 'wood' })

  const u1 = s().addUnit({ unitType: 'worker', position: { x: 8, y: 0, z: 8 } })
  const u2 = s().addUnit({ unitType: 'worker', position: { x: 24, y: 0, z: 16 } })
  const node1 = store.getState().entitiesById.get(goldNode)!
  const node2 = store.getState().entitiesById.get(woodNode)!
  s().moveUnit(u1, node1.position, goldNode)
  s().moveUnit(u2, node2.position, woodNode)

  const aiSpot = farthestPassableCell(s().terrain, 16, 16)
  if (aiSpot) {
    s().addBuilding({ buildingType: 'towncenter', position: aiSpot, faction: 'neutral_ai', instant: true })
  }
}

/** Find the first entity matching a predicate, or throw. */
export function findEntity<T>(store: GameStore, predicate: (e: T) => boolean): T {
  for (const e of store.getState().entitiesById.values()) {
    if (predicate(e as T)) return e as T
  }
  throw new Error('findEntity: no matching entity')
}