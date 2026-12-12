// ============================================================
// Three.js RTS Game — HUD Overlay Component
// Shows resource counters at top-left of the viewport
// Plain viewport-fixed DOM overlays (#18): result banner + counters
// ============================================================

import React from 'react';
import { gameStore } from '../store/gameStore';
import { uiScaleStyle } from '../systems/SettingsSystem';
import { countLivingUnits, popCapFor } from '../systems/ProductionLogic';

// #18: Viewport-fixed DOM overlay (was world-anchored <Html>, which went
// offline whenever the camera looked away) with restart + match-log buttons.
export const GameOverBanner: React.FC<{ winner: string | null; reason: string | null }> = ({ winner, reason }) => {
  if (!winner) return null
  const isDraw = winner === 'draw'
  const won = winner === 'player_1'
  const buttonStyle: React.CSSProperties = {
    pointerEvents: 'auto',
    padding: '8px 14px',
    borderRadius: '8px',
    border: '1px solid rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(255,255,255,0.14)',
    color: '#fff',
    fontFamily: 'monospace',
    fontWeight: 700,
    fontSize: '13px',
    cursor: 'pointer',
  }
  return (
    <div
      id="rts-gameover-banner"
      data-testid="rts-gameover-banner"
      style={{
        position: 'absolute',
        top: '38%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 400,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '10px',
        padding: '14px 24px',
        backgroundColor: isDraw ? 'rgba(90,90,105,0.92)' : won ? 'rgba(46,139,87,0.92)' : 'rgba(178,34,34,0.92)',
        borderRadius: '10px',
        color: '#fff',
        fontFamily: 'monospace',
        fontWeight: 700,
        fontSize: '16px',
        textAlign: 'center',
        boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
        userSelect: 'none',
      }}
    >
      <div>
        {isDraw ? 'DRAW' : won ? 'VICTORY' : 'DEFEAT'}
        <div style={{ fontSize: '12px', fontWeight: 400, marginTop: '4px' }}>
          {reason === 'enemy_buildings_destroyed' ? 'All enemy buildings destroyed'
            : reason === 'town_center_destroyed' ? 'Town center destroyed'
            : reason === 'time_limit' ? 'Time limit reached'
            : reason ?? ''}
        </div>
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          type="button"
          data-testid="gameover-restart"
          style={buttonStyle}
          onClick={() => gameStore.getState().resetMatch()}
        >
          Neue Partie
        </button>
        <button
          type="button"
          data-testid="gameover-matchlog"
          style={buttonStyle}
          onClick={() => gameStore.getState().toggleMatchLog()}
        >
          Match-Log ansehen
        </button>
      </div>
    </div>
  )
}

/** #69: population readout (used/cap) for the player's faction.
 *  Subscribes to entityVersion — the roster cadence (#36): pop only
 *  changes when units or buildings enter/leave the roster, so this
 *  never polls per frame. */
export const PopIndicator: React.FC = () => {
  gameStore((s) => s.entityVersion);
  const s = gameStore.getState();
  const used = countLivingUnits(s.entitiesById, 'player_1');
  const cap = popCapFor(s.entitiesById, 'player_1');
  return (
    <span data-testid="rts-pop-indicator" title="Population (used / cap)">
      👥 {used}/{cap}
    </span>
  );
};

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
    <PopIndicator />
  </div>
  );
};
