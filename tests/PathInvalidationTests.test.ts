// ============================================================
// Issue #67 — stale-path regressions:
//  1. the path cache must not serve routes through newly blocked cells
//  2. a unit mid-path re-routes when a building lands on its way
//  3. a unit inside a freshly blocked cell gets nudged out
//  4. invariant: no living unit stands on / walks through a blocked cell
//     while buildings churn mid-run
//  5. chase combat still works with the re-path throttle (#67)
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { AStarPathfinder } from '../src/systems/AStarPathfinder'
import { simulate } from './helpers/simClock'
import type { Unit } from '../src/types'

/** World-space centre of grid cell (r, c) — mirrors AStarPathfinder's own math. */
const cellCenter = (pf: AStarPathfinder, r: number, c: number) => ({
  x: c * pf.cellSize + pf.cellSize / 2,
  y: 0,
  z: r * pf.cellSize + pf.cellSize / 2,
})

const livingUnits = (store: ReturnType<typeof createGameStore>): Unit[] =>
  Array.from(store.getState().entitiesById.values()).filter(
    (e): e is Unit => e.type === 'unit' && !(e as Unit).dying,
  )

/** First passable cell in a row (terrain is random per seed). */
function firstPassableInRow(pf: AStarPathfinder, row: number): [number, number] {
  for (let c = 0; c < pf.grid[row].length; c++) {
    if (pf.grid[row][c]) return [row, c]
  }
  throw new Error(`row ${row} has no passable cell`)
}

describe('Path invalidation (#67)', () => {
  it('the cache drops routes through a newly blocked cell', () => {
    const pf = new AStarPathfinder({ gridSize: 20, cellSize: 1 })
    const start = cellCenter(pf, 5, 2)
    const goal = cellCenter(pf, 5, 12)

    const first = pf.findPath(start, goal)
    expect(first.length).toBeGreaterThan(2)
    // Cache the straight corridor route, then block a cell right in it.
    pf.blockCells('wall', 5, 5, 7, 7) // (row 5, col 7)

    const second = pf.findPath(start, goal)
    expect(second.length).toBeGreaterThan(1)
    for (const wp of second) {
      const cell = pf.toGrid(wp)
      expect(cell, 'waypoint must be on-grid').not.toBeNull()
      expect(pf.grid[cell![0]][cell![1]], `waypoint (${cell![0]},${cell![1]}) must be passable`).toBe(true)
    }

    // And the other direction: unblocking invalidates too (stale "blocked"
    // caches must not survive a demolished building).
    pf.unblockCells('wall')
    const third = pf.findPath(start, goal)
    for (const wp of third) {
      const cell = pf.toGrid(wp)
      expect(pf.grid[cell![0]][cell![1]]).toBe(true)
    }
  })

  it('a unit re-routes when a building lands on its path', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 4242 })
    const pf = store.getState().pathfinder

    const [r0, c0] = firstPassableInRow(pf, 25)
    const workerId = store.getState().addUnit({
      unitType: 'worker', faction: 'player_1', position: cellCenter(pf, r0, c0),
    })
    // Long move order along the row — the path is guaranteed to exist.
    store.getState().moveUnit(workerId, cellCenter(pf, 25, Math.min(c0 + 15, pf.gridSize - 1)))
    simulate(store, 0.1) // one tick: the unit starts walking

    const u = store.getState().entitiesById.get(workerId) as Unit
    expect(u.action).toBe('moving')
    expect(u.path.length).toBeGreaterThan(0)

    // Block the cell of the CURRENT first waypoint — as if a building had
    // just been placed there. The movement phase must re-path before moving.
    const nextCell = pf.toGrid(u.path[0])!
    pf.blockCells('surprise', nextCell[0], nextCell[0], nextCell[1], nextCell[1])

    simulate(store, 0.1) // one tick: validation + re-path + move

    const u2 = store.getState().entitiesById.get(workerId) as Unit
    const here = pf.toGrid(u2.position)!
    expect(pf.grid[here[0]][here[1]], 'unit must not step into the blocked cell').toBe(true)
    if (u2.path.length > 0) {
      const c = pf.toGrid(u2.path[0])!
      expect(pf.grid[c[0]][c[1]], 'next waypoint must be passable').toBe(true)
    }
  })

  it('a unit inside a freshly blocked cell is nudged out', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 777 })
    const pf = store.getState().pathfinder

    const [r, c] = firstPassableInRow(pf, 25)
    const workerId = store.getState().addUnit({
      unitType: 'worker', faction: 'player_1', position: cellCenter(pf, r, c),
    })
    // Placement does not check units — a building CAN land on one. The
    // movement phase must push the unit out to a passable neighbour.
    pf.blockCells('underneath', r, r, c, c)
    simulate(store, 0.1)

    const u = store.getState().entitiesById.get(workerId) as Unit
    const here = pf.toGrid(u.position)!
    expect(pf.grid[here[0]][here[1]], 'nudged unit must stand on a passable cell').toBe(true)
    expect(here).not.toEqual([r, c])
  })

  it('invariant: no living unit stands on or walks through a blocked cell while buildings churn', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 31337 })
    const pf = store.getState().pathfinder

    // Six workers with long move orders across the map.
    const ids: string[] = []
    for (let i = 0; i < 6; i++) {
      const [r, c] = firstPassableInRow(pf, 10 + i * 5)
      const id = store.getState().addUnit({
        unitType: 'worker', faction: 'player_1', position: cellCenter(pf, r, c),
      })
      store.getState().moveUnit(id, cellCenter(pf, 10 + i * 5, Math.min(c + 20, pf.gridSize - 1)))
      ids.push(id)
    }

    let churn = 0
    simulate(store, 20, {
      onTick: () => {
        // (1) invariant check FIRST — after the tick's validation pass every
        // living unit must stand on a passable cell…
        for (const u of livingUnits(store)) {
          const cell = pf.toGrid(u.position)
          if (!cell) continue
          expect(
            pf.grid[cell[0]][cell[1]],
            `unit ${u.id} at cell (${cell[0]},${cell[1]}) stands on a blocked cell`,
          ).toBe(true)
        }
        // …(2) then churn the grid: place buildings on random-ish cells so
        // later ticks face fresh blocks under live paths.
        if (churn < 12) {
          const r = 5 + ((churn * 7) % 40)
          const c = 5 + ((churn * 11) % 40)
          if (pf.grid[r]?.[c]) {
            const built = store.getState().addBuilding({
              buildingType: 'watchtower', position: cellCenter(pf, r, c), faction: 'neutral_ai', instant: true,
            })
            if (built) churn++
          } else {
            churn++ // count the attempt either way so the loop terminates
          }
        }
      },
    })

    // Every ordered worker must still be alive and on passable ground.
    for (const id of ids) {
      const u = store.getState().entitiesById.get(id) as Unit | undefined
      if (!u || u.dying) continue // killed by churn is acceptable; stuck-in-wall is not
      const cell = pf.toGrid(u.position)!
      expect(pf.grid[cell[0]][cell[1]]).toBe(true)
    }
  })

  it('chasing attackers still close and fight with the re-path throttle', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 2024 })
    const pf = store.getState().pathfinder

    // Two lone warriors 15 cells apart on row 25 — the chaser must path
    // across the map with the #67 throttle active and still connect.
    const [rA, cA] = firstPassableInRow(pf, 25)
    const aId = store.getState().addUnit({
      unitType: 'warrior', faction: 'player_1', position: cellCenter(pf, rA, cA), hp: 100000, maxHp: 100000,
    })
    const bId = store.getState().addUnit({
      unitType: 'warrior', faction: 'neutral_ai',
      position: cellCenter(pf, rA, Math.min(cA + 15, pf.gridSize - 1)), hp: 100000, maxHp: 100000,
    })
    store.getState().attackUnit(aId, bId)

    simulate(store, 25)

    const a = store.getState().entitiesById.get(aId) as Unit
    const b = store.getState().entitiesById.get(bId) as Unit
    const d = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)
    expect(b.hp, 'the chase must have connected').toBeLessThan(b.maxHp)
    expect(d, `chaser ended ${d.toFixed(2)} cells away — throttle broke chasing?`).toBeLessThanOrEqual(2.5)
  })
})