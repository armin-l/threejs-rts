import * as React from 'react';
import { Canvas } from '@react-three/fiber';
import type { IUnitEntity, IBuildingEntity, IResourceNode } from '../types/entity';
import { UnitEntity } from './UnitEntity';
import { BuildingEntity } from './BuildingEntity';
import { ResourceNode } from './ResourceNode';

const GRID_SIZE = 8;
const CELL_SIZE = 8; // each cell is 8 world units wide (total 64)
const GROUND_COLOR = '#2E8B57' as unknown as string;
const GRID_OPACITY = 0.15;

/** Ground plane – green #2E8B57 rotated -PI/2 around X axis */
export const GroundPlane: React.FC = () => {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[GRID_SIZE * CELL_SIZE / 2, -0.01, GRID_SIZE * CELL_SIZE / 2]}>
      <planeGeometry args={[CELL_SIZE * GRID_SIZE, CELL_SIZE * GRID_SIZE]} />
      <meshStandardMaterial color={GROUND_COLOR} side={2 /* DoubleSide */} />
    </mesh>
  );
};

/** Procedural GridMap overlay showing grid lines on top of ground */
export const GridMap: React.FC<{ gridSize?: number }> = ({ gridSize = GRID_SIZE }) => {
  const points = React.useMemo(() => {
    const pts: Array<number> = [];
    for (let i = 0; i <= gridSize; i++) {
      // Vertical lines along Z
      pts.push(i * CELL_SIZE, 0.01, 0);
      pts.push(i * CELL_SIZE, 0.01, gridSize * CELL_SIZE);
      // Horizontal lines along X
      pts.push(0, 0.01, i * CELL_SIZE);
      pts.push(gridSize * CELL_SIZE, 0.01, i * CELL_SIZE);
    }
    return new Float32Array(pts);
  }, [gridSize]);

  return (
    <lineSegments frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={points.length / 3} args={[points, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="#cccccc" linewidth={1} opacity={GRID_OPACITY} transparent />
    </lineSegments>
  );
};

/** GameWorld main Canvas component with Camera, Renderer, and GridHelper */
interface IGameWorldProps {
  units?: IUnitEntity[];
  buildings?: IBuildingEntity[];
  resources?: IResourceNode[];
  cameraPosition?: [number, number, number];
  width?: number;
  height?: number;
}

const DEFAULT_CAM_POS: [number, number, number] = [40, 50, 40];

function SceneContent({ units = [], buildings = [], resources = [] }: Pick<IGameWorldProps, 'units' | 'buildings' | 'resources'>) {
  return (
    <>
      {/* Ground plane – green #2E8B57 rotated -PI/2 around X axis */}
      <GroundPlane />

      {/* Procedural grid map overlay */}
      <GridMap />

      {/* Units – blue cylinders at their positions on the ground */}
      {units.map((u) => (
        <UnitEntity key={u.id} position={[u.position.x, 0.4, u.position.z]} height={0.8} radiusTop={0.3} radiusBottom={0.3} segments={8} />
      ))}

      {/* Buildings – per-type silhouette recipes (#23), base at ground level */}
      {buildings.map((b) => (
        <BuildingEntity key={b.id} buildingType={b.buildingType ?? 'towncenter'} position={[b.position.x, 0, b.position.z]} />
      ))}

      {/* Resources – gold spheres floating slightly above ground */}
      {resources.map((r) => (
        <ResourceNode key={r.id} position={[r.position.x, 0.4, r.position.z]} radius={0.4} widthSegments={16} heightSegments={16} />
      ))}
    </>
  );
}

export const GameWorldCanvas: React.FC<IGameWorldProps> = ({
  units = [],
  buildings = [],
  resources = [],
  cameraPosition = DEFAULT_CAM_POS,
}) => {
  return (
    <div style={{ width: 960, height: 540 }}>
      <Canvas
        camera={{
          position: cameraPosition,
          fov: 60,
        }}
        shadows
        gl={{ antialias: true }}
      >
        <SceneContent units={units} buildings={buildings} resources={resources} />
      </Canvas>
    </div>
  );
};

/** Helper to create sample entities from procedural grid coordinates */
export function generateSampleEntities(): {
  units: IUnitEntity[];
  buildings: IBuildingEntity[];
  resources: IResourceNode[];
} {
  let uid = 0, bid = 0, rid = 0;

  // Place entities across an 8×8 grid of cells (each cell is 8 world units)
  const allUnits: IUnitEntity[] = [
    { id: `unit_${++uid}`, position: { x: 8, z: 8 } },
    { id: `unit_${++uid}`, position: { x: 24, z: 16 } },
    { id: `unit_${++uid}`, position: { x: 40, z: 32 } },
  ];

  const allBuildings: IBuildingEntity[] = [
    { id: `building_${++bid}`, position: { x: 16, z: 16 } },
    { id: `building_${++bid}`, position: { x: 32, z: 24 } },
  ];

  const allResources: IResourceNode[] = [
    { id: `resource_${++rid}`, position: { x: 12, z: 28 } },
    { id: `resource_${++rid}`, position: { x: 28, z: 12 } },
    { id: `resource_${++rid}`, position: { x: 44, z: 44 } },
  ];

  return { units: allUnits, buildings: allBuildings, resources: allResources };
}
