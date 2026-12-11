// ============================================================
// Three.js RTS Game — Settings Panel Component
// Thin rendering layer over SettingsSystem (pure logic).
// Graphics options + keybinding editor + sound controls.
// ============================================================

import * as React from 'react'
import { gameStore } from '../store/gameStore'
import { keybindingConflicts, uiScaleStyle, type BindableAction, type QualityValue } from '../systems/SettingsSystem'

const PANEL_STYLE: React.CSSProperties = {
  position: 'absolute', top: 12, right: 12, width: 260,
  padding: '12px 14px',
  backgroundColor: 'rgba(15,15,25,0.92)',
  borderRadius: '10px',
  color: '#e0e0e0',
  fontFamily: 'monospace',
  fontSize: 12,
  boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
  userSelect: 'none',
}

const SECTION_STYLE: React.CSSProperties = {
  margin: '10px 0 4px',
  fontWeight: 700,
  color: '#ffd700',
  borderBottom: '1px solid rgba(255,215,0,0.3)',
  paddingBottom: 3,
}

const ROW_STYLE: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
  gap: 8, margin: '4px 0',
}

const INPUT_STYLE: React.CSSProperties = {
  background: 'rgba(255,255,255,0.08)',
  border: '1px solid rgba(255,255,255,0.2)',
  borderRadius: 4,
  color: '#e0e0e0',
  fontFamily: 'monospace',
  fontSize: 12,
  padding: '2px 6px',
}

const BUTTON_STYLE: React.CSSProperties = {
  ...INPUT_STYLE,
  cursor: 'pointer',
  background: 'rgba(46,139,87,0.35)',
}

const QUALITIES: QualityValue[] = ['low', 'medium', 'high']
const ACTIONS: BindableAction[] = [
  'pause',
  'deselect',
  'settings',
  'save',
  // #11: goto base + build-menu hotkeys
  'goto_base',
  'build_barracks',
  'build_mill',
  'build_bow_caserne',
  'build_watchtower',
  'build_fortress',
  'build_mine_fortress',
  // #11: control groups (recall = digit, assign = Ctrl+digit)
  'group_1',
  'group_2',
  'group_3',
  'group_4',
  'group_5',
  'group_6',
  'group_7',
  'group_8',
  'group_9',
  // #11: spawn hotkeys (nth producible unit of the selected building)
  'spawn_1',
  'spawn_2',
  'spawn_3',
  'spawn_4',
]
const UI_SCALE_STEPS = [1.0, 1.25, 1.5, 2.0]

export const SettingsPanel: React.FC = () => {
  // #59: reactive subscriptions — this panel used to read getState() once
  // per render and only re-rendered when App's own subscriptions (wood,
  // gold, phase…) forced a parent re-render. Opening via ',' therefore
  // raced the first resource deposit (~35 s) against the 15 s E2E timeout
  // (gameplay.spec.ts:155/:734 were flaky). Same pattern as the #36
  // selector refactor; #24's set({...state}) in settingsSlice makes the
  // settings subscriptions fire on every change.
  const settingsOpen = gameStore((s) => s.settingsOpen)
  const settings = gameStore((s) => s.settings.settings)
  if (!settingsOpen) return null

  const conflicts = new Set(keybindingConflicts(settings.keybindings))

  return (
    <div id="rts-settings-panel" style={{ ...PANEL_STYLE, ...uiScaleStyle(settings.accessibility.uiScale) }}>
      <div style={{ fontWeight: 700, fontSize: 14 }}>⚙ Settings</div>

      {/* ---- Graphics ---- */}
      <div style={SECTION_STYLE}>Graphics</div>
      <div style={ROW_STYLE}>
        <span>Quality</span>
        <select
          aria-label="Quality"
          value={settings.graphics.quality}
          onChange={(e) => gameStore.getState().setGraphics({ quality: e.target.value as QualityValue })}
          style={INPUT_STYLE}
        >
          {QUALITIES.map((q) => <option key={q} value={q}>{q}</option>)}
        </select>
      </div>
      {(['antialias', 'shadows', 'showGrid', 'showHPBars'] as const).map((flag) => (
        <div key={flag} style={ROW_STYLE}>
          <span>{flag}</span>
          <input
            type="checkbox"
            aria-label={flag}
            checked={settings.graphics[flag]}
            onChange={(e) => gameStore.getState().setGraphics({ [flag]: e.target.checked })}
          />
        </div>
      ))}
      {/* #80: Fog of War — accessibility option, default on */}
      <div style={ROW_STYLE}>
        <span>Fog of War</span>
        <input
          type="checkbox"
          aria-label="Fog of War"
          checked={settings.graphics.fogOfWar}
          onChange={(e) => gameStore.getState().setGraphics({ fogOfWar: e.target.checked })}
        />
      </div>

      {/* ---- Keybindings ---- */}
      <div style={SECTION_STYLE}>Keybindings</div>
      {ACTIONS.map((action) => (
        <div key={action} style={ROW_STYLE}>
          <span>{action}</span>
          <input
            type="text"
            aria-label={`${action} keybinding`}
            value={settings.keybindings[action]}
            onChange={(e) => gameStore.getState().setKeybinding(action, e.target.value)}
            style={{
              ...INPUT_STYLE,
              width: 70,
              ...(conflicts.has(action) ? { border: '1px solid #b22222', color: '#ff8080' } : {}),
            }}
          />
        </div>
      ))}

      {/* ---- Sound ---- */}
      <div style={SECTION_STYLE}>Sound</div>
      <div style={ROW_STYLE}>
        <span>Muted</span>
        <input type="checkbox" aria-label="Muted" checked={settings.sound.muted} onChange={(e) => gameStore.getState().setSound({ muted: e.target.checked })} />
      </div>
      <div style={ROW_STYLE}>
        <span>Volume</span>
        <input
          type="range" aria-label="Volume" min={0} max={1} step={0.05} value={settings.sound.volume}
          onChange={(e) => gameStore.getState().setSound({ volume: Number(e.target.value) })}
        />
      </div>

      {/* ---- Accessibility ---- */}
      <div style={SECTION_STYLE}>Accessibility</div>
      <div style={ROW_STYLE}>
        <span>UI Scale</span>
        <select
          aria-label="UI Scale"
          value={settings.accessibility.uiScale}
          onChange={(e) => gameStore.getState().setAccessibility({ uiScale: Number(e.target.value) })}
          style={INPUT_STYLE}
        >
          {UI_SCALE_STEPS.map((s) => <option key={s} value={s}>{Math.round(s * 100)}%</option>)}
        </select>
      </div>
      <div style={ROW_STYLE}>
        <span title="Colorblind-safe status bar palette (Okabe-Ito)">Colorblind palette</span>
        <input
          type="checkbox"
          aria-label="Colorblind palette"
          checked={settings.accessibility.colorblindPalette === 'okabe-ito'}
          onChange={(e) => gameStore.getState().setAccessibility({ colorblindPalette: e.target.checked ? 'okabe-ito' : 'default' })}
        />
      </div>

      {/* ---- Actions ---- */}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button style={BUTTON_STYLE} onClick={() => gameStore.getState().saveSettings()}>Save</button>
        <button style={BUTTON_STYLE} onClick={() => gameStore.getState().resetSettings()}>Reset</button>
        <button style={BUTTON_STYLE} onClick={() => gameStore.getState().toggleSettings()}>Close</button>
      </div>
    </div>
  )
}

export default SettingsPanel
