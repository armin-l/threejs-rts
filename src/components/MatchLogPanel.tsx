import * as React from 'react'
import { gameStore } from '../store/gameStore'
import { MATCHLOG_STORAGE_KEY } from '../systems/MatchLogSystem'
import { uiScaleStyle } from '../systems/SettingsSystem'

const PANEL_STYLE: React.CSSProperties = {
  position: 'absolute',
  right: 16,
  bottom: 16,
  width: 240,
  maxHeight: 220,
  overflowY: 'auto',
  background: 'rgba(20, 24, 28, 0.85)',
  color: '#e8e8e8',
  borderRadius: 8,
  padding: 10,
  fontFamily: 'system-ui, sans-serif',
  fontSize: 12,
}

const TITLE_STYLE: React.CSSProperties = {
  margin: '0 0 6px',
  fontSize: 13,
  fontWeight: 600,
}

const ROW_STYLE: React.CSSProperties = {
  display: 'flex',
  gap: 6,
  padding: '2px 0',
  borderBottom: '1px solid rgba(255,255,255,0.08)',
}

/**
 * Match log panel: shows the events of the current match, or the last
 * persisted match (localStorage `rts-matchlog`) once the game is over.
 */
export const MatchLogPanel: React.FC = () => {
  const state = gameStore()
  // #18: Toggleable from the game-over banner ("Match-Log ansehen").
  if (!state.matchLogOpen) return null
  const current = state.matchLog.getRecord()
  const last = state.phaseConfig.phase === 'gameover' ? state.matchLog.loadLastMatch() : null
  const events = last && last.events.length > 0 ? last.events : current.events
  const uiScale = state.settings.settings.accessibility.uiScale

  return (
    <div style={{ ...PANEL_STYLE, ...uiScaleStyle(uiScale) }} data-testid="match-log">
      <p style={TITLE_STYLE}>{last ? 'Last match' : 'Match log'}</p>
      {events.length === 0 && <div style={{ opacity: 0.6 }}>No events yet.</div>}
      {events.map((e, i) => (
        <div key={i} style={ROW_STYLE}>
          <span style={{ opacity: 0.6, flex: '0 0 42px' }}>
            {new Date(e.tMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
          <span>{e.type}: {e.detail}</span>
        </div>
      ))}
    </div>
  )
}

export default MatchLogPanel

// Keep the storage key referenced for consumers that want to clear it manually.
export const MATCHLOG_KEY = MATCHLOG_STORAGE_KEY
