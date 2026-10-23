// ============================================================
// Three.js RTS Game — HUD Overlay Component
// Shows resource counters at top-left of the viewport
// Uses HTML-over-WebGL via @react-three/drei Html component
// ============================================================

import React from 'react';
import { Html } from '@react-three/drei';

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

const ICON_WOOD: React.CSSProperties = {
  width: 18, height: 18, borderRadius: 3,
  background: '#8B5E3C', border: '1px solid #5D3A1A' as any,
};

const ICON_GOLD: React.CSSProperties = {
  width: 18, height: 18, borderRadius: '50%',
  background: 'radial-gradient(circle at 30% 30%, #FFE066, #FFD700)',
  boxShadow: '0 0 4px rgba(255,215,0,0.5)' as any,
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
      pointerEvents: 'none' as any,
      minWidth: '200px',
    }}>
      {/* Resources row */}
      <div style={COUNTER_STYLE}>
        <span title="Wood">🪵</span>
        <span>{Math.floor(wood)}</span>
        <span style={{ marginLeft: '16px' }} title="Gold" style={{...ICON_GOLD}} />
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
export const HUDOverlaySimple: React.FC<{ wood: number; gold: number }> = ({ wood, gold }) => (
  <div id="rts-hud-overlay" style={{
    position: 'absolute', top: 12, left: 12,
    display: 'flex', gap: '16px', alignItems: 'center',
    padding: '8px 16px',
    backgroundColor: 'rgba(15,15,25,0.85)',
    borderRadius: '8px',
    color: '#e0e0e0',
    fontFamily: 'monospace', fontWeight: 700, fontSize: 14,
    userSelect: 'none' as any,
    boxShadow: '0 2px 12px rgba(0,0,0,0.4)',
  }}>
    <span>🪵 {Math.floor(wood)}</span>
    <span>💰 {Math.floor(gold)}</span>
  </div>
);
