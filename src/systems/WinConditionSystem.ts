// ============================================================
// Three.js RTS Game — WinConditionSystem
// Victory/defeat detection, evaluated per tick.
// Rules (per DEVELOPMENT_PLAN.md):
//   - All enemy buildings destroyed  => attacker faction wins
//   - Own town center destroyed      => that faction loses
// ============================================================

import type { BaseEntity, Building, FactionValue } from '../types'

const TOWN_CENTER = 'towncenter'

export interface WinResult {
  winner: FactionValue | null
  reason: 'enemy_buildings_destroyed' | 'town_center_destroyed' | null
}

export class WinConditionSystem {
  /** Factions that have owned a town center at some point (historical). */
  private everHadTownCenter = new Set<FactionValue>()

  /** Factions that have owned at least one building (historical). A faction
   *  that never entered the game must not count as "destroyed". */
  private everHadBuilding = new Set<FactionValue>()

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
  ): WinResult {
    const buildingsByFaction = new Map<FactionValue, number>()
    const townCenters: FactionValue[] = []

    for (const e of Array.from(entities.values())) {
      if (e.type !== 'building') continue
      const b = e as Building
      buildingsByFaction.set(b.faction, (buildingsByFaction.get(b.faction) ?? 0) + 1)
      this.everHadBuilding.add(b.faction)
      if (b.buildingType === TOWN_CENTER) {
        townCenters.push(b.faction)
        this.everHadTownCenter.add(b.faction)
      }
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
    for (const faction of factions) {
      if (this.everHadTownCenter.has(faction) && !townCenters.includes(faction)) {
        const opponents = factions.filter((f) => f !== faction)
        if (opponents.some((f) => (buildingsByFaction.get(f) ?? 0) > 0)) {
          return { winner: opponents[0], reason: 'town_center_destroyed' }
        }
      }
    }

    return { winner: null, reason: null }
  }
}
