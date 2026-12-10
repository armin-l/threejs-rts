// ============================================================
// #46: Resource-Node Depletion — nodes carry finite reserves,
// the gathering pass drains them, a depleted node leaves the
// world, the resource curve ends and the tooltip tells the
// truth (Remaining = floor of the live amount).
//
// All tests run on a bare store WITHOUT an AI roster, so the
// only economy in the world is the one these tests set up.
// ============================================================

import { describe, it, expect } from 'vitest'
import { createGameStore } from '../../src/store/gameStore'
import { simulate } from '../helpers/simClock'
import { tooltipFor } from '../../src/systems/TooltipSystem'
import type { ResourceNode, Unit } from '../../src/types'

/** Minimal world: one player TC, one gold node with `amount` reserves,
 *  one worker ordered onto the node. Worker stands 2 units away —
 *  exactly GATHER_RADIUS — so it starts gathering on the first tick
 *  regardless of terrain/pathfinding. */
function setupStore(amount = 25) {
  const store = createGameStore(undefined, { aiSystems: [] })
  const s = () => store.getState()
  const tc = s().addBuilding({
    buildingType: 'towncenter',
    faction: 'player_1',
    position: { x: 16, y: 0, z: 16 },
  })
  expect(tc, 'TC placement failed — test world invalid').not.toBeNull()
  const nodeId = s().addResourceNode({
    resourceType: 'gold',
    position: { x: 24, y: 0, z: 24 },
    amount,
  })
  const workerId = s().addUnit({
    unitType: 'worker',
    faction: 'player_1',
    position: { x: 24, y: 0, z: 26 },
  })
  s().moveUnit(workerId, { x: 24, y: 0, z: 24 }, nodeId)
  return { store, nodeId, workerId }
}

const nodeOf = (store: ReturnType<typeof createGameStore>, id: string): ResourceNode =>
  store.getState().entitiesById.get(id) as ResourceNode

const workerOf = (store: ReturnType<typeof createGameStore>, id: string): Unit =>
  store.getState().entitiesById.get(id) as Unit

describe('Resource node depletion (#46)', () => {
  it('a node is removed from the world once its amount hits zero', () => {
    const { store, nodeId, workerId } = setupStore(6)
    const versionBefore = store.getState().entityVersion

    // 6 gold at 2/s → ~3 s of gathering + walk-in; 30 s is ample.
    simulate(store, 30)

    expect(store.getState().entitiesById.has(nodeId)).toBe(false)
    expect(store.getState().entityVersion).toBeGreaterThan(versionBefore)

    // The gatherer is released — no phantom 'gathering' on a dead node.
    const w = workerOf(store, workerId)
    expect(w.action).not.toBe('gathering')
    expect(w.targetNodeId).toBeUndefined()
  })

  it('the resource curve ends when the only node is empty', () => {
    const { store, nodeId } = setupStore(25)

    // 25 reserves > 20 inventory: the worker deposits one full load,
    // comes back, drains the rest — then the node is gone for good.
    simulate(store, 40)
    const goldAfterDepletion = store.getState().playerResources.gold
    expect(goldAfterDepletion).toBeGreaterThan(0)
    expect(store.getState().entitiesById.has(nodeId)).toBe(false)

    // Nothing left to gather → the curve is flat from here on.
    simulate(store, 40)
    expect(store.getState().playerResources.gold).toBe(goldAfterDepletion)
  })

  it('a node only gives what it holds — no phantom resources', () => {
    const { store, nodeId, workerId } = setupStore(1)
    simulate(store, 20)

    const s = store.getState()
    const w = s.entitiesById.get(workerId) as Unit
    const totalExtracted =
      w.inventory.gold + w.inventory.wood + s.playerResources.gold + s.playerResources.wood
    expect(totalExtracted).toBeCloseTo(1, 6)
    expect(s.entitiesById.has(nodeId)).toBe(false)
  })

  it('the tooltip shows the honest remaining amount', () => {
    const { store, nodeId } = setupStore(25)
    // Partial drain: ~7 s of gathering at 2/s ≈ 14 taken, still < 20
    // inventory so nothing was deposited yet.
    simulate(store, 8)

    const node = nodeOf(store, nodeId)
    expect(node.amount).toBeLessThan(25)
    const tip = tooltipFor(node)
    expect(tip).not.toBeNull()
    const shown = Number(tip!.lines[0].replace('Remaining: ', ''))
    expect(shown).toBe(Math.floor(node.amount))
    expect(shown).toBeLessThan(25)
  })

  it('nodes start with maxAmount = amount (renderer depletion scale)', () => {
    const { store, nodeId } = setupStore(42)
    const node = nodeOf(store, nodeId)
    expect(node.amount).toBe(42)
    expect(node.maxAmount).toBe(42)
  })

  it('seeded default nodes carry the 100-unit reserve', () => {
    const store = createGameStore(undefined, { aiSystems: [] })
    const id = store.getState().addResourceNode({
      resourceType: 'wood',
      position: { x: 30, y: 0, z: 30 },
    })
    const node = nodeOf(store, id)
    expect(node.amount).toBe(100)
    expect(node.maxAmount).toBe(100)
  })
})