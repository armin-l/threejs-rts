// ============================================================
// Three.js RTS Game — HUD Overlay Component
// Shows resource counters at top-left of the viewport
// Uses HTML-over-WebGL via @react-three/drei Html component
// ============================================================

import React from 'react';
import { Html } from '@react-three/drei';
import { gameStore } from '../store/gameStore';
import { uiScaleStyle } from '../systems/SettingsSystem';

interface IHUDOverlayProps {
  wood: number;
  gold: number;
  selectedUnitId?: string;
  unitAction?: string;
}

const COUNTER_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: '14px',
  fontWeight: 700,
  fontFamily: 'monospace',
};

const ICON_GOLD: React.CSSProperties = {
  width: 18, height: 18, borderRadius: '50%',
  background: 'radial-gradient(circle at 30% 30%, #FFE066, #FFD700)',
  boxShadow: '0 0 4px rgba(255,215,0,0.5)',
};

export const ResourceBar: React.FC<IHUDOverlayProps> = ({ 
  wood, gold, selectedUnitId, unitAction 
}) => (
  <Html position={[0, 9.5, -1]} center zIndexRange={[100, 0]}>
    <div style={{
      padding: '8px 16px',
      backgroundColor: 'rgba(15,15,25,0.85)',
      backdropFilter: 'blur(8px)',
      borderRadius: '8px',
      color: '#e0e0e0',
      pointerEvents: 'none',
      minWidth: '200px',
    }}>
      {/* Resources row */}
      <div style={COUNTER_STYLE}>
        <span title="Wood">🪵</span>
        <span>{Math.floor(wood)}</span>
        <span title="Gold" style={{ ...ICON_GOLD, marginLeft: '16px' }} />
        <span>💰</span>
        <span>{Math.floor(gold)}</span>
      </div>
      
      {/* Selected unit info below resources */}
      {selectedUnitId && (
        <div style={{
          marginTop: '4px',
          fontSize: '11px',
          opacity: 0.7,
          fontFamily: 'monospace',
        }}>
          Unit: {unitAction || 'idle'}
        </div>
      )}
    </div>
  </Html>
);

// Simple standalone HTML overlay for non-Three.js contexts too
export const GameOverBanner: React.FC<{ winner: string | null; reason: string | null }> = ({ winner, reason }) => {
  if (!winner) return null
  const isDraw = winner === 'draw'
  const won = winner === 'player_1'
  return (
    <Html position={[0, 12, 0]} center zIndexRange={[200, 0]}>
      <div style={{
        padding: '14px 24px',
        backgroundColor: isDraw ? 'rgba(90,90,105,0.9)' : won ? 'rgba(46,139,87,0.9)' : 'rgba(178,34,34,0.9)',
        borderRadius: '10px',
        color: '#fff',
        fontFamily: 'monospace',
        fontWeight: 700,
        fontSize: '16px',
        textAlign: 'center',
        boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
      }}>
        {isDraw ? 'DRAW' : won ? 'VICTORY' : 'DEFEAT'}
        <div style={{ fontSize: '12px', fontWeight: 400, marginTop: '4px' }}>
          {reason === 'enemy_buildings_destroyed' ? 'All enemy buildings destroyed'
            : reason === 'town_center_destroyed' ? 'Town center destroyed'
            : reason === 'time_limit' ? 'Time limit reached'
            : reason ?? ''}
        </div>
      </div>
    </Html>
  )
}

export const HUDOverlaySimple: React.FC<{ wood: number; gold: number }> = ({ wood, gold }) => {
  const uiScale = gameStore.getState().settings.settings.accessibility.uiScale;
  return (
  <div id="rts-hud-overlay" style={{
    ...uiScaleStyle(uiScale),
    position: 'absolute', top: 12, left: 12,
    // Display-only panel: ground clicks must pass through (#17).
    pointerEvents: 'none',
    display: 'flex', gap: '16px', alignItems: 'center',
    padding: '8px 16px',
    backgroundColor: 'rgba(15,15,25,0.85)',
    borderRadius: '8px',
    color: '#e0e0e0',
    fontFamily: 'monospace', fontWeight: 700, fontSize: 14,
    userSelect: 'none',
    boxShadow: '0 2px 12px rgba(0,0,0,0.4)',
  }}>
    <span>🪵 {Math.floor(wood)}</span>
    <span>💰 {Math.floor(gold)}</span>
  </div>
  );
};
