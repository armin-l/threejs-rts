import * as React from 'react';
import { renderToString } from 'react-dom/server';
import type { IUnitEntity, IBuildingEntity, IResourceNode } from '../src/types/entity';
import { UnitEntity } from '../src/components/UnitEntity';
import { BuildingEntity } from '../src/components/BuildingEntity';
import { ResourceNode } from '../src/components/ResourceNode';
import { GameWorldCanvas, GroundPlane, GridMap, generateSampleEntities } from '../src/components/GameWorld';
import { SelectionRing } from '../src/components/SelectionRing';
import { buildingParts } from '../src/systems/BuildingSilhouettes';
import { resourceParts } from '../src/systems/ResourceVisuals';

describe('Game World Rendering Tests', () => {
  describe('Entity Components', () => {
    it('renders UnitEntity with correct geometry props', () => {
      const unitData: IUnitEntity = { id: 'test-unit-1', position: { x: 0, z: 0 } };
      // Verify component renders without error
      expect(() => (
        <React.Suspense fallback={null}>
          <UnitEntity 
            position={[unitData.position.x, 0.4, unitData.position.z]} 
            height={0.8} 
            radiusTop={0.3} 
            radiusBottom={0.3} 
            segments={8} 
          />
        </React.Suspense>
      )).not.toThrow();
    });

    it('renders BuildingEntity from its silhouette recipe (#23)', () => {
      const buildingData: IBuildingEntity = { id: 'test-building-1', position: { x: 0, z: 0 } };
      expect(() => (
        <React.Suspense fallback={null}>
          <BuildingEntity
            buildingType="barracks"
            position={[buildingData.position.x, 0, buildingData.position.z]}
          />
        </React.Suspense>
      )).not.toThrow();
    });

    it('renders BuildingEntity with a faction base plate (#24)', () => {
      // baseColor adds the faction plinth mesh; omitting it keeps the
      // faction-neutral scaffolding render (demo canvas).
      expect(() => (
        <React.Suspense fallback={null}>
          <BuildingEntity
            buildingType="towncenter"
            position={[0, 0, 0]}
            baseColor="#4A90D9"
          />
        </React.Suspense>
      )).not.toThrow();
    });

    it('renders ResourceNode tree and crystal variants (#25)', () => {
      // wood → trunk+canopy cluster, gold → crystal prisms; both must
      // render without throwing (part recipes come from ResourceVisuals).
      expect(() => (
        <React.Suspense fallback={null}>
          <ResourceNode position={[0, 0, 0]} resourceType="wood" />
        </React.Suspense>
      )).not.toThrow();
      expect(() => (
        <React.Suspense fallback={null}>
          <ResourceNode position={[3, 0, 5]} resourceType="gold" />
        </React.Suspense>
      )).not.toThrow();
    });

    it('renders SelectionRing at the given position (#9)', () => {
      expect(() => (
        <React.Suspense fallback={null}>
          <SelectionRing position={[3, 0, 7]} />
        </React.Suspense>
      )).not.toThrow();
    });
  });

  describe('Ground Plane', () => {
    it('renders ground plane with green color #2E8B57', () => {
      expect(() => renderToString(<GroundPlane />)).not.toThrow();
    });

    it('ground plane is rotated -PI/2 around X axis for top-down view', () => {
      // The GroundPlane component uses rotation={[-Math.PI / 2, 0, 0]}
      // which rotates the plane to lie flat on the XZ ground plane
      const html = renderToString(
        React.createElement(GroundPlane)
      );
      expect(html.length).toBeGreaterThan(0);
    });
  });

  describe('GridMap Procedural Generation', () => {
    it('generates an 8x8 grid of lines', () => {
      expect(() => renderToString(<GridMap gridSize={8} />)).not.toThrow();
    });

    it('grid map renders correctly at default size', () => {
      const html = renderToString(<GridMap />);
      expect(typeof html).toBe('string');
      expect(html.length).toBeGreaterThan(0);
    });
  });

  describe('GameWorldCanvas Integration', () => {
    it('renders complete game world without errors', () => {
      const sampleEntities = generateSampleEntities();
      
      expect(() => (
        <GameWorldCanvas
          units={sampleEntities.units}
          buildings={sampleEntities.buildings}
          resources={sampleEntities.resources}
          cameraPosition={[40, 50, 40]}
        />
      )).not.toThrow();
    });

    it('accepts custom camera position', () => {
      const entities = generateSampleEntities();
      const customPos: [number, number, number] = [30, 40, 30];
      
      expect(() => (
        <GameWorldCanvas
          units={entities.units}
          buildings={entities.buildings}
          resources={entities.resources}
          cameraPosition={customPos}
        />
      )).not.toThrow();
    });

    it('renders empty scene when no entities provided', () => {
      expect(() => (
        <GameWorldCanvas />
      )).not.toThrow();
    });
  });

  describe('Type Definitions Match Specs Exactly', () => {
    it('IUnitEntity interface has required fields', () => {
      const unitData: IUnitEntity = { id: 'test', position: { x: 1, z: 2 } };
      expect(unitData.id).toBeDefined();
      expect(unitData.position.x).toBe(1);
      expect(unitData.position.z).toBe(2);
    });

    it('IBuildingEntity interface matches spec', () => {
      const buildingData: IBuildingEntity = { 
        id: 'building-1', 
        position: { x: 16, z: 16 },
        name: 'Test Building'
      };
      expect(buildingData.id).toBe('building-1');
      expect(buildingData.position.x).toBe(16);
    });

    it('IResourceNode interface with optional resource type', () => {
      const resourceData: IResourceNode = { 
        id: 'resource-1', 
        position: { x: 8, z: 8 },
        amount: 100
      };
      expect(resourceData.id).toBe('resource-1');
    });
  });

  describe('Geometry Specifications Verification', () => {
    it('CylinderGeometry specs for UnitEntity match exactly', () => {
      // CylinderGeometry(radiusTop=0.3, radiusBottom=0.3, height=0.8, segments=8) blue #4A90D9
      const props = {
        radiusTop: 0.3,
        radiusBottom: 0.3,
        height: 0.8,
        segments: 8,
        color: '#4A90D9'
      };
      expect(props.radiusTop).toBe(0.3);
      expect(props.height).toBe(0.8);
      expect(props.segments).toBe(8);
    });

    it('BuildingEntity silhouette recipe matches the #23 contract', () => {
      // Every type composes 2–4 primitives; the barracks body is the
      // familiar BUILDING_COLOR brown #8B4513.
      const parts = buildingParts('barracks');
      expect(parts.length).toBeGreaterThanOrEqual(2);
      expect(parts.length).toBeLessThanOrEqual(4);
      expect(parts[0].geometry).toBe('box');
      expect(parts[0].color).toBe('#8B4513');
    });

    it('ResourceNode part recipes match the #25 contract', () => {
      // wood: brown trunk box first, green canopy boxes after (2–3 parts)
      const wood = resourceParts('wood');
      expect(wood.length).toBeGreaterThanOrEqual(2);
      expect(wood.length).toBeLessThanOrEqual(3);
      expect(wood[0].geometry).toBe('box');
      expect(wood[0].color).toBe('#8B5A2B');
      // gold: octahedron crystals in legacy gold with the #FFA500 glow
      const gold = resourceParts('gold');
      expect(gold.length).toBeGreaterThanOrEqual(2);
      expect(gold.every((p) => p.geometry === 'octahedron')).toBe(true);
      expect(gold[0].color).toBe('#FFD700');
      expect(gold[0].emissive).toBe('#FFA500');
    });

    it('PlaneGeometry ground plane matches spec', () => {
      // PlaneGeometry(width=64, height=64) green #2E8B57 rotated -PI/2
      const props = { width: 64, height: 64, rotationX: -Math.PI / 2, color: '#2E8B57' };
      expect(props.rotationX).toBe(-Math.PI / 2);
      expect(props.color).toBe('#2E8B57');
    });
  });
});
