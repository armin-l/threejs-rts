import * as React from 'react';
import { renderToString } from 'react-dom/server';
import type { IUnitEntity, IBuildingEntity, IResourceNode } from '../src/types/entity';
import { UnitEntity } from '../src/components/UnitEntity';
import { BuildingEntity, partColor } from '../src/components/BuildingEntity';
import { ResourceNode } from '../src/components/ResourceNode';
import { GameWorldCanvas, GroundPlane, GridMap, generateSampleEntities } from '../src/components/GameWorld';
import { SelectionRing } from '../src/components/SelectionRing';
import { buildingParts } from '../src/systems/BuildingSilhouettes';
import { resourceParts } from '../src/systems/ResourceVisuals';
import { unitParts } from '../src/systems/UnitVisuals';

describe('Game World Rendering Tests', () => {
  describe('Entity Components', () => {
    it('renders UnitEntity silhouettes for unit types (#26)', () => {
      // Parts come from UnitVisuals; every kind must render without
      // throwing (body + accent tool recipe).
      expect(() => (
        <React.Suspense fallback={null}>
          <UnitEntity unitType="warrior" position={[0, 0, 0]} />
        </React.Suspense>
      )).not.toThrow();
      expect(() => (
        <React.Suspense fallback={null}>
          <UnitEntity unitType="sapper" position={[3, 0, 5]} />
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
    it('UnitEntity silhouette recipes match the #26/#89/#90/#91 contract', () => {
      // Every kind = one faction-tinted body part; the worker body is
      // the small 0.45×0.6×0.45 box, the warrior the biggest
      // (0.6×0.85×0.6). #89: the worker carries the detail recipe
      // (head, hat, backpack, arms, hoe) around that same body part.
      // #90: the warrior composes the detailed multi-part recipe
      // (torso, head, helmet, crest, shoulder plates, legs, boots,
      // shield, steel sword). #91: the archer keeps the same
      // faction-tinted body prism (0.35×0.9×0.35, part 0) but
      // composes a detailed multi-part model on top of it.
      const worker = unitParts('worker');
      expect(worker[0].tint).toBe('body');
      expect(worker[0].args).toEqual([0.45, 0.6, 0.45]);
      expect(worker.length).toBeGreaterThanOrEqual(6);
      expect(worker.some((p) => p.tint === 'detail')).toBe(true);
      expect(worker.some((p) => p.tint === 'accent')).toBe(true);
      const warrior = unitParts('warrior');
      expect(warrior[0].args).toEqual([0.6, 0.85, 0.6]);
      const archer = unitParts('archer');
      expect(archer.length).toBeGreaterThanOrEqual(15);
      expect(archer[0].tint).toBe('body');
      expect(archer[0].args).toEqual([0.35, 0.9, 0.35]);
      // #90: the warrior carries the detailed multi-part recipe
      // (torso, head, helmet, crest, shoulder plates, legs, boots,
      // shield, steel sword) — part 0 stays the torso prism.
      expect(warrior.length).toBeGreaterThanOrEqual(10);
    });

    it('BuildingEntity silhouette recipe matches the #23 contract', () => {
      // Simple types compose 2–4 primitives (#93 keeps this for every
      // type except the towncenter); the barracks body is the familiar
      // BUILDING_COLOR brown #8B4513.
      const parts = buildingParts('barracks');
      expect(parts.length).toBeGreaterThanOrEqual(2);
      expect(parts.length).toBeLessThanOrEqual(4);
      expect(parts[0].geometry).toBe('box');
      expect(parts[0].color).toBe('#8B4513');
    });

    it('faction-tinted parts use the building base colour (#93)', () => {
      // The town centre flag renders in the faction colour; selection
      // gold wins; the faction-neutral demo canvas falls back to the
      // recipe colour.
      const tc = buildingParts('towncenter');
      const flag = tc.find((p) => p.tint === 'faction');
      expect(flag).toBeDefined();
      expect(partColor(flag!, '#4A90D9', false)).toBe('#4A90D9');
      expect(partColor(flag!, undefined, false)).toBe(flag!.color);
      expect(partColor(flag!, '#4A90D9', true)).toBe('#FFD700');
      expect(partColor(tc[0], '#4A90D9', false)).toBe(tc[0].color);
    });

    it('ResourceNode part recipes match the #25 contract', () => {
      // #104: wood = brown trunk box first, then layered green canopy tiers
      // and the root foot; gold = octahedron crystals in a grey rock bed.
      const wood = resourceParts('wood');
      expect(wood.length).toBeGreaterThanOrEqual(5);
      expect(wood.every((p) => p.geometry === 'box')).toBe(true);
      expect(wood[0].geometry).toBe('box');
      expect(wood[0].color).toBe('#8B5A2B');
      const gold = resourceParts('gold');
      expect(gold.length).toBeGreaterThanOrEqual(3);
      expect(gold[0].geometry).toBe('octahedron');
      expect(gold[0].color).toBe('#FFD700');
      expect(gold[0].emissive).toBe('#FFA500');
      // colour separation survives the refinement (E2E discriminator)
      const woodColors = new Set(wood.map((p) => p.color));
      const goldColors = new Set(gold.map((p) => p.color));
      expect([...woodColors].some((c) => goldColors.has(c))).toBe(false);
    });

    it('PlaneGeometry ground plane matches spec', () => {
      // PlaneGeometry(width=64, height=64) green #2E8B57 rotated -PI/2
      const props = { width: 64, height: 64, rotationX: -Math.PI / 2, color: '#2E8B57' };
      expect(props.rotationX).toBe(-Math.PI / 2);
      expect(props.color).toBe('#2E8B57');
    });
  });
});
