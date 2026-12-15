import * as React from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { TerrainGenerator } from '../systems/TerrainGenerator';
import { bakeWaterDetailTexture, bakeWaveTile, bakeWaterMask } from '../textures';

/**
 * #81 plan point 2: animated water — UV-offset waves on a small repeating
 * tile, masked per-cell so the animation stays on water. No sim coupling:
 * the drift reads the render clock only, never the store. Baking pipeline
 * intact (base plane stays 1 draw call; this overlay adds one).
 * Raycast disabled — GroundPlane remains the interaction surface.
 *
 * #102: surface detail rides the same overlay — depth shading, shore foam
 * and glints are baked into a world-aligned detail texture used as the
 * `map`, while the #81 wave tile drifts as a `lightMap` shading layer
 * (map × lightMap — still one draw call, DEC-019 intact). A ±5 %
 * lightMapIntensity shimmer keeps the glints twinkling.
 */
export const WaterSurface: React.FC<{ terrain: TerrainGenerator }> = ({ terrain }) => {
  const waveTile = React.useMemo(() => {
    const tile = bakeWaveTile();
    // One tile spans 4×4 cells; the mask spans the whole map.
    tile.repeat.set(terrain.gridSize / 4, terrain.gridSize / 4);
    return tile;
  }, [terrain]);
  const mask = React.useMemo(() => bakeWaterMask(terrain), [terrain]);
  // #102: world-aligned depth/foam/glint detail — same one-plane bake
  // discipline (16px per cell, ClampToEdge, never tiled or drifted).
  const detail = React.useMemo(() => bakeWaterDetailTexture(terrain), [terrain]);
  React.useEffect(() => () => { waveTile.dispose(); mask.dispose(); detail.dispose(); }, [waveTile, mask, detail]);

  const matRef = React.useRef<THREE.MeshBasicMaterial>(null);
  useFrame((state) => {
    const mat = matRef.current;
    const tile = mat?.lightMap;
    if (!mat || !tile) return;
    const t = state.clock.elapsedTime;
    // #81 drift, now on the lightMap shading layer — the detail map stays
    // world-aligned so foam and glints keep their positions.
    tile.offset.set((t * 0.017) % 1, (t * 0.011) % 1);
    // #102: subtle glint shimmer — breathes the shading ±5 % instead of
    // pulsing the whole lake.
    mat.lightMapIntensity = Math.PI * (1 + 0.05 * Math.sin(t * 0.8));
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
        map={detail}
        alphaMap={mask}
        lightMap={waveTile}
        lightMapIntensity={Math.PI}
        transparent
        alphaTest={0.5}
        depthWrite={false}
      />
    </mesh>
  );
};

export default WaterSurface;