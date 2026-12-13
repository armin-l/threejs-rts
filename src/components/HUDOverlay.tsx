// ============================================================
// Three.js RTS Game — HUD Overlay Component
// Shows resource counters at top-left of the viewport
// Plain viewport-fixed DOM overlays (#18): result banner + counters
// ============================================================

import React from 'react';
import { gameStore } from '../store/gameStore';
import { uiScaleStyle } from '../systems/SettingsSystem';
import { countLivingUnits, popCapFor } from '../systems/ProductionLogic';
import { factionColorSet, paletteFromColorblind } from '../systems/FactionColors';
import type { FactionValue } from '../types';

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
 *  #87: subscribes to the DERIVED pop values instead of entityVersion —
 *  constructionPhase (site -> done) and combat (unit -> dying) mutate the
 *  roster in place without bumping entityVersion, so a version-only
 *  subscription left the readout stale (old cap after a house finished,
 *  corpses still counted). The selector returns a string, so zustand's
 *  value comparison only re-renders when used/cap actually changes —
 *  still no per-frame re-render churn. */
export const PopIndicator: React.FC = () => {
  const pop = gameStore((s) => {
    const used = countLivingUnits(s.entitiesById, 'player_1');
    const cap = popCapFor(s.entitiesById, 'player_1');
    return `${used}/${cap}`;
  });
  return (
    <span data-testid="rts-pop-indicator" title="Population (used / cap)">
      👥 {pop}
    </span>
  );
};

// #71: canonical faction order for the HUD chips.
const HUD_FACTIONS: FactionValue[] = ['player_1', 'player_2', 'neutral_ai'];

/** #71: seconds → MM:SS (minutes are not capped — unlimited matches can
 *  run past 99 minutes; a time limit itself caps at 30). */
function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const HUDOverlaySimple: React.FC<{ wood: number; gold: number }> = ({ wood, gold }) => {
  const uiScale = gameStore.getState().settings.settings.accessibility.uiScale;
  // #71: match clock + per-faction counters. The clock subscribes to
  // floored seconds (one re-render per game second, not per tick); the
  // faction chips key their memo on entityVersion (#36: entitiesById is
  // mutated in place, so the counter is the only reactive trigger) and
  // count the live roster inside the memo.
  const elapsedSeconds = gameStore((s) => Math.floor(s.matchElapsedSeconds));
  const timeLimitSeconds = gameStore((s) => s.timeLimitSeconds);
  const entityVersion = gameStore((s) => s.entityVersion);
  const { units, buildings } = React.useMemo(() => {
    const u = new Map<FactionValue, number>();
    const b = new Map<FactionValue, number>();
    for (const e of gameStore.getState().entitiesById.values()) {
      if (e.type === 'unit') u.set(e.faction, (u.get(e.faction) ?? 0) + 1);
      else b.set(e.faction, (b.get(e.faction) ?? 0) + 1);
    }
    // The snapshot carries the roster version it was computed at — this
    // is what ties the memo to entityVersion (the map itself never
    // changes reference, so it cannot be a dependency).
    return { units: u, buildings: b, version: entityVersion };
  }, [entityVersion]);
  const colorblindPalette = gameStore.getState().settings.settings.accessibility.colorblindPalette;
  // #71: with a limit the clock counts DOWN the remaining game time (the
  // limit fires at elapsed >= limit); without one it counts up.
  const clockLabel = timeLimitSeconds !== undefined
    ? formatClock(timeLimitSeconds - elapsedSeconds)
    : formatClock(elapsedSeconds);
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
    <span
      data-testid="hud-clock"
      title={timeLimitSeconds !== undefined ? `Zeitlimit ${formatClock(timeLimitSeconds)}` : 'Spielzeit'}
    >
      ⏱ {clockLabel}
    </span>
    <span>🪵 {Math.floor(wood)}</span>
    <span>💰 {Math.floor(gold)}</span>
    <PopIndicator />
    {HUD_FACTIONS.filter((f) => (units.get(f) ?? 0) > 0 || (buildings.get(f) ?? 0) > 0).map((f) => (
      <span
        key={f}
        data-testid={`hud-faction-${f}`}
        style={{
          display: 'inline-flex',
          gap: '6px',
          color: factionColorSet(f, paletteFromColorblind(colorblindPalette)).unit,
        }}
      >
        <span data-testid={`hud-buildings-${f}`}>🏠 {buildings.get(f) ?? 0}</span>
        <span data-testid={`hud-units-${f}`}>⚔ {units.get(f) ?? 0}</span>
      </span>
    ))}
  </div>
  );
};
