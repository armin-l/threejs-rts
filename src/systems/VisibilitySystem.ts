/**
 * #80 (#27a): Fog of War — per-faction visibility, reimplemented as
 * CONSUMED state (the #27(b) guard removed the old dead visibility sets;
 * this version is read by the render layers, the fog overlay and the
 * minimap — see DEC-020).
 *
 * Design (issue #80 plan):
 *  - Per-type vision radii in cells: units ~5, buildings ~7, town centers
 *    ~8 (VISIBILITY_RADII).
 *  - Per-faction visibility: a cell is visible for a faction while at least
 *    one of its entities covers it (reference-counted footprints, so two
 *    overlapping sources keep a cell visible when one leaves).
 *  - INCREMENTAL revaluation: VisibilityTracker.sync() diffs the roster
 *    against its previous snapshot — only spawned/moved/demolished entities
 *    cost footprint work, a full recompute never runs per tick.
 *
 * Pure + deterministic: the tracker holds the state, the geometry helpers
 * are functions — everything here is unit-testable without a store.
 * World coordinates == cells (the game's cellSize is 1 everywhere).
 */
import type { BaseEntity, FactionValue } from '../types'

/** #80: vision radii in cells, by entity class (issue: units ~5, buildings ~7, TC ~8). */
export const VISIBILITY_RADII = {
  unit: 5,
  building: 7,
  towncenter: 8,
} as const

/** Vision radius (cells) of an entity, by type. */
export function sightRadius(e: BaseEntity): number {
  if (e.type === 'building') {
    return (e as unknown as { buildingType: string }).buildingType === 'towncenter'
      ? VISIBILITY_RADII.towncenter
      : VISIBILITY_RADII.building
  }
  return VISIBILITY_RADII.unit
}

/**
 * Cell key of a world position ("col_row"). Floor — NOT round — because
 * entity positions sit at cell CENTERS (col + 0.5): round would shift them
 * a whole cell. Matches AStarPathfinder.toGrid (round(x - 0.5) ≡ floor(x)
 * for cellSize 1) and the fog-mask pixel indexing.
 */
export function cellKey(x: number, z: number): string {
  return `${Math.floor(x)}_${Math.floor(z)}`
}

/**
 * All cell keys within `radius` (Euclidean, inclusive) around (col, row).
 * The disk is computed in cell space — cheap and exact for the small radii.
 */
export function footprintKeys(col: number, row: number, radius: number): string[] {
  const keys: string[] = []
  const r = Math.ceil(radius)
  const r2 = radius * radius
  for (let dr = -r; dr <= r; dr++) {
    for (let dc = -r; dc <= r; dc++) {
      if (dc * dc + dr * dr > r2) continue
      keys.push(`${col + dc}_${row + dr}`)
    }
  }
  return keys
}

interface SnapshotEntry {
  faction: FactionValue
  col: number
  row: number
  radius: number
}

/**
 * Incremental per-faction visibility tracker.
 *
 * `counts` maps faction → cell key → number of covering sources. A cell is
 * visible while its count > 0; entries are deleted at zero so the published
 * sets stay small. `prev` is the last synced snapshot — the diff base that
 * makes sync() incremental (spawn/move/death/demolition only).
 */
export class VisibilityTracker {
  private counts = new Map<FactionValue, Map<string, number>>()
  private prev = new Map<string, SnapshotEntry>()

  reset(): void {
    this.counts.clear()
    this.prev.clear()
  }

  private ensure(faction: FactionValue): Map<string, number> {
    let m = this.counts.get(faction)
    if (!m) {
      m = new Map()
      this.counts.set(faction, m)
    }
    return m
  }

  private apply(m: Map<string, number>, keys: string[], delta: number): void {
    for (const k of keys) {
      const n = (m.get(k) ?? 0) + delta
      if (n <= 0) m.delete(k)
      else m.set(k, n)
    }
  }

  /**
   * Incremental sync against the current roster. Returns true when any
   * visibility set actually changed — the store uses that to bump
   * visibilityVersion only on real changes (roster-like cadence, never
   * per-tick churn while units wander inside their own footprint).
   */
  sync(entities: Iterable<BaseEntity>): boolean {
    let changed = false
    const seen = new Set<string>()
    for (const e of entities) {
      seen.add(e.id)
      const faction = e.faction
      const radius = sightRadius(e)
      const col = Math.floor(e.position.x)
      const row = Math.floor(e.position.z)
      const old = this.prev.get(e.id)
      if (old && old.faction === faction && old.col === col && old.row === row && old.radius === radius) continue
      if (old) {
        // Faction switch or moved/resized: lift the old footprint, lay a new one.
        const oldM = this.ensure(old.faction)
        this.apply(oldM, footprintKeys(old.col, old.row, old.radius), -1)
        if (old.faction !== faction) changed = true
        const m = this.ensure(faction)
        this.apply(m, footprintKeys(col, row, radius), +1)
      } else {
        this.apply(this.ensure(faction), footprintKeys(col, row, radius), +1)
      }
      this.prev.set(e.id, { faction, col, row, radius })
      changed = true
    }
    // Removals (death, demolition) — delete while iterating is safe for Maps.
    for (const [id, old] of this.prev) {
      if (seen.has(id)) continue
      this.apply(this.ensure(old.faction), footprintKeys(old.col, old.row, old.radius), -1)
      this.prev.delete(id)
      changed = true
    }
    return changed
  }

  /** Visible cells of a faction as a fresh set (published to the store). */
  visibleCells(faction: FactionValue): ReadonlySet<string> {
    const m = this.counts.get(faction)
    return m ? new Set(m.keys()) : new Set()
  }

  /** Snapshot of every faction's visible cells (store publication shape). */
  snapshot(): Map<FactionValue, ReadonlySet<string>> {
    const out = new Map<FactionValue, ReadonlySet<string>>()
    for (const [faction] of this.counts) out.set(faction, this.visibleCells(faction))
    return out
  }

  /** Is a single cell visible for a faction? */
  isVisible(faction: FactionValue, col: number, row: number): boolean {
    return this.counts.get(faction)?.has(`${col}_${row}`) ?? false
  }
}

/**
 * #80: the render filter — is an entity drawn for the player?
 * Own faction always; enemies only inside the player's visible cells;
 * fog disabled (accessibility toggle, #80) reveals everything.
 */
export function isEntityRendered(
  fogEnabled: boolean,
  playerVisible: ReadonlySet<string> | undefined,
  e: BaseEntity,
): boolean {
  if (!fogEnabled) return true
  if (e.faction === 'player_1') return true
  return playerVisible?.has(cellKey(e.position.x, e.position.z)) ?? false
}