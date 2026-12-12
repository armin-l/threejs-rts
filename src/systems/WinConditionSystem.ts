// ============================================================
// Three.js RTS Game — WinConditionSystem
// Victory/defeat detection, evaluated per tick.
// Rules (per DEVELOPMENT_PLAN.md):
//   - All enemy buildings destroyed  => attacker faction wins
//   - Own town center destroyed      => that faction loses
//   - Multiple surviving opponents   => deterministic tiebreak
//     (more buildings -> more units -> more resources -> draw)
//   - Optional time limit            => score win, or draw on ties (#16)
// ============================================================

import type { BaseEntity, Building, FactionValue } from '../types'

const TOWN_CENTER = 'towncenter'

export interface WinResult {
  winner: FactionValue | 'draw' | null
  reason: 'enemy_buildings_destroyed' | 'town_center_destroyed' | 'time_limit' | null
}

/** Extra context for evaluate() — all optional, backwards compatible. */
export interface WinEvaluateOptions {
  /** Accumulated game time in seconds; enables the time-limit rule. */
  elapsedSeconds?: number
  /** Per-faction resource totals (wood + gold) used as the last tiebreak. */
  resourcesByFaction?: Partial<Record<FactionValue, number>>
}

export interface WinConditionOptions {
  /** Match ends at this game time via score comparison; unset = no limit. */
  timeLimitSeconds?: number
}

/** Lexicographic score: buildings, then units, then resources. */
type Score = [number, number, number]

function compareScore(a: Score, b: Score): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  }
  return 0
}

export class WinConditionSystem {
  /** #71: mutable — the main-menu time-limit option is plumbed through
   *  startMatch() → setTimeLimit(); the constructor option (StoreOptions)
   *  stays the harness/default path. */
  private timeLimitSeconds: number | undefined

  constructor(options: WinConditionOptions = {}) {
    this.timeLimitSeconds = options.timeLimitSeconds
  }

  /** #71: current match time limit in game seconds; undefined = no limit. */
  getTimeLimitSeconds(): number | undefined {
    return this.timeLimitSeconds
  }

  /** #71: set or clear the time limit (undefined = off). */
  setTimeLimit(seconds: number | undefined): void {
    this.timeLimitSeconds = seconds
  }

  /** Factions that have owned a town center at some point (historical). */
  private everHadTownCenter = new Set<FactionValue>()

  /** Factions that have owned at least one building (historical). A faction
   *  that never entered the game must not count as "destroyed". */
  private everHadBuilding = new Set<FactionValue>()

  /** #18: Forget match history so a restarted match begins clean. */
  reset(): void {
    this.everHadTownCenter.clear()
    this.everHadBuilding.clear()
  }

  /** Register that a faction has owned a town center (called when one is built). */
  markTownCenterOwned(faction: FactionValue): void {
    this.everHadTownCenter.add(faction)
  }

  /**
   * Evaluate victory conditions from the live entity map.
   * Returns null winner while the game is still running.
   */
  evaluate(
    entities: Map<string, BaseEntity>,
    factions: FactionValue[] = ['player_1', 'neutral_ai'],
    options: WinEvaluateOptions = {},
  ): WinResult {
    const buildingsByFaction = new Map<FactionValue, number>()
    const unitsByFaction = new Map<FactionValue, number>()
    const townCenters: FactionValue[] = []

    for (const e of Array.from(entities.values())) {
      if (e.type === 'building') {
        const b = e as Building
        buildingsByFaction.set(b.faction, (buildingsByFaction.get(b.faction) ?? 0) + 1)
        this.everHadBuilding.add(b.faction)
        if (b.buildingType === TOWN_CENTER) {
          townCenters.push(b.faction)
          this.everHadTownCenter.add(b.faction)
        }
      } else if (e.type === 'unit') {
        unitsByFaction.set(e.faction, (unitsByFaction.get(e.faction) ?? 0) + 1)
      }
    }

    const scoreOf = (f: FactionValue): Score => [
      buildingsByFaction.get(f) ?? 0,
      unitsByFaction.get(f) ?? 0,
      options.resourcesByFaction?.[f] ?? 0,
    ]

    /**
     * Deterministic winner among `candidates` by score, or 'draw' when the
     * best two are fully tied (#16 — never pick by array order).
     */
    const pickWinner = (candidates: FactionValue[]): FactionValue | 'draw' => {
      let best = candidates[0]
      let bestScore = scoreOf(best)
      let tied = false
      for (const f of candidates.slice(1)) {
        const s = scoreOf(f)
        const cmp = compareScore(s, bestScore)
        if (cmp > 0) {
          best = f
          bestScore = s
          tied = false
        } else if (cmp === 0) {
          tied = true
        }
      }
      return tied ? 'draw' : best
    }

    // Defeat: a faction's town center was destroyed (faction had buildings
    // registered but no town center remains) — only counts if the faction
    // still exists in the game (has other buildings) or had one before.
    // Victory first: a faction still in the game while all opponents have no
    // buildings. A faction that never had any building (e.g. placement of its
    // base failed) is not "destroyed" — otherwise the match would end the
    // instant it loads.
    for (const faction of factions) {
      if ((buildingsByFaction.get(faction) ?? 0) > 0) {
        const opponents = factions.filter((f) => f !== faction)
        if (
          opponents.length > 0 &&
          opponents.every(
            (f) => (buildingsByFaction.get(f) ?? 0) === 0 && this.everHadBuilding.has(f),
          )
        ) {
          return { winner: faction, reason: 'enemy_buildings_destroyed' }
        }
      }
    }

    // Defeat: a faction that HAD a town center lost its last one.
    // A faction that never owned one (e.g. an AI camp) is not defeated by
    // merely lacking a town center.
    // With several surviving opponents the winner is decided by the
    // deterministic tiebreak (#16) — not by opponents[0].
    for (const faction of factions) {
      if (this.everHadTownCenter.has(faction) && !townCenters.includes(faction)) {
        const survivors = factions.filter(
          (f) => f !== faction && (buildingsByFaction.get(f) ?? 0) > 0,
        )
        if (survivors.length > 0) {
          return { winner: pickWinner(survivors), reason: 'town_center_destroyed' }
        }
      }
    }

    // Time limit (#16): once the configured game time is reached, the
    // strongest remaining faction (buildings -> units -> resources) wins;
    // a full tie is a draw. Unset timeLimitSeconds keeps this rule off.
    if (
      this.timeLimitSeconds !== undefined &&
      options.elapsedSeconds !== undefined &&
      options.elapsedSeconds >= this.timeLimitSeconds
    ) {
      const contenders = factions.filter((f) => (buildingsByFaction.get(f) ?? 0) > 0)
      if (contenders.length === 0) return { winner: 'draw', reason: 'time_limit' }
      return { winner: pickWinner(contenders), reason: 'time_limit' }
    }

    return { winner: null, reason: null }
  }
}