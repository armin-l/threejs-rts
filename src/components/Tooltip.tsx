// ============================================================
// Three.js RTS Game — Tooltip Component
// HTML-over-WebGL hover tooltip for a hovered entity.
// Content is produced by TooltipSystem (pure, testable).
// ============================================================

import * as React from 'react'
import { Html } from '@react-three/drei'
import { gameStore } from '../store/gameStore'
import { tooltipFor } from '../systems/TooltipSystem'
import { countMills } from '../systems/ProductionLogic'

/** #36: takes an entity id and subscribes to the volatile parts of that
 *  entity (hp / action / carried). Entities mutate in place, so this
 *  derived-key selector is the re-render trigger that keeps the tooltip
 *  fresh — previously the whole Scene re-rendered every tick for this. */
export const Tooltip: React.FC<{ entityId: string }> = ({ entityId }) => {
  gameStore((s) => {
    const e = s.entitiesById.get(entityId)
    if (!e) return -1
    const action = 'action' in e ? e.action : ''
    const inv = ('inventory' in e ? e.inventory : undefined) as
      | { wood: number; gold: number }
      | undefined
    const carried = inv ? inv.wood + inv.gold : 0
    return `${e.hp}|${action}|${carried}`
  })
  const entity = gameStore.getState().entitiesById.get(entityId)
  if (!entity) return null
  // #61: pass the entity's faction mill count so gatherer tooltips show
  // the mill-boosted carry capacity.
  const millCount = countMills(gameStore.getState().entitiesById, entity.faction)
  const content = tooltipFor(entity, millCount)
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
