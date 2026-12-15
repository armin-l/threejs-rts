import * as React from 'react';
import * as THREE from 'three';
import type { TerrainGenerator } from '../systems/TerrainGenerator';
import { planDecor, groupByVariant, FLOWER_PALETTE, type DecorItem } from '../systems/TerrainDecor';

/**
 * #81 plan points 1 + 3: mountain relief and seed-stable deco.
 * #103: more deco kinds (bush, flower, stump, fallen tree) and per-instance
 * variation — heading, seeded lean (tilt), scale and composition variant.
 * #101: foothill slabs — low transition steps on grass cells touching a
 * mountain, so the range ends in a stepped ramp instead of a cliff.
 * One InstancedMesh per material — capped capacity, matrices written
 * once, no per-frame driver, no store subscription. The planner
 * (systems/TerrainDecor.ts) is the testable part; this layer only
 * projects it into instance matrices. Raycast is disabled everywhere:
 * the click plane stays the interaction surface, so the deco cannot
 * touch placement/selection logic.
 */
const scratchColor = new THREE.Color();

/** Exported so the instancing benchmark (tests/TerrainDecorBenchmark.test.ts)
 *  measures the writer the layer actually runs, not a copy of it. */
export function writeInstances(mesh: THREE.InstancedMesh, items: DecorItem[], cs: number, baseY: number, flatTop: boolean, colors?: readonly string[]): void {
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const x = (item.col + 0.5) * cs;
    const z = (item.row + 0.5) * cs;
    dummy.position.set(x, baseY * item.scale, z);
    dummy.rotation.set(item.tilt, item.heading, 0);
    // flatTop: scale only the height (slab keeps its full cell footprint).
    dummy.scale.set(flatTop ? 1 : item.scale, item.scale, flatTop ? 1 : item.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (colors) mesh.setColorAt(i, scratchColor.set(colors[item.variant]));
  }
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (colors && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

const InstanceLayer: React.FC<{ items: DecorItem[]; cs: number; baseY: number; flatTop: boolean; colors?: readonly string[]; children: React.ReactNode }> = ({ items, cs, baseY, flatTop, colors, children }) => {
  const meshRef = React.useRef<THREE.InstancedMesh>(null);
  React.useEffect(() => {
    if (meshRef.current) writeInstances(meshRef.current, items, cs, baseY, flatTop, colors);
  }, [items, cs, baseY, flatTop, colors]);
  if (items.length === 0) return null;
  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, items.length]} frustumCulled={false} raycast={() => null}>
      {children}
    </instancedMesh>
  );
};

/** #103: three seeded bush silhouettes — one InstancedMesh per composition. */
const BUSH_COLORS = ['#3f7a4e', '#4d8a55', '#356b41'];
const bushShape = (variant: number): React.ReactElement => {
  if (variant === 1) return <dodecahedronGeometry args={[0.2, 0]} />;
  if (variant === 2) return <sphereGeometry args={[0.19, 8, 6]} />;
  return <icosahedronGeometry args={[0.22, 0]} />;
};

export const TerrainDecorLayer: React.FC<{ terrain: TerrainGenerator }> = ({ terrain }) => {
  const plan = React.useMemo(() => planDecor(terrain), [terrain]);
  const cs = terrain.cellSize;
  return (
    <>
      {/* Mountain slabs: cell footprint, per-cell height 0.30–0.45. */}
      <InstanceLayer items={plan.relief} cs={cs} baseY={0.5} flatTop>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#8f8f92" roughness={0.85} metalness={0} />
      </InstanceLayer>
      {/* #101 foothills: low transition slabs (height 0.10–0.20, clearly below
          the 0.30–0.45 relief) on grass cells touching a mountain. */}
      <InstanceLayer items={plan.foothills} cs={cs} baseY={0.5} flatTop>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#8b8474" roughness={0.9} metalness={0} />
      </InstanceLayer>
      {/* Rocks on mountain cells. */}
      <InstanceLayer items={plan.rocks} cs={cs} baseY={0.25} flatTop={false}>
        <dodecahedronGeometry args={[0.25, 0]} />
        <meshStandardMaterial color="#6f7175" roughness={0.8} metalness={0} />
      </InstanceLayer>
      {/* Grass tufts: cone centred at half height, so baseY 0.3 seats its base. */}
      <InstanceLayer items={plan.tufts} cs={cs} baseY={0.3} flatTop>
        <coneGeometry args={[0.14, 0.6, 5]} />
        <meshStandardMaterial color="#2f7d4e" roughness={0.9} metalness={0} />
      </InstanceLayer>
      {/* #103 bushes: one mesh per seeded silhouette. */}
      {groupByVariant(plan.bushes).map((group) => (
        <InstanceLayer key={group.variant} items={group.items} cs={cs} baseY={0.2} flatTop={false}>
          {bushShape(group.variant)}
          <meshStandardMaterial color={BUSH_COLORS[group.variant]} roughness={0.92} metalness={0} />
        </InstanceLayer>
      ))}
      {/* #103 flowers: single mesh, palette colour as instance colour. */}
      <InstanceLayer items={plan.flowers} cs={cs} baseY={0.12} flatTop={false} colors={FLOWER_PALETTE}>
        <sphereGeometry args={[0.08, 8, 6]} />
        <meshStandardMaterial color="#ffffff" roughness={0.7} metalness={0} />
      </InstanceLayer>
      {/* #103 stumps: short cylinder, slight seeded lean. */}
      <InstanceLayer items={plan.stumps} cs={cs} baseY={0.15} flatTop={false}>
        <cylinderGeometry args={[0.14, 0.18, 0.3, 7]} />
        <meshStandardMaterial color="#7a5a3c" roughness={0.95} metalness={0} />
      </InstanceLayer>
      {/* #103 fallen trees: trunk leaning from its seeded tilt. */}
      <InstanceLayer items={plan.fallenTrees} cs={cs} baseY={0.14} flatTop={false}>
        <cylinderGeometry args={[0.11, 0.13, 1.1, 6]} />
        <meshStandardMaterial color="#6b5035" roughness={0.95} metalness={0} />
      </InstanceLayer>
    </>
  );
};

export default TerrainDecorLayer;
