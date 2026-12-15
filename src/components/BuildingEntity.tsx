import * as React from 'react';
import { buildingParts, buildingSeed, type SilhouettePart } from '../systems/BuildingSilhouettes';
import { PLINTH } from '../systems/FactionColors';
import type { BuildingTypeValue } from '../types';

interface IBuildingProps {
  /** Silhouette recipe key (#23): simple types compose 2–4 primitives;
   *  the towncenter is the detailed #93 recipe. */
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
 * Material colour for one silhouette part (#93): selection gold wins;
 * otherwise faction-tinted parts (the town centre flag) render in the
 * building's baseColor, falling back to the recipe colour on the
 * faction-neutral demo canvas (no baseColor).
 */
export function partColor(part: SilhouettePart, baseColor: string | undefined, selected: boolean): string {
  if (selected) return '#FFD700';
  if (part.tint === 'faction' && baseColor) return baseColor;
  return part.color;
}

/**
 * BuildingEntity (#23) – composed from the per-type silhouette
 * recipe (base-relative offsets). The gameplay footprint stays
 * 1.5×1.5; highlights gold when selected. Parts flagged
 * tint:'faction' (#93 town centre flag) render in the building's
 * baseColor via partColor.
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
  // #100: seed the silhouette from the world cell so rows of the same
  // building get small per-instance variants (the #104 resource-variant
  // pattern). Only the house has `varies` parts, so every other building
  // type renders canonically; buildings never move, so the seed is stable.
  const seed = buildingSeed(position[0], position[2]);
  const parts = React.useMemo(() => buildingParts(buildingType, seed), [buildingType, seed]);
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
            color={partColor(p, baseColor, selected)}
            emissive={selected ? '#806000' : '#000000'}
          />
        </mesh>
      ))}
    </group>
  );
};

export default BuildingEntity;