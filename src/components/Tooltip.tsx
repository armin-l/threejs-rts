// ============================================================
// Three.js RTS Game — Tooltip Component
// HTML-over-WebGL hover tooltip for a hovered entity.
// Content is produced by TooltipSystem (pure, testable).
// ============================================================

import * as React from 'react'
import { Html } from '@react-three/drei'
import type { BaseEntity } from '../types'
import { tooltipFor } from '../systems/TooltipSystem'

export const Tooltip: React.FC<{ entity: BaseEntity }> = ({ entity }) => {
  const content = tooltipFor(entity)
  return (
    <Html
      position={[entity.position.x, entity.position.y + 2.5, entity.position.z]}
      center
      zIndexRange={[90, 0]}
      wrapperClass="rts-tooltip"
      style={{ pointerEvents: 'none' }}
    >
      <div style={{
        padding: '6px 10px',
        backgroundColor: 'rgba(15,15,25,0.9)',
        borderRadius: '6px',
        color: '#e0e0e0',
        fontFamily: 'monospace',
        fontSize: '11px',
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
        border: '1px solid rgba(255,255,255,0.15)',
      }}>
        <div style={{ fontWeight: 700, marginBottom: '2px' }}>{content.title}</div>
        {content.lines.map((l) => <div key={l}>{l}</div>)}
      </div>
    </Html>
  )
}

export default Tooltip
