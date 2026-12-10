// ============================================================
// Three.js RTS Game — Progress Bar Component
// Thin rendering layer over ProgressLogic (pure logic).
// Floating inventory-fill bar above a gathering unit.
// ============================================================

import * as React from 'react'
import { Html } from '@react-three/drei'
import { gatherProgress, barColor, statusPalette } from '../systems/ProgressLogic'
import { countMills } from '../systems/ProductionLogic'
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
  // #36: subscribe to the colourblind toggle — the bar recolours on its
  // own subscription, independent of parent re-renders.
  const colorblind = gameStore((s) => s.settings.settings.accessibility.colorblindPalette) === 'okabe-ito';
  // #36: inventory accumulates in place while gathering, so the percentage
  // comes from a selector — the bar advances on its own subscription
  // instead of the Scene's per-tick re-render.
  const pct = gameStore((s) => {
    const e = s.entitiesById.get(unit.id);
    if (!e || e.type !== 'unit') return -1;
    // #61: the bar's denominator includes the faction's mill bonus.
    return gatherProgress(e as Unit, countMills(s.entitiesById, (e as Unit).faction));
  });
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
