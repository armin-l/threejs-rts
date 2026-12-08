// #21: build-preview ghost — validity verdicts + store ghost tracking.
// RED first: evaluatePlacement, buildGhost state and updateBuildGhost /
// clearBuildGhost actions do not exist yet.
import { describe, it, expect } from 'vitest'
import { evaluatePlacement } from '../src/systems/BuildMenuLogic'
import { createGameStore } from '../src/store/gameStore'
import type { Vector3 } from '../src/types'

const res = (wood: number, gold: number) => ({ wood, gold })
const at = (x: number, z: number): Vector3 => ({ x, y: 0, z })

describe('evaluatePlacement (#21)', () => {
  const open = () => true

  it('accepts an affordable, buildable type on a placeable cell', () => {
    expect(evaluatePlacement('mill', at(5.5, 5.5), res(100, 100), open)).toEqual({ ok: true, reason: null })
  })

  it('rejects towncenter as not buildable', () => {
    expect(evaluatePlacement('towncenter', at(5.5, 5.5), res(100, 100), open)).toEqual({ ok: false, reason: 'not_buildable' })
  })

  it('rejects an unaffordable type', () => {
    expect(evaluatePlacement('fortress', at(5.5, 5.5), res(10, 10), open)).toEqual({ ok: false, reason: 'unaffordable' })
  })

  it('rejects a blocked cell', () => {
    expect(evaluatePlacement('mill', at(5.5, 5.5), res(100, 100), () => false)).toEqual({ ok: false, reason: 'blocked' })
  })

  it('prioritises not_buildable over unaffordable', () => {
    expect(evaluatePlacement('towncenter', at(5.5, 5.5), res(0, 0), () => false)).toEqual({ ok: false, reason: 'not_buildable' })
  })
})

describe('store build ghost (#21)', () => {
  it('starts null and tracks the hovered cell while build mode is armed', () => {
    const store = createGameStore()
    expect(store.getState().buildGhost).toBeNull()
    store.setState({ playerResources: res(100, 100) })
    store.getState().setBuildMode('mill')

    // scan the seeded grid for a cell that passes the full placement check
    const grid = store.getState().pathGrid.grid
    let tracked: { x: number; z: number } | null = null
    outer: for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (!grid[r][c]) continue
        store.getState().updateBuildGhost(at(c + 0.5, r + 0.5))
        const g = store.getState().buildGhost
        if (g?.ok) {
          tracked = { x: g.cell.x, z: g.cell.z }
          expect(g.cell).toEqual({ x: c + 0.5, y: 0, z: r + 0.5 })
          break outer
        }
      }
    }
    expect(tracked, 'at least one placeable cell must exist').toBeTruthy()

    store.getState().clearBuildGhost()
    expect(store.getState().buildGhost).toBeNull()
  })

  it('reports the blocked reason on an impassable cell', () => {
    const store = createGameStore()
    store.setState({ playerResources: res(500, 500) })
    store.getState().setBuildMode('mill')
    const grid = store.getState().pathGrid.grid
    outer: for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c]) continue
        store.getState().updateBuildGhost(at(c + 0.5, r + 0.5))
        expect(store.getState().buildGhost).toMatchObject({ ok: false, reason: 'blocked' })
        break outer
      }
    }
  })

  it('does nothing without an armed build mode', () => {
    const store = createGameStore()
    store.getState().updateBuildGhost(at(25.5, 25.5))
    expect(store.getState().buildGhost).toBeNull()
  })

  it('clears the ghost when build mode is disarmed', () => {
    const store = createGameStore()
    store.setState({ playerResources: res(500, 500) })
    store.getState().setBuildMode('mill')
    const grid = store.getState().pathGrid.grid
    outer: for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (!grid[r][c]) continue
        store.getState().updateBuildGhost(at(c + 0.5, r + 0.5))
        if (store.getState().buildGhost) break outer
      }
    }
    store.getState().setBuildMode(null)
    expect(store.getState().buildGhost).toBeNull()
  })

  it('placeBuilding rejects blocked cells and records a reject marker', () => {
    const store = createGameStore()
    store.setState({ playerResources: res(500, 500) })
    const grid = store.getState().pathGrid.grid
    let blocked: Vector3 | null = null
    outer: for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (!grid[r][c]) { blocked = at(c + 0.5, r + 0.5); break outer }
      }
    }
    expect(blocked, 'map must contain at least one impassable cell').toBeTruthy()

    const before = store.getState().entitiesById.size
    expect(store.getState().placeBuilding('mill', blocked!)).toBeNull()
    expect(store.getState().entitiesById.size).toBe(before) // nothing placed
    expect(store.getState().lastPlacementReject).toMatchObject({ cell: blocked! })
  })
})