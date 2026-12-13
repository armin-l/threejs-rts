/**
 * #35: tickTurn phases — simulationPhases.ts.
 * Bodies extracted verbatim from the old tickTurn; they receive everything
 * through the TickCtx handle instead of closure variables.
 */
import type { StoreApi } from 'zustand'
import type { GameState, SliceDeps, WorldHandles } from '../state'
import { GATHER_RADIUS, findBaseFor, nearestPassableCell } from '../state'
import type { Building, FactionValue, ResourceNode, Unit } from '../../types'
import { advanceUnit } from '../../systems/MovementSystem'
import { GATHERER_UNITS, countMills, effectiveInventoryCapacity } from '../../systems/ProductionLogic'
import { isRegenEligible, regenHealAmount } from '../../systems/RegenLogic'
import { separateUnits } from '../../systems/SeparationSystem'
import { techUiSnapshot } from '../../systems/TechTreeSystem'
export interface TickCtx {
  get: StoreApi<GameState>['getState']
  set: StoreApi<GameState>['setState']
  dt: number
  prev: GameState
  deps: SliceDeps
  world: WorldHandles
}

/**
 * #67/#66: push every living unit standing on a currently blocked cell out
 * to the nearest passable cell. Placement does not check units, and
 * mid-tick phases (construction/ai) can block a cell under a unit — running
 * this sweep at the start of movement AND at the end of the tick keeps the
 * invariant "no living unit stands on a blocked cell" true at all times.
 */
export function nudgeUnitsOutOfBlockedCells(ctx: TickCtx): void {
  const { deps } = ctx
  const { basePathfinder } = deps
  // Live map (not `prev`): the end-of-tick call must also catch units that
  // were SPAWNED mid-tick (productionPhase) onto a cell that is blocked.
  // During movementPhase live === prev, so the start-of-tick semantics hold.
  for (const e of ctx.get().entitiesById.values()) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    if (u.dying) continue
    const here = basePathfinder.toGrid(u.position)
    if (here && !basePathfinder.grid[here[0]][here[1]]) {
      const out = nearestPassableCell(basePathfinder, u.position)
      if (out) u.position = { x: out.x, y: u.position.y, z: out.z }
    }
  }
}

/** #75: release a gather order COMPLETELY (target, path, action). Going
 *  idle while `targetNodeId` stays set is a permanent stall: the #5
 *  auto-gather pass skips units with a target, so the worker is never
 *  reassigned. Used when a gatherer's path comes up empty short of the
 *  node (unreachable/blocked) or the target node vanished mid-walk
 *  (#46 sweep) — the same release semantics the sweep itself uses. */
function releaseGatherOrder(u: Unit): void {
  u.targetNodeId = undefined
  u.target = null
  u.path = []
  u.action = 'idle'
}

export function movementPhase(ctx: TickCtx): void {
  const { get, dt, prev } = ctx
  const { soundSystem, matchLogSystem, basePathfinder } = ctx.deps
  // #67: the grid changes mid-match (buildings placed or destroyed) while
  // units already hold paths computed against the OLD grid. Validate before
  // moving: a waypoint whose cell turned blocked triggers exactly one re-
  // path toward the order target — A* only ever returns passable cells, so
  // one repair per grid change suffices (no per-tick repath spam). The
  // nudge sweep also runs at the END of the tick (see simulationSlice):
  // mid-tick placement can block a cell under a unit after this pass ran.
  // Invariant after both passes: no living unit stands on or walks through
  // a blocked cell.
  nudgeUnitsOutOfBlockedCells(ctx)
  for (const e of prev.entitiesById.values()) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    if (u.dying) continue
    if ((u.action !== 'moving' && u.action !== 'returning') || u.path.length === 0) continue
    const next = u.path[0]
    const cell = basePathfinder.toGrid(next)
    if (cell && basePathfinder.grid[cell[0]][cell[1]]) continue // waypoint still valid
    // Blocked (or off-grid) waypoint → re-path once toward the order target.
    // An empty result means unreachable; the arrival logic below resolves
    // the state (deposit / attacking / idle) exactly like a finished path.
    u.path = basePathfinder.findPath(u.position, u.target ?? next)
  }
  // 1) Movement: advance every moving unit along its path
  for (const e of prev.entitiesById.values()) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    advanceUnit(u, dt)

    // Arrived at base carrying inventory → deposit and head back to the node
    if (u.action === 'returning' && u.path.length === 0) {
      const carried = u.inventory.wood + u.inventory.gold
      if (carried > 0) {
        // #75: deposits credit the gatherer's OWN faction pool — AI
        // workers fund aiResources, player workers playerResources.
        get().creditFaction(u.faction, u.inventory.wood, u.inventory.gold)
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
        // #75: the target node is gone — the depleted-node sweep (#46)
        // removed it while this gatherer was en route. Release completely
        // so auto-gather can reassign (see releaseGatherOrder).
        releaseGatherOrder(u)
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
        // #75: the path came up empty (unreachable/blocked — e.g. AI
        // expansion buildings ring the node) but the worker stands short
        // of the gather radius. Release completely so auto-gather retries
        // next tick; idle + targetNodeId would stall it forever.
        else releaseGatherOrder(u)
      } else {
        // #75: target node vanished mid-walk — same full release.
        releaseGatherOrder(u)
      }
    }
  }
}

export function separationPhase(ctx: TickCtx): void {
  const { get, dt, deps } = ctx
  const units: Unit[] = []
  for (const e of get().entitiesById.values()) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    if (u.dying) continue
    units.push(u)
  }
  // #68: soft separation — groups fanning out on a shared destination,
  // gatherers spreading around a node. Running AFTER movement so the
  // pass works on post-advance positions; the end-of-tick nudge sweep
  // in simulationSlice repairs any push into a blocked cell.
  separateUnits(units, deps.basePathfinder.cellSize, dt)
}

export function autoGatherPhase(ctx: TickCtx): void {
  const { get } = ctx
  // 1b) Auto-assign idle gatherers (#5): respawned workers must resume the
  // economy without a command layer (which does not exist yet). When
  // commands land (Epic 2), an explicit stop order will clear targetNodeId
  // so this pass skips such units. #82: workers harvest ANY node type —
  // the nearest node wins (DEC-011: no gold-first preference).
  // #75: AI factions get the one sanctioned exception — the issue's
  // "Gatherer-Priorität" knob. Workers (50g) and warriors (60g) cost GOLD
  // only, so a nearest-node AI parks every gatherer on one wood node and
  // its production wallet (DEC-024) never fills. AI gatherers therefore
  // split: while fewer than half of the AI's workers sit on gold, fresh
  // orders prefer the nearest gold node; the rest take the nearest wood
  // node. Stateless — recomputed from current assignments each tick, so
  // deaths/respawns rebalance automatically. The player_1 path below is
  // byte-identical to the #5/#82 behaviour (DEC-011 stands).
  const aiWorkersTotal = { n: 0, onGold: 0 }
  for (const e of get().entitiesById.values()) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    if (u.faction === 'player_1' || u.dying || !GATHERER_UNITS.has(u.unitType)) continue
    aiWorkersTotal.n++
    const tn = u.targetNodeId ? get().entitiesById.get(u.targetNodeId) : undefined
    if (tn?.type === 'resource_node' && (tn as ResourceNode).resourceType === 'gold') aiWorkersTotal.onGold++
  }
  const aiWantsGold = aiWorkersTotal.onGold < Math.ceil(aiWorkersTotal.n / 2)
  for (const e of Array.from(get().entitiesById.values())) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    if (u.action !== 'idle' || u.targetNodeId || u.noAutoGather) continue
    if (!GATHERER_UNITS.has(u.unitType)) continue
    const aiFaction = u.faction !== 'player_1'
    let bestId: string | null = null
    let bestD = Infinity
    for (const n of get().entitiesById.values()) {
      if (n.type !== 'resource_node') continue
      const rn = n as ResourceNode
      if (aiFaction) {
        if (rn.amount <= 0) continue
        if (aiWantsGold && rn.resourceType !== 'gold') continue
        if (!aiWantsGold && rn.resourceType === 'gold') continue
      }
      const d = Math.hypot(
        rn.position.x - u.position.x,
        rn.position.z - u.position.z,
      )
      if (d < bestD) { bestD = d; bestId = n.id }
    }
    if (!bestId && aiFaction) {
      // #75: no node of the preferred type left — fall back to ANY node
      // with reserves so the gatherer never idles while resources exist.
      for (const n of get().entitiesById.values()) {
        if (n.type !== 'resource_node') continue
        const rn = n as ResourceNode
        if (rn.amount <= 0) continue
        const d = Math.hypot(
          rn.position.x - u.position.x,
          rn.position.z - u.position.z,
        )
        if (d < bestD) { bestD = d; bestId = n.id }
      }
    }
    if (bestId) {
      const node = get().entitiesById.get(bestId) as ResourceNode
      get().moveUnit(u.id, node.position, bestId)
    }
  }
}

export function gatheringPhase(ctx: TickCtx): void {
  const { get, set, dt } = ctx
  const { basePathfinder, gatheringSystem, techSystem } = ctx.deps
  // 2) Gathering: accumulate into the unit's inventory; when full, return to base
  const s = get()
  const techBonuses = techSystem.bonuses()

  // #61: mill capacity bonus — counted once per faction per tick and used
  // for every capacity check below (gather room, full-inventory return,
  // depleted-node sweep). Dynamic: a destroyed mill removes the bonus.
  const millsByFaction = new Map<string, number>()
  const millCountFor = (faction: string): number => {
    let n = millsByFaction.get(faction)
    if (n === undefined) {
      n = countMills(s.entitiesById, faction as FactionValue)
      millsByFaction.set(faction, n)
    }
    return n
  }

  // #46: route a full-inventory gatherer home to deposit. Shared by the
  // inventory-full branch below and the depleted-node sweep.
  const routeToBase = (u: Unit): void => {
    const base = (u.baseId ? (s.entitiesById.get(u.baseId) as Building | undefined) : undefined) ?? findBaseFor(u.faction, s.entitiesById)
    if (base) {
      const approach = nearestPassableCell(basePathfinder, base.position) ?? base.position
      u.target = { ...approach }
      u.path = basePathfinder.findPath(u.position, approach)
      u.action = 'returning'
    } else {
      // No base to return to — credit the whole inventory directly so the
      // resources are not lost (the old code credited only the last tick's
      // take and left the unit stuck with a full inventory).
      // #75: routed through creditFaction so AI gatherers fund their pool.
      get().creditFaction(u.faction, u.inventory.wood, u.inventory.gold)
      u.inventory = { wood: 0, gold: 0 }
    }
  }

  gatheringSystem.tick(s.entitiesById, s.playerResources, (u, res, amt) => {
    const room = effectiveInventoryCapacity(u, millCountFor(u.faction)) - (u.inventory.wood + u.inventory.gold)
    // Tech bonus is per second too (#4), on the same dt basis.
    // #62: economy tech belongs to player_1 only — the AI must not profit.
    const rateBonus = u.faction === 'player_1' ? techBonuses.gatherRateBonus : 0
    let take = Math.min(amt + rateBonus * dt, room)
    // #46: a node can only give what it still holds — the take is capped by
    // the node's remaining amount, so gathering never creates phantom
    // resources, and the node drains by exactly what came out of it.
    const node = u.targetNodeId ? s.entitiesById.get(u.targetNodeId) : undefined
    if (node && node.type === 'resource_node') {
      const rn = node as ResourceNode
      take = Math.min(take, Math.max(0, rn.amount))
      if (take <= 0) return
      rn.amount = Math.max(0, rn.amount - take)
    }
    if (take <= 0) return
    if (res === 'gold') u.inventory.gold += take
    else u.inventory.wood += take
    if (u.inventory.wood + u.inventory.gold >= effectiveInventoryCapacity(u, millCountFor(u.faction))) {
      routeToBase(u)
    }
  }, dt)

  // #46: sweep nodes that hit zero this tick. A depleted node leaves the
  // world (entityVersion bump -> the renderer unmounts it); gatherers
  // attached to it are released — full ones head home to deposit, empty
  // ones go idle so the #5 auto-gather pass can pick a fresh node.
  const depleted: string[] = []
  for (const e of s.entitiesById.values()) {
    if (e.type === 'resource_node' && (e as ResourceNode).amount <= 0) depleted.push(e.id)
  }
  for (const id of depleted) {
    set((state) => {
      state.entitiesById.delete(id)
      for (const e of state.entitiesById.values()) {
        if (e.type !== 'unit') continue
        const g = e as Unit
        if (g.targetNodeId !== id) continue
        if (g.inventory.wood + g.inventory.gold >= effectiveInventoryCapacity(g, millCountFor(g.faction))) {
          routeToBase(g)
        } else {
          g.action = 'idle'
          g.targetNodeId = undefined
          g.target = null
          g.path = []
        }
      }
      return { ...state, entityVersion: state.entityVersion + 1 } // #36
    })
  }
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
    // #62: retroactive application — existing player_1 entities gain the
    // new tier's HP bonus immediately (spawn-time-only bonuses would make
    // late research useless). Bonuses are per completed tier (#62: +1 HP
    // per tier), so one tier completion = +1 max HP for the matching kind.
    if (completedTier.path === 'military' || completedTier.path === 'defense') {
      const wantUnits = completedTier.path === 'military'
      set((state) => {
        for (const e of state.entitiesById.values()) {
          if (e.faction !== 'player_1') continue // #62: player-only
          if (e.type === 'unit' && (e as Unit).dying) continue // #28: no corpse revives
          if (wantUnits ? e.type !== 'unit' : e.type !== 'building') continue
          e.maxHp += 1
          e.hp += 1 // hp was <= maxHp before, so it stays <= the new maxHp
        }
        return { ...state } // #33: fresh root reference
      })
    }
  }
}

/**
 * #65: idle units slowly recover HP — "camping/regeneration as gameplay":
 * pull a damaged unit back, let it sit idle, and it heals toward maxHp.
 * Only the 'idle' action qualifies (isRegenEligible), corpses never do,
 * and the rule is faction-agnostic so the AI benefits symmetrically.
 * heal() caps at maxHp and bumps a fresh root reference per healed unit
 * (#33), so no extra bookkeeping is needed here.
 */
export function regenPhase(ctx: TickCtx): void {
  const { get, dt } = ctx
  const heal = get().heal
  for (const e of get().entitiesById.values()) {
    if (e.type !== 'unit') continue
    const u = e as Unit
    if (!isRegenEligible(u)) continue
    heal(u.id, regenHealAmount(dt))
  }
}
