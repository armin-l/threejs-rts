// ============================================================
// Three.js RTS — Main Menu (#19)
// Full-screen DOM overlay shown while phase === 'menu': title,
// difficulty choice, optional terrain seed, controls overview and
// the Start button. The simulation stays frozen until Start is
// clicked (tickTurn guard in the store).
// ============================================================

import { useState, type CSSProperties } from 'react'
import { gameStore } from '../store/gameStore'
import type { Difficulty } from '../systems/AISystem'

const DIFFICULTIES: { value: Difficulty; label: string; hint: string }[] = [
  { value: 'easy', label: 'Leicht', hint: 'Langsamer KI-Aufbau, 0.7x Schaden' },
  { value: 'normal', label: 'Normal', hint: 'Ausgewogener Gegner' },
  { value: 'hard', label: 'Schwer', hint: 'Schneller KI-Aufbau, 1.3x Schaden' },
]

// #79: map-size presets. The store default (50) stays the calibration
// target for the test suite and the balancing sim; the menu offers the
// three presets from the issue and defaults to Mittel (96) — the old
// 50×50 map starved the economy and left no room for expansion.
const MAP_SIZES: { value: number; label: string; hint: string }[] = [
  { value: 64, label: 'Klein', hint: '64×64 — schnell und engag' },
  { value: 96, label: 'Mittel', hint: '96×96 — ausgewogen, Raum für Expansion' },
  { value: 128, label: 'Groß', hint: '128×128 — viele Ressourcen, lange Matches' },
]

// #71: time-limit presets (null = "Aus"). A limit ends the match at the
// given game time; the winner is then decided by the #16 tiebreak order
// (Gebäude → Einheiten → Ressourcen). The default stays "Aus" so the
// historical behaviour (and the test harness) is unchanged.
const TIME_LIMITS: { value: number | null; label: string; hint: string }[] = [
  { value: null, label: 'Aus', hint: 'Kein Zeitlimit — das Match läuft, bis eine Basis fällt' },
  { value: 600, label: '10 Min', hint: 'Match-Ende nach 10 Minuten; Tiebreak: Gebäude → Einheiten → Ressourcen' },
  { value: 1200, label: '20 Min', hint: 'Match-Ende nach 20 Minuten; Tiebreak: Gebäude → Einheiten → Ressourcen' },
  { value: 1800, label: '30 Min', hint: 'Match-Ende nach 30 Minuten; Tiebreak: Gebäude → Einheiten → Ressourcen' },
]

const choiceStyle = (active: boolean): CSSProperties => ({
  flex: 1,
  padding: '10px 0',
  borderRadius: 8,
  cursor: 'pointer',
  fontSize: 14,
  fontWeight: 600,
  background: active ? '#2f6feb' : '#1d2634',
  color: active ? '#ffffff' : '#c6d0de',
  border: active ? '1px solid #2f6feb' : '1px solid #2a3444',
})

const panelStyle: CSSProperties = {
  width: 440,
  maxWidth: '92vw',
  maxHeight: '92vh',
  overflowY: 'auto',
  padding: '26px 30px',
  borderRadius: 12,
  background: '#141a24',
  border: '1px solid #2a3444',
  boxShadow: '0 12px 40px rgba(0, 0, 0, 0.5)',
  display: 'flex',
  flexDirection: 'column',
  gap: 18,
  color: '#e8edf4',
}

const sectionLabelStyle: CSSProperties = {
  fontSize: 12,
  textTransform: 'uppercase',
  letterSpacing: 1,
  color: '#93a0b4',
  marginBottom: 8,
}

export const MainMenu = () => {
  const startMatch = gameStore((s) => s.startMatch)
  const [difficulty, setDifficulty] = useState<Difficulty>('normal')
  const [mapSize, setMapSize] = useState(96)
  // #71: time-limit choice in game seconds; null = "Aus" (no limit).
  const [timeLimit, setTimeLimit] = useState<number | null>(null)
  const [seedText, setSeedText] = useState('')

  const onStart = () => {
    const trimmed = seedText.trim()
    let seed: number | undefined
    if (trimmed !== '') {
      const parsed = Number(trimmed)
      if (Number.isFinite(parsed)) seed = Math.trunc(parsed)
    }
    startMatch({ difficulty, seed, mapSize, timeLimitSeconds: timeLimit })
  }

  return (
    <div
      data-testid="rts-main-menu"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(8, 12, 18, 0.82)',
        fontFamily: 'inherit',
      }}
    >
      <div style={panelStyle}>
        <div>
          <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: 0.5 }}>Three.js RTS</div>
          <div style={{ fontSize: 13, color: '#93a0b4', marginTop: 4 }}>
            Sammeln, bauen, bekämpfen — zerstöre die feindliche Basis.
          </div>
        </div>

        <div>
          <div style={sectionLabelStyle}>Schwierigkeit</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {DIFFICULTIES.map((d) => (
              <button
                key={d.value}
                type="button"
                data-testid={`menu-difficulty-${d.value}`}
                aria-pressed={difficulty === d.value}
                onClick={() => setDifficulty(d.value)}
                style={choiceStyle(difficulty === d.value)}
              >
                {d.label}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: '#7d8a9e', marginTop: 6 }}>
            {DIFFICULTIES.find((d) => d.value === difficulty)?.hint}
          </div>
        </div>

        <div>
          <div style={sectionLabelStyle}>Kartengröße</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {MAP_SIZES.map((m) => (
              <button
                key={m.value}
                type="button"
                data-testid={`menu-mapsize-${m.value}`}
                aria-pressed={mapSize === m.value}
                onClick={() => setMapSize(m.value)}
                style={choiceStyle(mapSize === m.value)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: '#7d8a9e', marginTop: 6 }}>
            {MAP_SIZES.find((m) => m.value === mapSize)?.hint}
          </div>
        </div>

        <div>
          <div style={sectionLabelStyle}>Zeitlimit</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {TIME_LIMITS.map((t) => (
              <button
                key={t.label}
                type="button"
                data-testid={`menu-timelimit-${t.value ?? 'off'}`}
                aria-pressed={timeLimit === t.value}
                onClick={() => setTimeLimit(t.value)}
                style={choiceStyle(timeLimit === t.value)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: '#7d8a9e', marginTop: 6 }}>
            {TIME_LIMITS.find((t) => t.value === timeLimit)?.hint}
          </div>
        </div>

        <div>
          <label style={sectionLabelStyle} htmlFor="menu-seed">
            Seed (optional)
          </label>
          <input
            id="menu-seed"
            data-testid="menu-seed-input"
            value={seedText}
            onChange={(e) => setSeedText(e.target.value)}
            placeholder="z. B. 4242"
            style={{
              width: '100%',
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid #2a3444',
              background: '#0e141d',
              color: '#e8edf4',
              fontSize: 14,
              boxSizing: 'border-box',
            }}
          />
        </div>

        <button
          type="button"
          data-testid="menu-start"
          onClick={onStart}
          style={{
            padding: '12px 0',
            borderRadius: 8,
            border: 'none',
            background: '#2f9e44',
            color: '#ffffff',
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Start
        </button>

        <div style={{ fontSize: 12, color: '#7d8a9e', lineHeight: 1.7 }}>
          <div style={{ ...sectionLabelStyle, marginBottom: 4 }}>Steuerung</div>
          Linksklick: auswählen · Ziehen: Box-Select · Rechtsklick: Befehl
          · Rechts-Drag: Kamera · Rad: Zoom · Strg+1–9: Kontrollgruppen
        </div>
      </div>
    </div>
  )
}

export default MainMenu