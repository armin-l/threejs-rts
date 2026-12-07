import * as React from 'react';
import * as THREE from 'three';

const RING_COLOR = '#FFD700';

/** Flat ring drawn under a selected unit (#9). Per-faction ring colours
 *  arrive with the Epic 5.2 faction/visual work; selection is player-only
 *  for now, so the gold accent matches the building highlight. */
export const SelectionRing: React.FC<{
  position: [number, number, number];
  color?: string;
}> = ({ position, color = RING_COLOR }) => (
  <mesh position={[position[0], 0.06, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
    <ringGeometry args={[0.38, 0.52, 24]} />
    <meshBasicMaterial
      color={color}
      transparent
      opacity={0.85}
      side={THREE.DoubleSide}
      depthWrite={false}
    />
  </mesh>
);

export default SelectionRing;