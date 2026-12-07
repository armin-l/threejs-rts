// ============================================================
// Three.js RTS Game — AISystem
// Rudimentary opponent (per DEVELOPMENT_PLAN.md):
//   - keeps its barracks producing warriors
//   - idle AI combat units attack the nearest player entity
//   - difficulty controls production tempo
// The store handles actual spawning; this system makes decisions.
// ============================================================

import type { Unit, Building, BaseEntity, FactionValue } from '../types'
import { UNIT_COMBAT_STATS } from './CombatSystem'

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

/** Combat damage multiplier per difficulty (applied to AI units' attackDamage) */
const DAMAGE_MULT: Record<Difficulty, number> = {
  easy: 0.7,
  normal: 1.0,
  hard: 1.3,
}

export class AISystem {
  readonly faction: FactionValue
  readonly difficulty: Difficulty

  constructor(difficulty: Difficulty = 'normal', faction: FactionValue = 'neutral_ai') {
    this.difficulty = difficulty
    this.faction = faction
  }

  /** Enqueue one unit at each idle AI production building. */
  enqueueProduction(entities: Map<string, BaseEntity>): void {
    for (const e of entities.values()) {
      if (e.type !== 'building' || e.faction !== this.faction) continue
      const b = e as Building
      if (b.buildingType !== 'barracks' && b.buildingType !== 'bow_caserne') continue
      if (b.productionQueue.length === 0) {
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
