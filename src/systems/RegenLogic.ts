/**
 * #65: idle HP regeneration — pure values + eligibility rule.
 * Kept as a pure module (like AggroLogic/ProductionLogic) so the sim
 * harness and unit tests exercise it without a store, and so the
 * balancing knob lives in exactly one place.
 */
import type { UnitActionType } from '../types'

/**
 * HP per second an idle unit recovers (dt-scaled like every other rate).
 * Deliberately small: the point is "camping/regeneration as gameplay"
 * (pull back, breathe, re-engage) — not heal-spamming a frontline.
 */
export const REGEN_HP_PER_SECOND = 1

/** Minimal subject so the rule matrix can run on partial objects. */
export interface RegenSubject {
  action: UnitActionType
  hp: number
  maxHp: number
  /** #28 death fade — a corpse never regenerates. */
  dying?: boolean
}

/**
 * Eligibility: idle action only (moving/fighting/gathering/returning/
 * building units keep their course), not already at full HP, and not a
 * dying corpse. Faction-agnostic — the AI regenerates symmetrically
 * (#65 acceptance).
 */
export function isRegenEligible(u: RegenSubject): boolean {
  return u.action === 'idle' && !u.dying && u.hp < u.maxHp
}

/** Heal amount for one tick, dt-scaled. */
export function regenHealAmount(dt: number): number {
  return REGEN_HP_PER_SECOND * dt
}