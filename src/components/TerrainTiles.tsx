import * as React from 'react';
import type { TerrainGenerator, TerrainCell } from '../systems/TerrainGenerator';

const COLOR: Record<TerrainCell['type'], string> = {
  grass: '#2E8B57',
  water: '#3A6EA5',
  mountain: '#8A8A8A',
};

/** Renders the procedural terrain grid as colored ground tiles. */
export const TerrainTiles: React.FC<{ terrain: TerrainGenerator }> = ({ terrain }) => {
  const cells = terrain.snapshot();
  const size = terrain.cellSize;
  return (
    <group>
      {cells.map((row, r) =>
        row.map((cell, c) => (
          <mesh
            key={`${r}_${c}`}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[c * size + size / 2, -0.01, r * size + size / 2]}
          >
            <planeGeometry args={[size, size]} />
            <meshStandardMaterial color={COLOR[cell.type]} side={2} />
          </mesh>
        ))
      )}
    </group>
  );
};

export default TerrainTiles;
