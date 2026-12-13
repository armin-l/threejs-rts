/**
 * #35: tickTurn phases — simulationWarPhases.ts.
 * Bodies extracted verbatim from the old tickTurn; they receive everything
 * through the TickCtx handle instead of closure variables.
 */
import { findBaseFor, nearestPassableCell, uid } from '../state'
import type { Building, Unit, Projectile } from '../../types'
import { fadedCorpses, markDying, pruneFlashes, startFlash } from '../../systems/HitFeedback'
import { decideAggro } from '../../systems/AggroLogic'
import { GATHERER_UNITS } from '../../systems/ProductionLogic'
import type { TickCtx } from './simulationPhases'

/** #28/#47: shared kill resolution — direct hits (combatPhase onKill) and
 *  projectile impacts use the exact same cleanup so neither path can leak
 *  (buildings delete instantly + bump entityVersion, units fade out). */
function applyKill(ctx: TickCtx, deadId: string): void {
  const { get, set } = ctx
  const { matchLogSystem, placementSystem } = ctx.deps
  const dead = get().entitiesById.get(deadId)
  if (dead) matchLogSystem.addEntityEvent('kill', dead, `${dead.type} destroyed`)
  if (dead && dead.type === 'building') {
    // Buildings keep the instant delete (no fade recipe yet).
    placementSystem.remove(deadId)
    set((state) => {
      state.entitiesById.delete(deadId)
      state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== deadId)
      return { ...state, entityVersion: state.entityVersion + 1 } // #33 + #36
    })
    return
  }
  // #28: units fade out — mark dying (state reset so no system picks
  // the corpse back up), drop its flash entry, sweep in tickTurn.
  set((state) => {
    const u = state.entitiesById.get(deadId)
    if (u && u.type === 'unit') markDying(u as Unit, state.matchElapsedSeconds)
    state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== deadId)
    if (state.unitFlashes[deadId] !== undefined) {
      const rest = { ...state.unitFlashes }
      delete rest[deadId]
      return { ...state, unitFlashes: rest }
    }
    return state
  })
}

/**
 * #66: aggro/retaliation when a hit lands. The decision is the pure rule
 * in AggroLogic; the application lives here: combat-capable units get an
 * attack order against the attacker (reusing attackUnit incl. the #12
 * faction guard and its pathing), gatherers are routed to their nearest
 * base through the 'returning' branch — with the node target cleared so
 * they do not walk back into the danger zone after depositing.
 */
function applyAggro(ctx: TickCtx, targetId: string, attackerId: string): void {
  const { get, set } = ctx
  const { basePathfinder } = ctx.deps
  const decision = decideAggro(
    get().entitiesById.get(targetId),
    get().entitiesById.get(attackerId),
    GATHERER_UNITS,
  )
  if (decision.kind === 'retaliate') {
    get().attackUnit(targetId, decision.targetId)
    return
  }
  if (decision.kind !== 'flee') return
  set((state) => {
    const e = state.entitiesById.get(targetId)
    if (!e || e.type !== 'unit') return state
    const u = e as Unit
    const base = (u.baseId ? (state.entitiesById.get(u.baseId) as Building | undefined) : undefined)
      ?? findBaseFor(u.faction, state.entitiesById)
    if (!base) return state // no home to run to — stand ground, economy sweeps handle the rest
    const approach = nearestPassableCell(basePathfinder, base.position) ?? base.position
    u.target = { ...approach }
    u.path = basePathfinder.findPath(u.position, approach)
    u.action = 'returning'
    u.targetNodeId = undefined // do not walk back to the node after depositing
    return { ...state } // #33: fresh root reference
  })
}

export function combatPhase(ctx: TickCtx): void {
  const { get, set } = ctx
  const { soundSystem, basePathfinder, combatSystem } = ctx.deps
  // 3) Combat: resolve attacks/cooldowns
  const c = get()
  combatSystem.tick(c.entitiesById, basePathfinder, Date.now(), {
    onHit: (targetId, attackerId, damage) => {
      soundSystem.play(damage >= 15 ? 'kill' : 'hit')
      // #28: hit flash — the defender's material pops emissive for
      // ~100 ms of SIM time (freezes while paused, like everything else).
      set((state) => ({ unitFlashes: startFlash(state.unitFlashes, targetId, state.matchElapsedSeconds) }))
      // #66: the victim reacts — combat units fight back, gatherers flee.
      applyAggro(ctx, targetId, attackerId)
    },
    onKill: (deadId) => applyKill(ctx, deadId),
    onProjectile: (launch) => {
      // #47: ranged shot — schedule the arrow. Damage lands in
      // projectilePhase after the flight time; the time base is
      // matchElapsedSeconds (sim time), so pausing freezes the flight and
      // the dt clamp can't teleport the impact.
      const launchedAtS = get().matchElapsedSeconds
      set((state) => ({
        projectiles: [...state.projectiles, { ...launch, id: uid(), launchedAtS }],
      }))
    },
  })
}

export function projectilePhase(ctx: TickCtx): void {
  const { get, set } = ctx
  const { soundSystem } = ctx.deps
  // #47: land arrows whose flight time has elapsed. Hits resolve exactly
  // like direct combat (same sound/flash/kill rules), just delayed — the
  // shot is ballistic: it hits the target wherever the target is now.
  const inFlight = get().projectiles
  if (inFlight.length === 0) return
  const simS = get().matchElapsedSeconds
  const landed: Projectile[] = []
  const remaining: Projectile[] = []
  for (const p of inFlight) {
    if (simS >= p.launchedAtS + p.durationMs / 1000) landed.push(p)
    else remaining.push(p)
  }
  if (landed.length === 0) return
  set(() => ({ projectiles: remaining }))

  for (const p of landed) {
    const target = get().entitiesById.get(p.targetId)
    // Target gone (or already a corpse) mid-flight → the shot fizzles.
    if (!target || target.hp <= 0) continue
    target.hp = Math.max(target.hp - p.damage, 0)
    soundSystem.play(p.damage >= 15 ? 'kill' : 'hit')
    set((state) => ({ unitFlashes: startFlash(state.unitFlashes, p.targetId, state.matchElapsedSeconds) }))
    if (target.hp <= 0) applyKill(ctx, p.targetId)
    else applyAggro(ctx, p.targetId, p.sourceId) // #66: arrow hits aggro too
  }
}

export function corpseSweepPhase(ctx: TickCtx): void {
  const { get, set } = ctx
  // #28: sweep fully faded corpses and prune expired hit flashes — the
  // flash/corpse state must not leak over a long match (acceptance).
  const simNow = get().matchElapsedSeconds
  const corpses = fadedCorpses(get().entitiesById.values(), simNow)
  const flashes = pruneFlashes(get().unitFlashes, simNow)
  if (corpses.length > 0 || flashes !== get().unitFlashes) {
    set((state) => {
      for (const id of corpses) {
        state.entitiesById.delete(id)
        state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== id)
      }
      return {
        ...state,
        unitFlashes: flashes,
        // #36: corpses left the roster — bump so the layers unmount them.
        entityVersion: corpses.length > 0 ? state.entityVersion + 1 : state.entityVersion,
      }
    })
  }
}

export function aiPhase(ctx: TickCtx): void {
  const { get, dt, prev, world } = ctx
  const { placementSystem } = ctx.deps
  // 4) AI: per system — enqueue production, decide targets for idle
  // combat units, then run the expansion cycle (#14). addBuilding runs
  // the placement guard, so water/mountain cells are rejected; the
  // timer only resets on a successful build.
  for (const aiSystem of world.aiSystems) {
    // #75: AI production is paid from the faction's own resource pool —
    // the wallet bridges AISystem to payForFaction (same cost checks as
    // the player); unaffordable buildings are simply skipped.
    const faction = aiSystem.faction
    aiSystem.enqueueProduction(prev.entitiesById, {
      tryPay: (unitTypeId, buildingType) => get().payForFaction(faction, unitTypeId, buildingType),
    })
    aiSystem.tick(prev.entitiesById)

    const plannedType = aiSystem.planNextBuilding(prev.entitiesById, dt)
    if (!plannedType) continue
    const aiTc = [...get().entitiesById.values()].find(
      (e) =>
        e.type === 'building' &&
        e.faction === aiSystem.faction &&
        (e as Building).buildingType === 'towncenter',
    )
    if (!aiTc) {
      aiSystem.confirmBuild() // no TC to expand from — don't stall the timer
      continue
    }
    const spot = placementSystem.nearestFreeSpot(aiTc.position)
    const builtId = spot
      ? get().addBuilding({ buildingType: plannedType, position: spot, faction: aiSystem.faction })
      : null
    if (builtId) {
      aiSystem.confirmBuild()
      // addBuilding already logs 'building_placed' for the entity.
    }
  }
}

export function constructionPhase(ctx: TickCtx): void {
  const { get, dt } = ctx
  // #64: advance construction sites — drain buildRemaining by the sim dt;
  // on completion the building goes to full HP. Sites are attacked like
  // any building (combatPhase) but stay non-functional until finished.
  for (const e of Array.from(get().entitiesById.values())) {
    if (e.type !== 'building') continue
    const b = e as Building
    if (b.state !== 'site') continue
    b.buildRemaining = (b.buildRemaining ?? 0) - dt
    if (b.buildRemaining <= 0) {
      b.state = 'done'
      b.buildRemaining = 0
      b.hp = b.maxHp
    }
  }
}

export function productionPhase(ctx: TickCtx): void {
  const { get, dt } = ctx
  const { matchLogSystem, basePathfinder, soundSystem } = ctx.deps
  // 5) Production: advance queues and spawn completed units
  for (const e of Array.from(get().entitiesById.values())) {
    if (e.type !== 'building') continue
    const b = e as Building
    // #64: construction sites don't train — the gate covers the AI's
    // direct queue pushes as well (queueProduction refuses sites too).
    if (b.state === 'site') continue
    if (b.productionQueue.length === 0) continue
    for (const item of b.productionQueue) {
      item.elapsedSeconds += dt
      if (item.elapsedSeconds >= item.buildTimeSeconds && !item.completedAt) {
        item.completedAt = Date.now()
        const spawnPos = nearestPassableCell(basePathfinder, b.position) ?? { ...b.position }
        const newUnitId = get().addUnit({
          unitType: (item.unitTypeId ?? 'warrior') as Unit['unitType'],
          faction: b.faction,
          position: spawnPos,
          baseId: b.id,
        })
        // #10: a building with a rally point sends its fresh units there.
        const rally = get().rallyPoints[b.id]
        if (rally) get().moveUnit(newUnitId, rally)
        matchLogSystem.addEntityEvent('unit_spawned', b, item.unitTypeId ?? 'warrior')
        // #72: production completion is audible (SOUND_PROFILES already had it).
        soundSystem.play('production')
      }
    }
    b.productionQueue = b.productionQueue.filter((i) => i.completedAt === undefined)
  }
}

export function winConditionPhase(ctx: TickCtx): void {
  const { get, set } = ctx
  const { soundSystem, matchLogSystem } = ctx.deps
  // 6) Win condition
  // #88: route through the store action — the former inline evaluate
  // passed player resources only, so the #16 resource tiebreak never saw
  // the AI pools (aiResources) and could pick the wrong side on equal
  // building/unit scores (richer AI losing the time-limit tiebreak).
  const result = get().evaluateWin()
  if (result.winner) {
    matchLogSystem.add('match_end', result.winner, result.reason ?? 'match ended')
    matchLogSystem.save()
    // #29: deep tone when the match decides.
    soundSystem.play('gameover')
    set((state) => {
      // ?? undefined: winner/reason are typed nullable although the
      // truthiness guard excludes null at runtime; PhaseConfig wants undefined.
      state.phaseConfig = { phase: 'gameover', winner: result.winner ?? undefined, reason: result.reason ?? undefined }
      return state
    })
  }
}
