// ============================================================
// Three.js RTS Game — Build Menu Component
// Thin rendering layer over BuildMenuLogic (pure logic).
// Lists buildable building types with costs; clicking a button
// arms build mode, then a ground click places the building.
// ============================================================

import * as React from 'react'
import { gameStore } from '../store/gameStore'
import { BUILDABLE_TYPES, BUILD_COST, canAfford } from '../systems/BuildMenuLogic'
import { buildingLabel } from '../systems/Labels'
import { uiScaleStyle } from '../systems/SettingsSystem'

const PANEL_STYLE: React.CSSProperties = {
  // #17: mid-height right-edge command panel — the HUD owns the top-left
  // corner, Settings the top-right, TechPanel the left column and the match
  // log the bottom-right. Pointer events stay off the panel background so
  // ground clicks pass through; only the buttons opt in.
  position: 'absolute', right: 12, top: '50%',
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
  width: 220,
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
  padding: '6px 8px',
  margin: '4px 0',
  border: '1px solid rgba(255,255,255,0.25)',
  borderRadius: '6px',
  background: 'rgba(46,139,87,0.7)',
  color: '#fff',
  fontFamily: 'monospace',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  textAlign: 'left',
  // Real control inside the pointer-transparent panel (#17).
  pointerEvents: 'auto',
}

const BTN_DISABLED: React.CSSProperties = {
  ...BTN_STYLE,
  background: 'rgba(60,60,70,0.6)',
  color: '#888',
  cursor: 'not-allowed',
}

export const BuildMenu: React.FC = () => {
  // #59: reactive subscriptions (was: getState() once per render). Without
  // them the menu only updated when App re-rendered for unrelated reasons,
  // so arming build mode never showed "Placing: …" without a coincidental
  // re-render — gameplay.spec.ts:176 was flaky. Same pattern as #36.
  const resources = gameStore((s) => s.playerResources)
  const buildMode = gameStore((s) => s.buildMode)
  const uiScale = gameStore((s) => s.settings.settings.accessibility.uiScale)

  const select = (type: string) => {
    if (!canAfford(resources, type as never)) return
    gameStore.getState().setBuildMode(type as never)
  }

  return (
    <div style={{ ...PANEL_STYLE, ...uiScaleStyle(uiScale) }} className="rts-build-menu">
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Build</div>
      {BUILDABLE_TYPES.map((type) => {
        const cost = BUILD_COST[type]
        const affordable = canAfford(resources, type)
        const active = buildMode === type
        return (
          <button
            key={type}
            style={affordable ? { ...BTN_STYLE, ...(active ? { border: '1px solid #fff' } : {}) } : BTN_DISABLED}
            disabled={!affordable}
            onClick={() => select(type)}
          >
            {buildingLabel(type)} — {cost.wood}w / {cost.gold}g
          </button>
        )
      })}
      {buildMode && (
        <div style={{ marginTop: 8, fontSize: 11, opacity: 0.8 }}>
          Placing: <strong>{buildingLabel(buildMode)}</strong> — click the ground.
        </div>
      )}
    </div>
  )
}

export default BuildMenu
