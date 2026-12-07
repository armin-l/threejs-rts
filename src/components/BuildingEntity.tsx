import * as React from 'react';
import * as THREE from 'three';

const BUILDING_COLOR = '#8B4513' as unknown as THREE.Color;

interface IBuildingProps {
  width?: number;
  height?: number;
  depth?: number;
  color?: THREE.Color | string;
  selected?: boolean;
  onClick?: () => void;
  onContextMenu?: () => void;
  onHover?: (hovered: boolean) => void;
}

/** BuildingEntity – rendered as a brown box; highlights when selected */
export const BuildingEntity: React.FC<IBuildingProps & { position: [number, number, number] }> = ({
  position,
  width = 1.5,
  height = 2,
  depth = 1.5,
  color = BUILDING_COLOR,
  selected = false,
  onClick,
  onContextMenu,
  onHover,
}) => {
  return (
    <mesh
      castShadow
      position={[position[0], position[1], position[2]]}
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      onContextMenu={(e) => { e.stopPropagation(); onContextMenu?.(); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}
    >
      <boxGeometry args={[width, height, depth]} />
      <meshStandardMaterial
        color={selected ? '#FFD700' : color}
        emissive={selected ? '#806000' : '#000000'}
      />
    </mesh>
  );
};

export default BuildingEntity;
