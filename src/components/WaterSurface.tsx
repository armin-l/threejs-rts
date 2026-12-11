import * as React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { TerrainGenerator } from '../systems/TerrainGenerator';
import { bakeWaveTile, bakeWaterMask } from '../textures';

/**
 * #81 plan point 2: animated water — UV-offset waves on a small repeating
 * tile, masked per-cell so the animation stays on water. No sim coupling:
 * the drift reads the render clock only, never the store. Baking pipeline
 * intact (base plane stays 1 draw call; this overlay adds one).
 * Raycast disabled — GroundPlane remains the interaction surface.
 */
export const WaterSurface: React.FC<{ terrain: TerrainGenerator }> = ({ terrain }) => {
  const waveTile = React.useMemo(() => {
    const tile = bakeWaveTile();
    // One tile spans 4×4 cells; the mask spans the whole map.
    tile.repeat.set(terrain.gridSize / 4, terrain.gridSize / 4);
    return tile;
  }, [terrain]);
  const mask = React.useMemo(() => bakeWaterMask(terrain), [terrain]);
  React.useEffect(() => () => { waveTile.dispose(); mask.dispose(); }, [waveTile, mask]);

  const matRef = React.useRef<THREE.MeshBasicMaterial>(null);
  useFrame((state) => {
    const tile = matRef.current?.map;
    if (!tile) return;
    const t = state.clock.elapsedTime;
    tile.offset.set((t * 0.017) % 1, (t * 0.011) % 1);
  });

  const span = terrain.gridSize * terrain.cellSize;
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[span / 2, 0.005, span / 2]}
      raycast={() => null}
    >
      <planeGeometry args={[span, span]} />
      {/* Basic material + alphaTest: cheapest path in software rasterizers
          (no BRDF, fragments outside the water mask are discarded). */}
      <meshBasicMaterial
        ref={matRef}
        map={waveTile}
        alphaMap={mask}
        transparent
        alphaTest={0.5}
        depthWrite={false}
      />
    </mesh>
  );
};

export default WaterSurface;
