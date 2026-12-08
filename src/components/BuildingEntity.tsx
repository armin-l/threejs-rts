import * as React from 'react';
import { buildingParts, type SilhouettePart } from '../systems/BuildingSilhouettes';
import { PLINTH } from '../systems/FactionColors';
import type { BuildingTypeValue } from '../types';

interface IBuildingProps {
  /** Silhouette recipe key (#23): each type composes 2–4 primitives. */
  buildingType: BuildingTypeValue;
  selected?: boolean;
  /** Faction base plate colour (#24); omit for faction-neutral
   *  scaffolding (demo canvas). Visual only — footprint stays 1.5×1.5. */
  baseColor?: string;
  onClick?: () => void;
  onContextMenu?: () => void;
  onHover?: (hovered: boolean) => void;
}

/** Geometry element per part — args are forwarded to the three constructors. */
function PartGeometry({ part }: { part: SilhouettePart }) {
  const a = part.args;
  if (part.geometry === 'box') {
    return <boxGeometry args={[a[0] as number, a[1] as number, a[2] as number]} />;
  }
  if (part.geometry === 'cylinder') {
    return (
      <cylinderGeometry
        args={[
          a[0] as number,
          a[1] as number,
          a[2] as number,
          a[3] as number | undefined,
          a[4] as number | undefined,
          a[5] as boolean | undefined,
          a[6] as number | undefined,
          a[7] as number | undefined,
        ]}
      />
    );
  }
  return <coneGeometry args={[a[0] as number, a[1] as number, a[2] as number]} />;
}

/**
 * BuildingEntity (#23) – composed from the per-type silhouette
 * recipe (2–4 primitives, base-relative offsets). The gameplay
 * footprint stays 1.5×1.5; highlights gold when selected.
 */
export const BuildingEntity: React.FC<IBuildingProps & { position: [number, number, number] }> = ({
  buildingType,
  position,
  selected = false,
  baseColor,
  onClick,
  onContextMenu,
  onHover,
}) => {
  const parts = React.useMemo(() => buildingParts(buildingType), [buildingType]);
  return (
    <group
      position={position}
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      onContextMenu={(e) => { e.stopPropagation(); onContextMenu?.(); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}
    >
      {/* #24: faction base plate — coloured rim under the silhouette */}
      {baseColor && (
        <mesh position={[0, PLINTH.y, 0]} receiveShadow>
          <boxGeometry args={[PLINTH.args[0], PLINTH.args[1], PLINTH.args[2]]} />
          <meshStandardMaterial color={baseColor} />
        </mesh>
      )}
      {parts.map((p, i) => (
        <mesh key={i} castShadow receiveShadow position={p.position} rotation={p.rotation}>
          <PartGeometry part={p} />
          <meshStandardMaterial
            color={selected ? '#FFD700' : p.color}
            emissive={selected ? '#806000' : '#000000'}
          />
        </mesh>
      ))}
    </group>
  );
};

export default BuildingEntity;