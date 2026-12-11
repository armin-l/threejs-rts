import * as React from 'react';
import * as THREE from 'three';
import { gameStore } from '../store/gameStore';
import type { TerrainGenerator } from '../systems/TerrainGenerator';

/**
 * #80: Fog of War overlay — dims every cell outside the player's vision
 * (two states: visible = mask black, fogged = mask white × material
 * opacity). The mask re-bakes ONLY when visibilityVersion changes
 * (roster-like cadence — never per tick), so the per-tick cost stays zero.
 *
 * meshBasicMaterial + alphaMap: cheapest transparent path (no BRDF), same
 * reasoning as the #81 water overlay for software rasterizers.
 * Raycast disabled — GroundPlane remains the interaction surface.
 */
export const FogOverlay: React.FC<{ terrain: TerrainGenerator }> = ({ terrain }) => {
  const fogOn = gameStore((s) => s.settings.settings.graphics.fogOfWar);
  const visVersion = gameStore((s) => s.visibilityVersion);
  const texRef = React.useRef<THREE.CanvasTexture | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  // First bake attaches the alphaMap via a re-render (refs don't trigger).
  const [, bump] = React.useReducer((n: number) => n + 1, 0);

  React.useEffect(() => {
    if (!fogOn) return;
    const size = terrain.gridSize;
    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvasRef.current = canvas;
    }
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(size, size);
    const playerSet = gameStore.getState().visibilitySets.get('player_1');
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        // Black = visible, white = fogged (alphaMap drives the dimming).
        const v = playerSet?.has(`${col}_${row}`) ? 0 : 255;
        const i = (row * size + col) * 4;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    if (!texRef.current) {
      const tex = new THREE.CanvasTexture(canvas);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      texRef.current = tex;
      bump();
    } else {
      texRef.current.needsUpdate = true;
    }
  }, [fogOn, visVersion, terrain]);

  React.useEffect(
    () => () => {
      texRef.current?.dispose();
      texRef.current = null;
    },
    [],
  );

  // Nothing to draw while fog is off or before the first mask bake.
  if (!fogOn || !texRef.current) return null;

  const span = terrain.gridSize * terrain.cellSize;
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[span / 2, 0.02, span / 2]}
      renderOrder={2}
      raycast={() => null}
    >
      <planeGeometry args={[span, span]} />
      <meshBasicMaterial
        color="#0b1020"
        transparent
        opacity={0.5}
        alphaMap={texRef.current}
        depthWrite={false}
      />
    </mesh>
  );
};

export default FogOverlay;