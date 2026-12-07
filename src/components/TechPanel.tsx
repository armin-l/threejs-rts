// ============================================================
// Three.js RTS Game — Tech / Research Panel (#2, decision (a))
// Exactly one active research path, manually startable, cost
// reserved at start, progress bar for the active research.
// Thin rendering layer over TechTreeSystem via store.techUi.
// ============================================================

import * as React from 'react'
import { gameStore } from '../store/gameStore'
import { TECH_TREE, MAX_TIERS, type TechPath } from '../systems/TechTreeSystem'
import { uiScaleStyle } from '../systems/SettingsSystem'

const PATHS: TechPath[] = ['economy', 'military', 'defense']

const LABELS: Record<TechPath, string> = {
  economy: 'Economy',
  military: 'Military',
  defense: 'Defense',
}

const EFFECTS: Record<TechPath, string> = {
  economy: '+1 gather/s per tier',
  military: '+1 unit HP per tier',
  defense: '+1 building HP per tier',
}

const PANEL_STYLE: React.CSSProperties = {
  position: 'absolute', top: 260, left: 12, width: 240,
  padding: '12px 14px',
  backgroundColor: 'rgba(15,15,25,0.92)',
  borderRadius: '10px',
  color: '#e0e0e0',
  fontFamily: 'monospace',
  fontSize: 12,
  boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
  userSelect: 'none',
}

const BTN_STYLE: React.CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '5px 8px',
  marginTop: 4,
  border: '1px solid rgba(255,255,255,0.25)',
  borderRadius: 6,
  background: 'rgba(70,110,200,0.7)',
  color: '#fff',
  fontFamily: 'monospace',
  fontSize: 11,
  fontWeight: 700,
  cursor: 'pointer',
  textAlign: 'left',
}

const BTN_DISABLED: React.CSSProperties = {
  ...BTN_STYLE,
  background: 'rgba(60,60,70,0.6)',
  color: '#888',
  cursor: 'not-allowed',
}

export const TechPanel: React.FC = () => {
  // Primitive/stable selectors: re-renders only when techUi or gold change
  const techUi = gameStore((s) => s.techUi)
  const gold = gameStore((s) => s.playerResources.gold)
  const uiScale = gameStore((s) => s.settings.settings.accessibility.uiScale)
  const startResearch = gameStore((s) => s.startResearch)

  return (
    <div style={{ ...PANEL_STYLE, ...uiScaleStyle(uiScale) }} className="rts-tech-panel">
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Research</div>
      {PATHS.map((path) => {
        const done = techUi.completed[path]
        const maxed = done >= MAX_TIERS
        const tier = maxed ? null : TECH_TREE[path][done]
        const active = techUi.activePath === path
        const anyActive = techUi.activePath !== null
        const affordable = tier !== null && gold >= tier.costGold
        const canStart = !maxed && !anyActive && affordable
        const progressPct =
          active && tier
            ? Math.min(100, Math.round((techUi.activeProgress / tier.researchSeconds) * 100))
            : 0
        return (
          <div key={path} style={{ margin: '6px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontWeight: 700 }}>{LABELS[path]}</span>
              <span style={{ opacity: 0.8 }}>{done}/{MAX_TIERS}</span>
            </div>
            <div style={{ fontSize: 10, opacity: 0.7 }}>{EFFECTS[path]}</div>
            {active && tier && (
              <div style={{ marginTop: 4 }}>
                <div
                  style={{
                    height: 8, borderRadius: 4,
                    background: 'rgba(255,255,255,0.15)', overflow: 'hidden',
                  }}
                >
                  <div
                    data-testid="tech-progress"
                    style={{ height: '100%', width: `${progressPct}%`, background: '#4a9eff' }}
                  />
                </div>
                <div style={{ fontSize: 10, marginTop: 2 }}>
                  Researching tier {tier.tier} — {progressPct}%
                </div>
              </div>
            )}
            {!maxed && tier && (
              <button
                aria-label={`${LABELS[path]} research`}
                style={canStart ? BTN_STYLE : BTN_DISABLED}
                disabled={!canStart}
                onClick={() => startResearch(path)}
              >
                Research tier {tier.tier} — {tier.costGold}g / {tier.researchSeconds}s
              </button>
            )}
            {maxed && (
              <div style={{ fontSize: 10, opacity: 0.7, marginTop: 4 }}>All tiers complete</div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export default TechPanel