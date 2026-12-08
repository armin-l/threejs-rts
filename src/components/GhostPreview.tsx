// ============================================================
// Three.js RTS Game — #21: Build ghost preview
// A translucent box that follows the hovered ground cell while
// build mode is armed: green = placement will succeed, red = it
// will not (water/rock/occupied/unaffordable). A short red ring
// flashes on the cell of a rejected placement click.
// ============================================================
import * as React from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { gameStore } from '../store/gameStore';

/** Footprint of the ghost box — matches the BuildingEntity default size. */
const GHOST_SIZE = 1.5;
/** Duration of the rejection flash, ms. */
const FLASH_MS = 400;

const VALID_COLOR = '#22c55e';
const INVALID_COLOR = '#ef4444';

export const GhostPreview: React.FC = () => {
  const buildMode = gameStore((s) => s.buildMode);
  const ghost = gameStore((s) => s.buildGhost);
  const reject = gameStore((s) => s.lastPlacementReject);
  const flashRef = React.useRef<THREE.Mesh>(null);

  // Animate the rejection ring imperatively — no React re-render per frame.
  // `reject.at` is a Date.now() timestamp (store side), so compare with Date.now().
  useFrame(() => {
    const mesh = flashRef.current;
    if (!mesh) return;
    const age = Date.now() - (reject?.at ?? 0);
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = Math.max(0, 0.7 * (1 - age / FLASH_MS));
    mesh.visible = age < FLASH_MS;
  });

  if (!buildMode) return null;
  const color = ghost ? (ghost.ok ? VALID_COLOR : INVALID_COLOR) : '#9ca3af';

  return (
    <group>
      {ghost && (
        <mesh position={[ghost.cell.x, GHOST_SIZE / 2, ghost.cell.z]} renderOrder={2}>
          <boxGeometry args={[GHOST_SIZE, GHOST_SIZE, GHOST_SIZE]} />
          <meshStandardMaterial color={color} transparent opacity={0.45} depthWrite={false} />
        </mesh>
      )}
      {reject && (
        <mesh
          ref={flashRef}
          position={[reject.cell.x, 0.06, reject.cell.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={3}
        >
          <ringGeometry args={[0.7, 1.05, 24]} />
          <meshBasicMaterial color={INVALID_COLOR} transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
};

export default GhostPreview;