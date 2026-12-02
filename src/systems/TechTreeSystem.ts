// ============================================================
// Three.js RTS Game — Tech Tree Lite (max 3 paths)
// Three research paths: economy, military, defense.
// Each path has up to 3 tiers. Research costs gold and time;
// completed tiers apply passive bonuses to the faction.
// ============================================================

export type TechPath = 'economy' | 'military' | 'defense'

export interface TechTier {
  path: TechPath
  tier: number          // 1..3
  costGold: number
  researchSeconds: number
  /** Bonus magnitude unlocked by this tier */
  bonus: number
}

/** Max tiers per path — the "Lite" cap */
export const MAX_TIERS = 3

/** The three paths and their tier definitions */
export const TECH_TREE: Record<TechPath, TechTier[]> = {
  economy: [
    { path: 'economy', tier: 1, costGold: 20, researchSeconds: 10, bonus: 1 },
    { path: 'economy', tier: 2, costGold: 40, researchSeconds: 15, bonus: 2 },
    { path: 'economy', tier: 3, costGold: 60, researchSeconds: 20, bonus: 3 },
  ],
  military: [
    { path: 'military', tier: 1, costGold: 25, researchSeconds: 12, bonus: 1 },
    { path: 'military', tier: 2, costGold: 50, researchSeconds: 18, bonus: 2 },
    { path: 'military', tier: 3, costGold: 75, researchSeconds: 24, bonus: 3 },
  ],
  defense: [
    { path: 'defense', tier: 1, costGold: 30, researchSeconds: 14, bonus: 1 },
    { path: 'defense', tier: 2, costGold: 55, researchSeconds: 20, bonus: 2 },
    { path: 'defense', tier: 3, costGold: 80, researchSeconds: 26, bonus: 3 },
  ],
}

export interface TechState {
  /** path -> completed tier count (0..MAX_TIERS) */
  completed: Record<TechPath, number>
  /** path -> elapsed research seconds toward the next tier */
  progress: Record<TechPath, number>
}

export class TechTreeSystem {
  private state: TechState

  constructor() {
    this.state = {
      completed: { economy: 0, military: 0, defense: 0 },
      progress: { economy: 0, military: 0, defense: 0 },
    }
  }

  getState(): TechState { return this.state }

  /** Next tier for a path, or null if maxed */
  nextTier(path: TechPath): TechTier | null {
    const done = this.state.completed[path]
    if (done >= MAX_TIERS) return null
    return TECH_TREE[path][done]
  }

  /** Start research on a path's next tier. Returns true if affordable & not maxed. */
  startResearch(path: TechPath, availableGold: number): boolean {
    const tier = this.nextTier(path)
    if (!tier) return false
    if (availableGold < tier.costGold) return false
    // progress already started for this tier
    return true
  }

  /** Advance research by dt seconds for a path; returns true when a tier completes */
  tickResearch(path: TechPath, dtSeconds: number, availableGold: number): boolean {
    const tier = this.nextTier(path)
    if (!tier) return false
    if (availableGold < tier.costGold) return false
    this.state.progress[path] += dtSeconds
    if (this.state.progress[path] >= tier.researchSeconds) {
      this.state.completed[path] += 1
      this.state.progress[path] = 0
      return true
    }
    return false
  }

  /** Passive bonuses derived from completed tiers */
  bonuses() {
    return {
      gatherRateBonus: this.state.completed.economy,
      unitHpBonus: this.state.completed.military,
      buildingHpBonus: this.state.completed.defense,
    }
  }
}
