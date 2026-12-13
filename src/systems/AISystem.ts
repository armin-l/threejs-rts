// ============================================================
// Three.js RTS Game — AISystem
// Rudimentary opponent (per DEVELOPMENT_PLAN.md):
//   - keeps its barracks producing warriors
//   - idle AI combat units attack the nearest player entity
//   - difficulty controls production tempo
// The store handles actual spawning; this system makes decisions.
// ============================================================

import type { Unit, Building, BaseEntity, FactionValue, BuildingTypeValue, Resources } from '../types'
import { UNIT_COMBAT_STATS } from './CombatSystem'
import { canTrainUnit } from './ProductionLogic'

export type Difficulty = 'easy' | 'normal' | 'hard'

// Production tempo per difficulty. Tuned so the first AI attack wave
// arrives late enough for a player to queue a defending army (player
// units build in 10s); a 10s AI cadence wiped out passive players in
// under a minute on the default difficulty.
const BUILD_TIME: Record<Difficulty, number> = {
  easy: 30,
  normal: 20,
  hard: 10,
}

/** Seconds between AI expansions (#14), per difficulty. */
const EXPANSION_INTERVAL: Record<Difficulty, number> = {
  easy: 90,
  normal: 60,
  hard: 30,
}

/** What the AI builds next, indexed by (its building count − 1). */
const EXPANSION_CYCLE: BuildingTypeValue[] = [
  'barracks', 'watchtower', 'barracks', 'watchtower', 'bow_caserne', 'watchtower',
]

/** Hard cap on AI buildings incl. the starting town center (#14). */
export const AI_BUILDING_CAP = 6

/** Combat damage multiplier per difficulty (applied to AI units' attackDamage) */
const DAMAGE_MULT: Record<Difficulty, number> = {
  easy: 0.7,
  normal: 1.0,
  hard: 1.3,
}

/** #75: AI worker target per difficulty — the gatherer-count dial (the
 *  issue's "einfach halten" knob instead of an abstract budget curve).
 *  More workers = more income = larger armies later; the military cadence
 *  (BUILD_TIME) and the expansion cycle are unchanged. */
export const AI_WORKER_TARGET: Record<Difficulty, number> = {
  easy: 3,
  normal: 4,
  hard: 5,
}

/** #75: AI starting purse. The player bootstraps with two seeded workers;
 *  the AI has no seeded units (the seed roster asserts exactly that), so
 *  it gets the gold equivalent of two workers to buy its first gatherers —
 *  then its economy has to pay for itself. Granted by seedWorld(). */
export const AI_START_RESOURCES: Resources = { wood: 0, gold: 100 }

/** #75: AI worker build time — parity with the player's queueProduction
 *  default (10 s), NOT BUILD_TIME[difficulty] (that dials military pace). */
export const AI_WORKER_BUILD_TIME = 10

/** #75: production wallet handed to enqueueProduction — the store's
 *  payForFaction bridge. tryPay returns false when the faction cannot
 *  afford the unit; the AI must not produce for free anymore. */
export interface AIProductionWallet {
  tryPay: (unitTypeId: string, buildingType?: BuildingTypeValue) => boolean
}

export class AISystem {
  readonly faction: FactionValue
  readonly difficulty: Difficulty
  private expansionTimer = 0

  constructor(difficulty: Difficulty = 'normal', faction: FactionValue = 'neutral_ai') {
    this.difficulty = difficulty
    this.faction = faction
  }

  /** #18: Reset the expansion timer (match restart). */
  reset(): void {
    this.expansionTimer = 0
  }

  /** Next building the AI wants, or null if not due / at cap (#14).
   *  Advances the internal timer by `dt` seconds; call `confirmBuild()`
   *  once the store actually placed the building. */
  planNextBuilding(entities: Map<string, BaseEntity>, dt: number): BuildingTypeValue | null {
    let aiBuildings = 0
    for (const e of entities.values()) {
      if (e.type === 'building' && e.faction === this.faction) aiBuildings++
    }
    if (aiBuildings >= AI_BUILDING_CAP) return null
    this.expansionTimer += dt
    if (this.expansionTimer < EXPANSION_INTERVAL[this.difficulty]) return null
    return EXPANSION_CYCLE[Math.min(aiBuildings - 1, EXPANSION_CYCLE.length - 1)]
  }

  /** Reset the expansion timer after a successful build (#14). */
  confirmBuild(): void {
    this.expansionTimer = 0
  }

  /** Enqueue one unit at each idle AI production building. #75: production
   *  is PAID — `wallet.tryPay` must confirm and deduct the cost (same
   *  checks as the player) before an item is pushed; unaffordable buildings
   *  are simply skipped. Town centers train workers until
   *  AI_WORKER_TARGET[difficulty] is reached — the gatherer cycle that
   *  funds everything else. #69/#87: the AI trains within the same faction
   *  pop cap — symmetric enforcement; the cap is rechecked right before
   *  each push (canTrainUnit counts the unfinished orders too, so later
   *  buildings respect the reservations made by earlier ones in the same
   *  loop), and a refused order is never paid for. */
  enqueueProduction(entities: Map<string, BaseEntity>, wallet: AIProductionWallet): void {
    // Count living + queued workers so several TCs don't overshoot the
    // target when their queues drain in the same tick.
    // #88: pending worker items in the faction's building queues count
    // too — previously only living workers were counted, so with three
    // living workers, one TC already training the fourth and another TC
    // idle, the idle TC paid for a fifth worker despite the target of 4.
    let aiWorkers = 0
    for (const e of entities.values()) {
      if (e.type === 'unit') {
        const u = e as Unit
        if (u.faction === this.faction && u.unitType === 'worker' && !u.dying) aiWorkers++
      } else if (e.type === 'building') {
        const b = e as Building
        if (b.faction !== this.faction) continue
        for (const item of b.productionQueue) {
          if (item.unitTypeId === 'worker') aiWorkers++
        }
      }
    }
    for (const e of entities.values()) {
      if (e.type !== 'building' || e.faction !== this.faction) continue
      const b = e as Building
      // #64: construction sites train nothing — and must not pay for it.
      if (b.state === 'site') continue
      if (b.productionQueue.length > 0) continue
      // #69/#87: faction pop cap — symmetric enforcement (the player's
      // queueProduction gates every faction the same way). Queued orders
      // reserve pop, so this recheck right before each push makes later
      // buildings respect the reservations made by earlier ones in the
      // same loop; the check cannot un-fail within a tick, so break.
      // Checked BEFORE the wallet so a refused order never charges the AI.
      if (!canTrainUnit(entities, this.faction)) break
      if (b.buildingType === 'towncenter') {
        if (aiWorkers >= AI_WORKER_TARGET[this.difficulty]) continue
        if (!wallet.tryPay('worker', 'towncenter')) continue
        b.productionQueue.push({ unitTypeId: 'worker', buildTimeSeconds: AI_WORKER_BUILD_TIME, elapsedSeconds: 0 })
        aiWorkers++
        continue
      }
      if (b.buildingType !== 'barracks' && b.buildingType !== 'bow_caserne') continue
      // #75: economy first — military buildings idle until the gatherer
      // target is met. Otherwise a starting purse buys one warrior before
      // the town center completes, and the AI can never afford its first
      // workers (no workers → no income → no army; observed as a 0-unit
      // stalemate in the sim harness).
      if (aiWorkers < AI_WORKER_TARGET[this.difficulty]) continue
      const unitTypeId = b.buildingType === 'bow_caserne' ? 'archer' : 'warrior'
      if (!wallet.tryPay(unitTypeId, b.buildingType)) continue
      b.productionQueue.push({
        unitTypeId,
        buildTimeSeconds: BUILD_TIME[this.difficulty],
        elapsedSeconds: 0,
      })
    }
  }

  /** One game tick: idle AI combat units pick the nearest player entity.
  Pathfinding itself is handled by CombatSystem once the unit is 'attacking'. */
  tick(entities: Map<string, BaseEntity>): void {
    for (const e of entities.values()) {
      if (e.type !== 'unit' || e.faction !== this.faction) continue
      const u = e as Unit
      // #28: corpses inside the death-fade window must not be re-ordered.
      if (u.dying) continue
      if (u.action !== 'idle' || !UNIT_COMBAT_STATS[u.unitType]) continue

      let best: BaseEntity | null = null
      let bestD = Infinity
      for (const t of entities.values()) {
        if (t.faction === this.faction) continue
        const d = Math.hypot(t.position.x - u.position.x, t.position.z - u.position.z)
        if (d < bestD) { bestD = d; best = t }
      }
      if (!best) continue

      u.targetId = best.id
      u.target = { ...best.position }
      u.action = 'attacking'
      u.attackDamage = Math.round(UNIT_COMBAT_STATS[u.unitType].damage * DAMAGE_MULT[this.difficulty])
    }
  }
}
