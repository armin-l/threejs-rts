import { describe, it, expect } from 'vitest'
import { performance } from 'node:perf_hooks'
import { createGameStore } from '../src/store/gameStore'

/**
 * Performance benchmark (Beta gate): the simulation tick must handle
 * >40 units at 60 FPS. We measure wall-clock time per tickTurn() with
 * 45 units actively gathering/fighting; a 60 FPS frame budget is 16.7 ms,
 * so the tick must stay well under it (budget here: 16 ms).
 */
const UNIT_COUNT = 45
const TICKS = 200
const TICK_BUDGET_MS = 16

function buildBenchmarkStore(unitCount: number = UNIT_COUNT) {
  const store = createGameStore()
  const s = store.getState()

  // Town centers for both factions. WinConditionSystem evaluates
  // ['player_1', 'neutral_ai'] by default, so the AI side must be
  // 'neutral_ai' — otherwise the player wins on tick 1 (empty opponent).
  // Positions must be inside the 50×50 pathfinding grid (addBuilding
  // returns null out of bounds).
  const playerTC = s.addBuilding({ buildingType: 'towncenter', position: { x: 5, y: 0, z: 5 }, faction: 'player_1' })
  const aiTC = s.addBuilding({ buildingType: 'towncenter', position: { x: 40, y: 0, z: 40 }, faction: 'neutral_ai' })
  expect(playerTC).not.toBeNull()
  expect(aiTC).not.toBeNull()

  // Real resource nodes so workers run the full gather→return→deposit loop
  const woodNode = s.addResourceNode({ position: { x: 20, y: 0, z: 20 }, resourceType: 'wood', amount: 100000 })
  const goldNode = s.addResourceNode({ position: { x: 25, y: 0, z: 25 }, resourceType: 'gold', amount: 100000 })

  // 45 units: workers run the gather loop, warriors engage in combat.
  // Use the store API (attackUnit/moveUnit) so paths/targets are set
  // the way the game actually sets them.
  for (let i = 0; i < unitCount; i++) {
    const isWorker = i % 2 === 0
    const id = store.getState().addUnit({
      unitType: isWorker ? 'worker' : 'warrior',
      faction: isWorker ? 'player_1' : 'neutral_ai',
      // #36: wrap onto a 40-wide grid so every count stays inside the
      // 50×50 pathfinding grid — realistic move/gather cost at the
      // DEC-008 150-unit ECS/InstancedMesh threshold, not off-map units.
      position: { x: 5 + (i % 40), y: 0, z: 5 + Math.floor(i / 40) },
      baseId: isWorker ? woodNode : undefined,
    })
    if (isWorker) {
      store.getState().moveUnit(id, i % 4 === 0 ? { x: 20, y: 0, z: 20 } : { x: 25, y: 0, z: 25 }, i % 4 === 0 ? woodNode : goldNode)
    } else {
      store.getState().attackUnit(id, woodNode)
    }
  }

  // tickTurn() is a no-op outside the 'playing' phase — activate it
  store.setState({ phaseConfig: { phase: 'playing' } })
  return store
}

describe('Performance benchmark', () => {
  it(`${UNIT_COUNT} units tick under the 60 FPS budget (${TICK_BUDGET_MS} ms)`, () => {
    const store = buildBenchmarkStore()
    const units = Array.from(store.getState().entitiesById.values()).filter((e) => e.type === 'unit')
    expect(units.length).toBe(UNIT_COUNT)

    // Warm up JIT
    for (let i = 0; i < 20; i++) store.getState().tickTurn()

    const samples: number[] = []
    for (let i = 0; i < TICKS; i++) {
      const t0 = performance.now()
      store.getState().tickTurn()
      samples.push(performance.now() - t0)
    }

    const avg = samples.reduce((a, b) => a + b, 0) / samples.length
    const p95 = [...samples].sort((a, b) => a - b)[Math.floor(samples.length * 0.95)]
    console.log(`tickTurn with ${UNIT_COUNT} units: avg ${avg.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`)

    // Sanity: the tick must actually run (not early-return)
    expect(store.getState().turnState.turnCount).toBeGreaterThan(0)

    expect(avg).toBeLessThan(TICK_BUDGET_MS)
    expect(p95).toBeLessThan(TICK_BUDGET_MS)
  })

  // #36: document simulation scaling at the DEC-008 threshold (150
  // units = the point where ECS/InstancedMesh becomes worthwhile). The
  // tick must stay linear-ish and well under the 16 ms frame budget.
  it(`150 units tick under the 60 FPS budget (DEC-008 threshold)`, () => {
    const store = buildBenchmarkStore(150)
    const units = Array.from(store.getState().entitiesById.values()).filter((e) => e.type === 'unit')
    expect(units.length).toBe(150)

    for (let i = 0; i < 20; i++) store.getState().tickTurn()

    const samples: number[] = []
    for (let i = 0; i < TICKS; i++) {
      const t0 = performance.now()
      store.getState().tickTurn()
      samples.push(performance.now() - t0)
    }

    const avg = samples.reduce((a, b) => a + b, 0) / samples.length
    const p95 = [...samples].sort((a, b) => a - b)[Math.floor(samples.length * 0.95)]
    console.log(`tickTurn with 150 units: avg ${avg.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`)

    expect(store.getState().turnState.turnCount).toBeGreaterThan(0)
    expect(avg).toBeLessThan(TICK_BUDGET_MS)
    expect(p95).toBeLessThan(TICK_BUDGET_MS)
  })
})
