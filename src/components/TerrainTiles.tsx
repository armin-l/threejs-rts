import * as React from 'react';
import type { TerrainGenerator } from '../systems/TerrainGenerator';
import { bakeTerrainTexture } from '../textures';

/**
 * Renders the procedural terrain as a single textured plane.
 * The whole grid is baked into one CanvasTexture (see textures.ts):
 * one draw call instead of gridSize² tile meshes, with per-pixel
 * noise instead of flat colours.
 */
export const TerrainTiles: React.FC<{ terrain: TerrainGenerator }> = ({ terrain }) => {
  const texture = React.useMemo(() => bakeTerrainTexture(terrain), [terrain]);
  React.useEffect(() => () => texture.dispose(), [texture]);

  const span = terrain.gridSize * terrain.cellSize;
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[span / 2, -0.01, span / 2]}
      receiveShadow
    >
      <planeGeometry args={[span, span]} />
      <meshStandardMaterial map={texture} side={2} roughness={0.95} metalness={0} />
    </mesh>
  );
};

export default TerrainTiles;