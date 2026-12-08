import * as React from 'react';
import { resourceParts, type ResourceKind } from '../systems/ResourceVisuals';

interface IResourceNodeProps {
  /** Node kind — tree cluster (wood) or golden crystals (gold). */
  resourceType?: ResourceKind;
  onContextMenu?: () => void;
  onHover?: (hovered: boolean) => void;
}

/**
 * ResourceNode – #25: wood nodes render as a brown-trunk tree
 * cluster, gold nodes as golden crystal prisms. The part recipes
 * live in systems/ResourceVisuals.ts (single source of truth for
 * renderer + tests). Events sit on the wrapping group so every
 * primitive of the cluster is hoverable/clickable.
 */
export const ResourceNode: React.FC<IResourceNodeProps & { position: [number, number, number] }> = ({
  position,
  resourceType = 'gold',
  onContextMenu,
  onHover,
}) => {
  const parts = resourceParts(resourceType);

  return (
    <group
      position={position}
      onContextMenu={(e) => { e.stopPropagation(); onContextMenu?.(); }}
      onPointerOver={(e) => { e.stopPropagation(); onHover?.(true); }}
      onPointerOut={() => onHover?.(false)}
    >
      {parts.map((p, i) => (
        <mesh key={i} castShadow position={p.position}>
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