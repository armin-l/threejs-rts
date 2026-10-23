import * as React from 'react';
import * as THREE from 'three';

const BUILDING_COLOR = '#8B4513' as unknown as THREE.Color;

interface IBuildingProps extends Omit<THREE.BoxGeometryParameters, 'color'> {
  width?: number;
  height?: number;
  depth?: number;
  color?: THREE.Color | string;
}

/** BuildingEntity – rendered as a brown box */
export const BuildingEntity: React.FC<IBuildingProps & { position: [number, number, number] }> = ({
  position,
  width = 1.5,
  height = 2,
  depth = 1.5,
  color = BUILDING_COLOR,
}) => {
  return (
    <mesh position={[position[0], position[1], position[2]]}>
      <boxGeometry args={[width, height, depth]} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
};

export default BuildingEntity;
