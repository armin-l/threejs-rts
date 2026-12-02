import React from 'react';
import { Html } from '@react-three/drei';
import { gameStore } from '../store/gameStore';
import type { Building } from '../types';

/** Which unit types each production building can spawn */
const SPAWNABLE: Record<string, string[]> = {
  barracks: ['warrior'],
  bow_caserne: ['archer'],
};

const BTN_STYLE: React.CSSProperties = {
  padding: '4px 10px',
  margin: '2px',
  border: '1px solid rgba(255,255,255,0.25)',
  borderRadius: '6px',
  background: 'rgba(46,139,87,0.7)',
  color: '#fff',
  fontFamily: 'monospace',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer',
};

/** Spawn panel: shows production buttons for the selected player building. */
export const SpawnPanel: React.FC<{ building: Building | null }> = ({ building }) => {
  if (!building) return null;
  const options = SPAWNABLE[building.buildingType];
  if (!options || options.length === 0) return null;

  const queue = building.productionQueue;

  const spawn = (unitType: string) => {
    gameStore.getState().queueProduction(building.id, unitType);
  };

  return (
    <Html position={[building.position.x, building.position.y + 3, building.position.z]} center zIndexRange={[150, 0]}>
      <div style={{
        padding: '8px 12px',
        backgroundColor: 'rgba(15,15,25,0.85)',
        backdropFilter: 'blur(8px)',
        borderRadius: '8px',
        color: '#e0e0e0',
        fontFamily: 'monospace',
        minWidth: '120px',
        boxShadow: '0 2px 12px rgba(0,0,0,0.4)',
      }}>
        <div style={{ fontSize: '11px', fontWeight: 700, marginBottom: '4px' }}>
          {building.buildingType}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap' }}>
          {options.map((u) => (
            <button key={u} style={BTN_STYLE} onClick={() => spawn(u)}>
              +{u}
            </button>
          ))}
        </div>
        {queue.length > 0 && (
          <div style={{ marginTop: '6px', fontSize: '10px', opacity: 0.75 }}>
            Queue: {queue.map((q) => q.unitTypeId).join(', ')}
          </div>
        )}
      </div>
    </Html>
  );
};

export default SpawnPanel;
