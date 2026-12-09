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
  /** #28: 0..1 emissive hit-flash intensity (1 = just hit, decays to 0). */
  flashIntensity?: number;
  /** #28: 0..1 death-fade progress — scales down + fades the unit out. */
  fadeProgress?: number;
  onHover?: (hovered: boolean) => void;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onContextMenu?: (e: ThreeEvent<MouseEvent>) => void;
}

export const UnitEntity: React.FC<IUnitProps & { position: [number, number, number] }> = ({
  position,
  unitType = 'worker',
  color = UNIT_COLOR,
  flashIntensity = 0,
  fadeProgress = 0,
  onHover,
  onClick,
  onContextMenu,
}) => {
  const parts = unitParts(unitType);
  // #28: clamp both drivers so bad input can never produce NaN matrices.
  const flash = Math.min(Math.max(flashIntensity, 0), 1);
  const fade = Math.min(Math.max(fadeProgress, 0), 1);

  return (
    <group
      position={[position[0], position[1], position[2]]}
      scale={Math.max(1 - fade, 0.001)}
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
          <meshStandardMaterial
            color={part.tint === 'body' ? color : part.color}
            emissive="#ffffff"
            emissiveIntensity={flash}
            transparent={fade > 0}
            opacity={1 - fade}
          />
        </mesh>
      ))}
    </group>
  );
};

// Default export alias matching spec name exactly
export default UnitEntity;