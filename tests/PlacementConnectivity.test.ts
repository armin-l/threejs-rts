// #15 Balancing-Pass: two deadlock mechanisms found via the bot-vs-bot sim
// (seed 900113 timed out at 900 s with 58 AI units frozen at their own base):
//
//  (a) PLACEMENT CAN DISCONNECT THE MAP. canPlace() only checked cell
//      passability, so buildings could seal a corridor or a base: both bases
//      ended up in separate connected components and no unit could ever reach
//      the enemy again → the match could not end.
//  (b) UNITS NEVER GAVE UP ON UNREACHABLE TARGETS. CombatSystem set
//      action='moving' with an empty path when findPath() failed; store step 1
//      flipped 'moving'+targetId back to 'attacking'; combat re-pathed, failed
//      again → permanent 'moving'↔'attacking' oscillation, no movement, no
//      give-up, no match end.
//
// These tests are the RED phase for the fixes in PlacementSystem (connectivity
// guard in canPlace/place) and CombatSystem (give-up on unreachable targets).
import { describe, expect, it } from 'vitest'
import { AStarPathfinder } from '../src/systems/AStarPathfinder'
import { PlacementSystem } from '../src/systems/PlacementSystem'
import { createGameStore } from '../src/store/gameStore'
import type { Unit } from '../src/types'

/** World position of grid cell (row r, col c) for cellSize = 1. */
const cellPos = (r: number, c: number) => ({ x: c + 0.5, y: 0, z: r + 0.5 })

/** 5×5 grid walled down to a single-cell-wide corridor on row 2. */
function corridorFixture(size = 5) {
  const pf = new AStarPathfinder({ gridSize: size, cellSize: 1 })
  pf.blockCells('wall-top', 0, 1, 0, size - 1)
  pf.blockCells('wall-bottom', 3, 4, 0, size - 1)
  return { pf, ps: new PlacementSystem(pf) }
}

describe('placement connectivity guard (#15)', () => {
  it('rejects a placement that would split the walkable corridor', () => {
    const { ps } = corridorFixture()
    // Blocking (2,2) cuts the corridor into two components → must be rejected.
    expect(ps.canPlace(cellPos(2, 2))).toBe(false)
    // An endpoint cell does not split anything → must stay allowed.
    expect(ps.canPlace(cellPos(2, 0))).toBe(true)
  })

  it('place() enforces the same rule and leaves the grid untouched on rejection', () => {
    const { pf, ps } = corridorFixture()
    expect(ps.place('bad', cellPos(2, 2))).toBe(false)
    expect(pf.grid[2][2]).toBe(true) // rejected → cell still passable
    expect(ps.place('good', cellPos(2, 4))).toBe(true)
    expect(pf.grid[2][4]).toBe(false) // accepted → cell blocked
  })

  it('does not over-reject placements on a fully open map', () => {
    const pf = new AStarPathfinder({ gridSize: 5, cellSize: 1 })
    const ps = new PlacementSystem(pf)
    expect(ps.canPlace(cellPos(2, 2))).toBe(true)
    expect(ps.place('center', cellPos(2, 2))).toBe(true)
    // After one building on an open map, neighbours are still placeable.
    expect(ps.canPlace(cellPos(1, 1))).toBe(true)
    expect(ps.canPlace(cellPos(3, 3))).toBe(true)
  })
})

describe('unreachable-target give-up (#15)', () => {
  it('a warrior that cannot path to its target goes idle instead of oscillating', () => {
    const store = createGameStore(undefined, { terrainSeed: 1337, aiSystems: [] })
    const s = () => store.getState()
    const pf = s().pathfinder

    // Find a passable cell and seal the warrior into a 1-cell pocket.
    let wr = -1
    let wc = -1
    outer: for (let r = 2; r < pf.grid.length - 2; r++) {
      for (let c = 2; c < pf.grid[0].length - 2; c++) {
        if (pf.grid[r][c]) { wr = r; wc = c; break outer }
      }
    }
    expect(wr).toBeGreaterThan(0)
    pf.blockCells('seal-n', wr - 1, wr - 1, wc, wc)
    pf.blockCells('seal-s', wr + 1, wr + 1, wc, wc)
    pf.blockCells('seal-w', wr, wr, wc - 1, wc - 1)
    pf.blockCells('seal-e', wr, wr, wc + 1, wc + 1)

    const attackerId = s().addUnit({ unitType: 'warrior', faction: 'player_1', position: cellPos(wr, wc) })
    const targetId = s().addUnit({ unitType: 'warrior', faction: 'neutral_ai', position: cellPos(wr, wc + 3) })
    expect(s().attackUnit(attackerId, targetId)).toBe(true)

    // Two ticks: with the oscillation bug the unit ends 'moving' again; with
    // the give-up fix it must have dropped the unreachable order → 'idle'.
    s().tickTurn()
    s().tickTurn()
    const attacker = s().entitiesById.get(attackerId) as Unit
    expect(attacker.action).toBe('idle')
    expect(attacker.targetId).toBeUndefined()
  })
})