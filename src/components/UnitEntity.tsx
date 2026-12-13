import * as React from 'react';
import * as THREE from 'three';
import { type ThreeEvent } from '@react-three/fiber';
import { unitParts, unitVariant, type UnitKind } from '../systems/UnitVisuals';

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
  /** #36: material refs the per-frame driver (LiveUnit) writes through —
   *  it mutates emissive (hit flash, #28) and opacity (death fade)
   *  imperatively, so neither effect ever triggers a React re-render.
   *  The group transform is owned by the driver's wrapper group. */
  matRefs?: React.RefObject<THREE.MeshStandardMaterial[]>;
  /** #89: entity id seeding the per-unit pose variant (rotation +
   *  scale jitter). Worker-only — the other kinds ignore it and keep
   *  the exact #26 transform until their own detail pass. */
  variantId?: string;
}

/** #36: memo — all props are stable (module-constant position, useCallback
 *  handlers, stable ref), so selection/HP re-renders of the parent never
 *  touch the 3D tree and never re-apply the material defaults below. */
export const UnitEntity = React.memo(function UnitEntity({
  position,
  unitType = 'worker',
  color = UNIT_COLOR,
  onHover,
  onClick,
  onContextMenu,
  matRefs,
  variantId,
}: IUnitProps & { position: [number, number, number] }) {
  const parts = unitParts(unitType);
  const internalMats = React.useRef<THREE.MeshStandardMaterial[]>([]);
  const mats = matRefs ?? internalMats;
  // #89: deterministic pose jitter from the entity id — same seed as
  // the instanced writer, so both paths render the identical pose.
  const variant = unitType === 'worker' && variantId ? unitVariant(variantId) : null;

  return (
    <group
      position={[position[0], position[1], position[2]]}
      rotation={variant ? [0, variant.rotY, 0] : undefined}
      scale={variant ? variant.scale : undefined}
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
            ref={(m) => { if (m && mats.current) mats.current[i] = m; }}
            color={part.tint === 'accent' ? part.color : color}
            emissive="#ffffff"
            /* #36: the driver owns these two from the first frame on —
               the JSX values are only the spawn defaults (no flash,
               fully opaque). */
            emissiveIntensity={0}
          />
        </mesh>
      ))}
    </group>
  );
});

// Default export alias matching spec name exactly
export default UnitEntity;
