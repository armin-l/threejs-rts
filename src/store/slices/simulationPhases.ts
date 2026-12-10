/**
 * #35: tickTurn phases — simulationPhases.ts.
 * Bodies extracted verbatim from the old tickTurn; they receive everything
 * through the TickCtx handle instead of closure variables.
 */
import type { StoreApi } from 'zustand'
import type { GameState, SliceDeps, WorldHandles } from '../state'
import { GATHER_RADIUS, findBaseFor, nearestPassableCell } from '../state'
import type { Building, ResourceNode, Unit } from '../../types'
import { advanceUnit } from '../../systems/MovementSystem'
import { GATHERER_PREFERRED_NODE } from '../../systems/ProductionLogic'
import { techUiSnapshot } from '../../systems/TechTreeSystem'
export interface TickCtx {
  get: StoreApi<GameState>['getState']
  set: StoreApi<GameState>['setState']
  dt: number
  prev: GameState
  deps: SliceDeps
  world: WorldHandles
}

export function movementPhase(ctx: TickCtx): void {
  const { get, dt, prev } = ctx
  const { soundSystem, matchLogSystem, basePathfinder } = ctx.deps
  // 1) Movement: advance every moving unit along its path
  for (const e of prev.entitiesById.values()) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    advanceUnit(u, dt)

    // Arrived at base carrying inventory → deposit and head back to the node
    if (u.action === 'returning' && u.path.length === 0) {
      const carried = u.inventory.wood + u.inventory.gold
      if (carried > 0) {
        get().gatherWood(u.inventory.wood)
        get().gatherGold(u.inventory.gold)
        u.inventory = { wood: 0, gold: 0 }
        soundSystem.play('deposit')
        matchLogSystem.addEntityEvent('deposit', u, `deposited ${carried} resources`)
      }
      const node = prev.entitiesById.get(u.targetNodeId ?? '')
      // Clear the stale base target (#1): keeping targetId = base.id made
      // the unit re-enter 'attacking' the moment its new move order ended,
      // freezing the whole economy after the first deposit.
      u.targetId = undefined
      if (node && node.type === 'resource_node') {
        u.target = { ...node.position }
        u.path = basePathfinder.findPath(u.position, node.position)
        u.action = 'moving'
      } else {
        u.action = 'idle'
      }
      continue
    }

    // Arrived at target → start gathering if it's a resource node within radius
    if (u.action === 'moving' && u.path.length === 0 && u.target) {
      if (u.targetId) { u.action = 'attacking'; continue }
      const node = prev.entitiesById.get(u.targetNodeId ?? '')
      if (node && node.type === 'resource_node') {
        const d = Math.hypot(node.position.x - u.position.x, node.position.z - u.position.z)
        if (d <= GATHER_RADIUS) u.action = 'gathering'
        else u.action = 'idle'
      } else {
        u.action = 'idle'
      }
    }
  }
}

export function autoGatherPhase(ctx: TickCtx): void {
  const { get } = ctx
  // 1b) Auto-assign idle gatherers (#5): respawned workers/lumberjacks
  // must resume the economy without a command layer (which does not
  // exist yet). When commands land (Epic 2), an explicit stop order
  // will clear targetNodeId so this pass skips such units.
  for (const e of Array.from(get().entitiesById.values())) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    if (u.action !== 'idle' || u.targetNodeId || u.noAutoGather) continue
    const want = GATHERER_PREFERRED_NODE[u.unitType]
    if (!want) continue
    let bestId: string | null = null
    let bestD = Infinity
    for (const n of get().entitiesById.values()) {
      if (n.type !== 'resource_node') continue
      const node = n as ResourceNode
      if (node.resourceType !== want) continue
      const d = Math.hypot(node.position.x - u.position.x, node.position.z - u.position.z)
      if (d < bestD) { bestD = d; bestId = n.id }
    }
    if (bestId) {
      const node = get().entitiesById.get(bestId) as ResourceNode
      get().moveUnit(u.id, node.position, bestId)
    }
  }
}

export function gatheringPhase(ctx: TickCtx): void {
  const { get, dt } = ctx
  const { basePathfinder, gatheringSystem, techSystem } = ctx.deps
  // 2) Gathering: accumulate into the unit's inventory; when full, return to base
  const s = get()
  gatheringSystem.tick(s.entitiesById, s.playerResources, (u, res, amt) => {
    const room = u.maxInventoryCapacity - (u.inventory.wood + u.inventory.gold)
    // Tech bonus is per second too (#4), on the same dt basis.
    const take = Math.min(amt + techSystem.bonuses().gatherRateBonus * dt, room)
    if (take <= 0) return
    if (res === 'gold') u.inventory.gold += take
    else u.inventory.wood += take
    if (u.inventory.wood + u.inventory.gold >= u.maxInventoryCapacity) {
      const base = (u.baseId ? (s.entitiesById.get(u.baseId) as Building | undefined) : undefined) ?? findBaseFor(u.faction, s.entitiesById)
      if (base) {
        const approach = nearestPassableCell(basePathfinder, base.position) ?? base.position
        u.target = { ...approach }
        u.path = basePathfinder.findPath(u.position, approach)
        u.action = 'returning'
      } else {
        // No base to return to — credit resources directly
        if (res === 'gold') get().gatherGold(take)
        else get().gatherWood(take)
      }
    }
  }, dt)
}

export function techPhase(ctx: TickCtx): void {
  const { set, dt } = ctx
  const { soundSystem, matchLogSystem, techSystem } = ctx.deps
  // 2b) Tech research: advance the single active path (#2 — cost was
  // reserved at start, so no gold check or deduction happens here)
  const completedTier = techSystem.tickResearch(dt)
  if (completedTier || techSystem.getState().activePath !== null) {
    set((state) => ({ techUi: techUiSnapshot(state.tech.getState()) }))
  }
  if (completedTier) {
    matchLogSystem.add('tech_researched', 'player_1', `${completedTier.path} tier ${completedTier.tier}`)
    // #29: chime when a research tier completes.
    soundSystem.play('tech_researched')
  }
}
