import * as React from 'react';
import { instanceSeed, resourceParts, type ResourceKind } from '../systems/ResourceVisuals';

interface IResourceNodeProps {
  /** Node kind — tree cluster (wood) or crystal cluster (gold). */
  resourceType?: ResourceKind;
  /**
   * #104: per-instance layout seed. Defaults to the hash of the ground
   * anchor, so a node keeps its exact layout across frames and reloads.
   */
  variantSeed?: number;
  onContextMenu?: () => void;
  onHover?: (hovered: boolean) => void;
}

/**
 * ResourceNode – #25 refined by #104: wood renders as a layered tree
 * (trunk + root foot + offset canopy tiers), gold as crystals of three
 * sizes in a grey rock bed, still in the legacy #FFA500 glow. The part
 * recipes live in systems/ResourceVisuals.ts (single source of truth for
 * renderer + tests); the per-instance jitter is deterministic per seed.
 * Events sit on the wrapping group so every primitive is hoverable/clickable.
 */
export const ResourceNode: React.FC<IResourceNodeProps & { position: [number, number, number] }> = ({
  position,
  resourceType = 'gold',
  variantSeed,
  onContextMenu,
  onHover,
}) => {
  const seed = variantSeed ?? instanceSeed(position[0], position[2], resourceType);
  const parts = resourceParts(resourceType, seed);

  return (
    <group
      position={position}
      onContextMenu={(e) => { e.stopPropagation(); onContextMenu?.(); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}
    >
      {parts.map((p, i) => (
        <mesh key={i} castShadow position={p.position} rotation={p.rotation}>
          {p.geometry === 'box' ? (
            <boxGeometry args={p.args as [number, number, number]} />
          ) : (
            <octahedronGeometry args={p.args as [number]} />
          )}
          <meshStandardMaterial
            color={p.color}
            emissive={p.emissive ?? '#000000'}
            emissiveIntensity={p.emissiveIntensity ?? 0}
          />
        </mesh>
      ))}
    </group>
  );
};

// Default export alias matching spec name exactly
export default ResourceNode;
