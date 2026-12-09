import * as React from 'react';
import { type ThreeEvent } from '@react-three/fiber';
import { unitParts, type UnitKind } from '../systems/UnitVisuals';

/** Legacy default body tint — callers pass the faction colour (#24). */
const UNIT_COLOR = '#4A90D9';

interface IUnitProps {
  /** Silhouette kind (#26) — defaults to worker. */
  unitType?: UnitKind;
  /** Body colour (faction tint); tool accents keep their recipe colours. */
  color?: string;
  onHover?: (hovered: boolean) => void;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onContextMenu?: (e: ThreeEvent<MouseEvent>) => void;
}

export const UnitEntity: React.FC<IUnitProps & { position: [number, number, number] }> = ({
  position,
  unitType = 'worker',
  color = UNIT_COLOR,
  onHover,
  onClick,
  onContextMenu,
}) => {
  const parts = unitParts(unitType);

  return (
    <group
      position={[position[0], position[1], position[2]]}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}
      onClick={(e) => { e.stopPropagation(); onClick?.(e); }}
      onContextMenu={(e) => { e.stopPropagation(); onContextMenu?.(e); }}
    >
      {parts.map((part, i) => (
        <mesh
          key={i}
          castShadow
          position={part.position}
          rotation={part.rotation ?? [0, 0, 0]}
        >
          {part.geometry === 'box' ? (
            <boxGeometry args={part.args as [number, number, number]} />
          ) : (
            <cylinderGeometry args={part.args as [number, number, number, number]} />
          )}
          <meshStandardMaterial color={part.tint === 'body' ? color : part.color} />
        </mesh>
      ))}
    </group>
  );
};

// Default export alias matching spec name exactly
export default UnitEntity;