import * as React from 'react';
import { Html } from '@react-three/drei';
import { gameStore } from '../store/gameStore';
import { barColor, statusPalette } from '../systems/ProgressLogic';

interface IHPBarProps {
  position: [number, number, number];
  hp: number;
  maxHp: number;
  /** Vertical offset above the entity for the bar */
  lift?: number;
}

/** Floating HP bar rendered above an entity (unit or building). */
export const HPBar: React.FC<IHPBarProps> = ({ position, hp, maxHp, lift = 1.2 }) => {
  // #36: subscribe to the colourblind toggle — the bar recolours on its
  // own subscription, independent of parent re-renders.
  const colorblind = gameStore((s) => s.settings.settings.accessibility.colorblindPalette) === 'okabe-ito';
  const pct = Math.max(0, Math.min(1, hp / maxHp));
  if (pct >= 1) return null; // only show when damaged
  const color = barColor(pct, statusPalette(colorblind));
  return (
    <Html position={[position[0], position[1] + lift, position[2]]} center zIndexRange={[50, 0]} style={{ pointerEvents: 'none' }}>
      <div data-testid="rts-hpbar" style={{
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
  );
};

export default HPBar;

interface IConstructionBarProps {
  position: [number, number, number];
  /** Construction fraction 0..1 (BuildMenuLogic.constructionProgress). */
  progress: number;
  /** Vertical offset above the entity for the bar */
  lift?: number;
}

/** #64: floating construction-progress bar shown over a site. */
export const ConstructionBar: React.FC<IConstructionBarProps> = ({ position, progress, lift = 1.2 }) => {
  const pct = Math.max(0, Math.min(1, progress));
  return (
    <Html position={[position[0], position[1] + lift, position[2]]} center zIndexRange={[50, 0]} style={{ pointerEvents: 'none' }}>
      <div data-testid="rts-construction-bar" style={{
        width: '34px', height: '5px',
        background: 'rgba(0,0,0,0.55)',
        borderRadius: '3px',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}>
        <div style={{
          width: `${pct * 100}%`, height: '100%',
          background: '#6ec6ff',
          borderRadius: '3px',
        }} />
      </div>
    </Html>
  );
};
