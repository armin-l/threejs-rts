import * as React from 'react';
import * as THREE from 'three';
import type { TerrainGenerator } from '../systems/TerrainGenerator';
import { planDecor, type DecorItem } from '../systems/TerrainDecor';

/**
 * #81 plan points 1 + 3: mountain relief and seed-stable deco.
 * One InstancedMesh per material — capped capacity, matrices written
 * once, no per-frame driver, no store subscription. The planner
 * (systems/TerrainDecor.ts) is the testable part; this layer only
 * projects it into instance matrices. Raycast is disabled everywhere:
 * the click plane stays the interaction surface, so the deco cannot
 * touch placement/selection logic.
 */
function writeInstances(mesh: THREE.InstancedMesh, items: DecorItem[], cs: number, baseY: number, flatTop: boolean): void {
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const x = (item.col + 0.5) * cs;
    const z = (item.row + 0.5) * cs;
    dummy.position.set(x, baseY * item.scale, z);
    dummy.rotation.set(0, item.heading, 0);
    // flatTop: scale only the height (slab keeps its full cell footprint).
    dummy.scale.set(flatTop ? 1 : item.scale, item.scale, flatTop ? 1 : item.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
}

const InstanceLayer: React.FC<{ items: DecorItem[]; cs: number; baseY: number; flatTop: boolean; children: React.ReactNode }> = ({ items, cs, baseY, flatTop, children }) => {
  const meshRef = React.useRef<THREE.InstancedMesh>(null);
  React.useEffect(() => {
    if (meshRef.current) writeInstances(meshRef.current, items, cs, baseY, flatTop);
  }, [items, cs, baseY, flatTop]);
  if (items.length === 0) return null;
  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, items.length]} frustumCulled={false} raycast={() => null}>
      {children}
    </instancedMesh>
  );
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
    </>
  );
};

export default TerrainDecorLayer;
