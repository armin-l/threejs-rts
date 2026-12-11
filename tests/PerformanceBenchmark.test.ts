import { describe, it, expect } from 'vitest'
import { performance } from 'node:perf_hooks'
import { createGameStore } from '../src/store/gameStore'
import type { Unit } from '../src/types'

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

  // #67: chase stress — two armies of 60 warriors face each other across a
  // building wall with two open corridors. Before #67 every out-of-range
  // attacker ran findPath EVERY tick (60/s × N × grid scan); with the re-
  // path throttle + cache invalidation + movement-phase waypoint validation
  // the tick must stay in budget — even while buildings land mid-run and
  // change the grid under live paths.
  it('120 chasing units through a building wall tick under budget (#67)', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 6701 })
    const pf = store.getState().pathfinder
    const center = (r: number, c: number) => ({ x: c + 0.5, y: 0, z: r + 0.5 })

    // Wall across col 22 with corridors at rows 10–14 and 35–39 so the map
    // stays connected: paths exist but are long detours.
    let wallBuilt = 0
    for (let r = 0; r < 50; r++) {
      if ((r >= 10 && r <= 14) || (r >= 35 && r <= 39)) continue
      const id = store.getState().addBuilding({
        buildingType: 'watchtower', position: center(r, 22), faction: 'neutral_ai', instant: true,
      })
      if (id) wallBuilt++
    }
    expect(wallBuilt).toBeGreaterThan(30)

    // Two armies near the wall (cols 14–19 vs 25–30) so the chase connects
    // within the benchmark's short sim window.
    const left: string[] = []
    const right: string[] = []
    for (let r = 1; r < 49 && (left.length < 60 || right.length < 60); r++) {
      for (let c = 1; c < 49 && (left.length < 60 || right.length < 60); c++) {
        if (!pf.grid[r][c]) continue
        if (c >= 14 && c <= 19 && left.length < 60) {
          left.push(store.getState().addUnit({
            unitType: 'warrior', faction: 'player_1', position: center(r, c), hp: 100000, maxHp: 100000,
          }))
        } else if (c >= 25 && c <= 30 && right.length < 60) {
          right.push(store.getState().addUnit({
            unitType: 'warrior', faction: 'neutral_ai', position: center(r, c), hp: 100000, maxHp: 100000,
          }))
        }
      }
    }
    expect(left).toHaveLength(60)
    expect(right).toHaveLength(60)
    // Cross-orders: every left warrior attacks a right warrior (1:1 pairing).
    for (let i = 0; i < left.length; i++) store.getState().attackUnit(left[i], right[i % right.length])

    // Warm up JIT + first re-paths
    for (let i = 0; i < 20; i++) store.getState().tickTurn()

    const samples: number[] = []
    let churn = 0
    for (let i = 0; i < 200; i++) {
      // Mid-run grid churn BEFORE the tick: buildings landing near the
      // corridors change the grid under live paths (cache invalidation +
      // validation + nudge all fire on the tick being measured).
      if (i % 25 === 0 && churn < 8) {
        const r = 8 + ((churn * 13) % 34)
        const c = 20 + (churn % 5)
        if (pf.grid[r]?.[c]) {
          store.getState().addBuilding({
            buildingType: 'watchtower', position: center(r, c), faction: 'neutral_ai', instant: true,
          })
        }
        churn++
      }
      const t0 = performance.now()
      store.getState().tickTurn()
      samples.push(performance.now() - t0)
    }

    const avg = samples.reduce((a, b) => a + b, 0) / samples.length
    const p95 = [...samples].sort((a, b) => a - b)[Math.floor(samples.length * 0.95)]
    console.log(`tickTurn #67 chase (120 units + wall): avg ${avg.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`)

    expect(store.getState().turnState.turnCount).toBeGreaterThan(0)

    // The scenario must actually be running: the majority of the armies is
    // chasing (moving/attacking) rather than stuck idle.
    const armies = [...left, ...right]
    const chasing = armies.filter((id) => {
      const e = store.getState().entitiesById.get(id)
      if (!e || e.type !== 'unit') return false
      const u = e as Unit
      return !u.dying && (u.action === 'moving' || u.action === 'attacking') && u.path.length > 0
    }).length
    expect(chasing, 'chase stress produced no active chasing').toBeGreaterThan(armies.length / 2)

    // Invariant: after the last tick no living unit stands inside a blocked
    // cell (movement-phase validation + nudge).
    for (const e of store.getState().entitiesById.values()) {
      if (e.type !== 'unit') continue
      const u = e as Unit
      if (u.dying) continue
      const cell = pf.toGrid(u.position)
      if (!cell) continue
      expect(pf.grid[cell[0]][cell[1]], `unit at (${cell[0]},${cell[1]}) stands inside a blocked cell`).toBe(true)
    }

    expect(avg).toBeLessThan(TICK_BUDGET_MS)
    expect(p95).toBeLessThan(TICK_BUDGET_MS)
  })
})
