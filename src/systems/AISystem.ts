// ============================================================
// Three.js RTS Game — AISystem
// Rudimentary opponent (per DEVELOPMENT_PLAN.md):
//   - keeps its barracks producing warriors
//   - idle AI combat units attack the nearest player entity
//   - difficulty controls production tempo
// The store handles actual spawning; this system makes decisions.
// ============================================================

import type { Unit, Building, BaseEntity, FactionValue, BuildingTypeValue } from '../types'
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

  /** Enqueue one unit at each idle AI production building. */
  enqueueProduction(entities: Map<string, BaseEntity>): void {
    // #69: the AI trains within the same faction pop cap — symmetric
    // enforcement (queueProduction's gates apply to every faction).
    // #87: recheck right before each push — canTrainUnit counts the
    // unfinished orders too, so later buildings respect the
    // reservations made by earlier ones in the same loop.
    for (const e of entities.values()) {
      if (e.type !== 'building' || e.faction !== this.faction) continue
      const b = e as Building
      if (b.buildingType !== 'barracks' && b.buildingType !== 'bow_caserne') continue
      if (b.productionQueue.length === 0) {
        if (!canTrainUnit(entities, this.faction)) break
        const unitTypeId = b.buildingType === 'bow_caserne' ? 'archer' : 'warrior'
        b.productionQueue.push({
          unitTypeId,
          buildTimeSeconds: BUILD_TIME[this.difficulty],
          elapsedSeconds: 0,
        })
      }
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
