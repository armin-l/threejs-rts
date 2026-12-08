// ============================================================
// Three.js RTS Game — MatchLogSystem
// Records notable match events (production, deposits, combat,
// tech, win/lose) and persists the LAST match to localStorage
// through the same StorageLike seam as SettingsSystem.
// Pure logic; rendering lives in components/MatchLogPanel.tsx.
// ============================================================

import type { BaseEntity, FactionValue } from '../types'
import type { StorageLike } from './SettingsSystem'

export type MatchEventType =
  | 'match_start'
  | 'building_placed'
  | 'unit_spawned'
  | 'deposit'
  | 'kill'
  | 'tech_started'
  | 'tech_researched'
  | 'match_end'

export interface MatchEvent {
  tMs: number
  type: MatchEventType
  /** Owning faction — 'draw' marks match_end events without a winner (#16). */
  faction: FactionValue | 'draw'
  detail: string
}

export interface MatchRecord {
  startedAtMs: number
  events: MatchEvent[]
}

export const MATCHLOG_STORAGE_KEY = 'rts-matchlog'
const MAX_EVENTS = 200

export class MatchLogSystem {
  private storage: StorageLike | null
  private record: MatchRecord

  constructor(storage?: StorageLike) {
    if (storage) {
      this.storage = storage
    } else {
      const g = globalThis as { localStorage?: StorageLike }
      this.storage = g.localStorage ?? null
    }
    this.record = { startedAtMs: Date.now(), events: [] }
  }

  /** Start a new match: resets the in-memory log. */
  startMatch(): void {
    this.record = { startedAtMs: Date.now(), events: [] }
    this.add('match_start', 'player_1', 'match started')
  }

  add(type: MatchEventType, faction: FactionValue | 'draw', detail: string): void {
    if (this.record.events.length >= MAX_EVENTS) return
    this.record.events.push({ tMs: Date.now(), type, faction, detail })
  }

  /** Entity-flavoured convenience wrapper. */
  addEntityEvent(type: MatchEventType, entity: BaseEntity, detail: string): void {
    this.add(type, entity.faction, detail)
  }

  getRecord(): MatchRecord {
    return this.record
  }

  /** Persist the current match as the last match. */
  save(): void {
    if (!this.storage) return
    this.storage.setItem(MATCHLOG_STORAGE_KEY, JSON.stringify(this.record))
  }

  /** Load the last persisted match; null when absent or corrupt. */
  loadLastMatch(): MatchRecord | null {
    if (!this.storage) return null
    let parsed: unknown = null
    try {
      const raw = this.storage.getItem(MATCHLOG_STORAGE_KEY)
      parsed = raw === null ? null : JSON.parse(raw)
    } catch {
      parsed = null
    }
    if (!parsed || typeof parsed !== 'object') return null
    const r = parsed as Record<string, unknown>
    if (typeof r.startedAtMs !== 'number' || !Array.isArray(r.events)) return null
    const events = r.events.filter(
      (e): e is MatchEvent =>
        !!e &&
        typeof e === 'object' &&
        typeof (e as MatchEvent).tMs === 'number' &&
        typeof (e as MatchEvent).type === 'string' &&
        typeof (e as MatchEvent).faction === 'string' &&
        typeof (e as MatchEvent).detail === 'string'
    )
    return { startedAtMs: r.startedAtMs, events }
  }
}
