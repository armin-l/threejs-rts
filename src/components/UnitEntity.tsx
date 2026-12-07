import * as React from 'react';
import * as THREE from 'three';
import { useRef } from 'react';
import { type ThreeEvent } from '@react-three/fiber';

const UNIT_COLOR = '#4A90D9' as unknown as THREE.Color;
const UNIT_HEIGHT = 0.8;
const UNIT_RADIUS_TOP = 0.3;
const UNIT_RADIUS_BOTTOM = 0.3;
const UNIT_SEGMENTS = 8;

interface IUnitProps {
  color?: THREE.Color | string;
  height?: number;
  radiusTop?: number;
  radiusBottom?: number;
  segments?: number;
  onHover?: (hovered: boolean) => void;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onContextMenu?: (e: ThreeEvent<MouseEvent>) => void;
}

export const UnitEntity: React.FC<IUnitProps & { position: [number, number, number] }> = ({
  position,
  color = UNIT_COLOR,
  height = UNIT_HEIGHT,
  radiusTop = UNIT_RADIUS_TOP,
  radiusBottom = UNIT_RADIUS_BOTTOM,
  segments = UNIT_SEGMENTS,
  onHover,
  onClick,
  onContextMenu,
}) => {
  const meshRef = useRef<THREE.Mesh>(null);

  return (
    <mesh
      ref={meshRef}
      castShadow
      position={[position[0], position[1], position[2]]}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}
      onClick={(e) => { e.stopPropagation(); onClick?.(e); }}
      onContextMenu={(e) => { e.stopPropagation(); onContextMenu?.(e); }}
    >
      <cylinderGeometry args={[radiusTop, radiusBottom, height, segments]} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
};

// Default export alias matching spec name exactly
export default UnitEntity;
