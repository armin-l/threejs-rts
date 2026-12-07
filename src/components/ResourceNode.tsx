import * as React from 'react';
import * as THREE from 'three';

const RESOURCE_COLOR = '#FFD700' as unknown as THREE.Color;

interface IResourceNodeProps {
  color?: THREE.Color | string;
  radius?: number;
  widthSegments?: number;
  heightSegments?: number;
  onContextMenu?: () => void;
  onHover?: (hovered: boolean) => void;
}

/** ResourceNode – rendered as a gold sphere */
export const ResourceNode: React.FC<IResourceNodeProps & { position: [number, number, number] }> = ({
  position,
  color = RESOURCE_COLOR,
  onContextMenu,
  onHover,
  ...sphereArgs
}) => {
  // Destructure SphereGeometry params into an array for the Three.js constructor
  const radius = sphereArgs.radius ?? 0.4;
  const widthSegments = sphereArgs.widthSegments ?? 16;
  const heightSegments = sphereArgs.heightSegments ?? 16;

  return (
    <mesh
      castShadow
      position={[position[0], position[1], position[2]]}
      onContextMenu={(e) => { e.stopPropagation(); onContextMenu?.(); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}
    >
      <sphereGeometry args={[radius, widthSegments, heightSegments]} />
      <meshStandardMaterial color={color} emissive="#FFA500" emissiveIntensity={0.15} />
    </mesh>
  );
};

// Default export alias matching spec name exactly
export default ResourceNode;
