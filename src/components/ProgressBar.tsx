// ============================================================
// Three.js RTS Game — Progress Bar Component
// Thin rendering layer over ProgressLogic (pure logic).
// Floating inventory-fill bar above a gathering unit.
// ============================================================

import * as React from 'react'
import { Html } from '@react-three/drei'
import { gatherProgress, barColor, statusPalette } from '../systems/ProgressLogic'
import { gameStore } from '../store/gameStore'
import type { Unit } from '../types'

interface IProgressBarProps {
  position: [number, number, number]
  unit: Unit
  /** Vertical offset above the entity for the bar */
  lift?: number
}

/** Floating inventory-fill bar rendered above a gathering unit. */
export const ProgressBar: React.FC<IProgressBarProps> = ({ position, unit, lift = 1.2 }) => {
  const colorblind = gameStore.getState().settings.settings.accessibility.colorblindPalette === 'okabe-ito';
  const pct = gatherProgress(unit)
  if (pct <= 0) return null // only show when carrying something
  const color = barColor(pct, statusPalette(colorblind))
  return (
    <Html position={[position[0], position[1] + lift, position[2]]} center zIndexRange={[50, 0]} style={{ pointerEvents: 'none' }}>
      <div data-testid="rts-progressbar" style={{
        width: '34px', height: '5px',
        background: 'rgba(0,0,0,0.55)',
        borderRadius: '3px',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}>
        <div style={{
          width: `${pct * 100}%`, height: '100%',
          background: color,
          borderRadius: '3px',
        }} />
      </div>
    </Html>
  )
}

export default ProgressBar
