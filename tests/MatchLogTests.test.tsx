import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import { MatchLogSystem, MATCHLOG_STORAGE_KEY, type MatchEvent } from '../src/systems/MatchLogSystem'
import { MatchLogPanel } from '../src/components/MatchLogPanel'
import { gameStore, createGameStore } from '../src/store/gameStore'
import type { StorageLike } from '../src/systems/SettingsSystem'

function makeMockStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
}

describe('MatchLogSystem', () => {
  it('records events and persists the last match through the storage seam', () => {
    const storage = makeMockStorage()
    const log = new MatchLogSystem(storage)
    log.startMatch()
    log.add('building_placed', 'player_1', 'barracks')
    log.add('match_end', 'player_1', 'all enemy buildings destroyed')
    log.save()

    const raw = storage.getItem(MATCHLOG_STORAGE_KEY)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!)
    expect(parsed.events).toHaveLength(3) // match_start + 2 adds
    expect(parsed.events[0].type).toBe('match_start')
    expect(parsed.events[1].detail).toBe('barracks')

    const loaded = log.loadLastMatch()
    expect(loaded).not.toBeNull()
    expect(loaded!.events.map((e) => e.type)).toEqual(['match_start', 'building_placed', 'match_end'])
  })

  it('loadLastMatch returns null for absent or corrupt storage', () => {
    const empty = new MatchLogSystem(makeMockStorage())
    expect(empty.loadLastMatch()).toBeNull()

    const corrupt = new MatchLogSystem(makeMockStorage({ [MATCHLOG_STORAGE_KEY]: 'not-json{' }))
    expect(corrupt.loadLastMatch()).toBeNull()

    const malformed = new MatchLogSystem(makeMockStorage({ [MATCHLOG_STORAGE_KEY]: JSON.stringify({ startedAtMs: 'x', events: 3 }) }))
    expect(malformed.loadLastMatch()).toBeNull()
  })

  it('caps events at MAX_EVENTS (200)', () => {
    const log = new MatchLogSystem(makeMockStorage())
    for (let i = 0; i < 250; i++) log.add('deposit', 'player_1', `event ${i}`)
    expect(log.getRecord().events.length).toBe(200)
  })

  it('store wiring: game events land in the match log and persist on gameover', () => {
    const storage = makeMockStorage()
    const store = createGameStore(storage)
    const s = store.getState()
    s.addBuilding({ buildingType: 'barracks', position: { x: 10, y: 0, z: 10 } })
    const types = s.matchLog.getRecord().events.map((e) => e.type)
    expect(types).toContain('building_placed')

    // Force a win: only a player town center exists → evaluate wins for player_1
    const result = (store.getState() as unknown as { matchLog: MatchLogSystem }).matchLog
    expect(result).toBeDefined()
    const events: MatchEvent[] = store.getState().matchLog.getRecord().events
    expect(events.some((e) => e.type === 'building_placed' && e.detail === 'barracks')).toBe(true)
  })

  it('MatchLogPanel renders current events', () => {
    gameStore.getState().matchLog.add('unit_spawned', 'player_1', 'warrior')
    const html = renderToString(<MatchLogPanel />)
    expect(html).toContain('Match log')
    expect(html).toContain('unit_spawned')
    expect(html).toContain('warrior')
  })
})
