import React from 'react';
import ReactDOM from 'react-dom/client';
import * as THREE from 'three';
import { Canvas, useThree, useFrame, type ThreeEvent } from '@react-three/fiber';
import { gameStore } from './store/gameStore';
import { DEFAULT_NODE_AMOUNT } from './store/state';
import { UnitEntity } from './components/UnitEntity';
import { BoxSelectController, BoxSelectOverlay, consumeClickSuppression } from './components/BoxSelect';
import { SelectionRing } from './components/SelectionRing';
import { BuildingEntity } from './components/BuildingEntity';
import { ResourceNode } from './components/ResourceNode';
import { HUDOverlaySimple, GameOverBanner } from './components/HUDOverlay';
import { Minimap } from './components/Minimap';
import { MainMenu } from './components/MainMenu';
import { ConstructionBar, HPBar } from './components/HPBar';
import { constructionProgress } from './systems/BuildMenuLogic';
import { TerrainTiles } from './components/TerrainTiles';
import { WaterSurface } from './components/WaterSurface';
import { TerrainDecorLayer } from './components/TerrainDecor';
import { FogOverlay } from './components/FogOverlay';
import { isEntityRendered } from './systems/VisibilitySystem';
import { InstancedUnitsLayer } from './components/InstancedUnitsLayer';
import { shouldUseInstancedUnits } from './systems/InstancedUnits';
import { unitVariantSeed } from './systems/UnitVisuals';
import { GridMap } from './components/GameWorld';
import { SpawnPanel } from './components/SpawnPanel';
import { GhostPreview } from './components/GhostPreview';
import { Tooltip } from './components/Tooltip';
import { SettingsPanel } from './components/SettingsPanel';
import { BuildMenu } from './components/BuildMenu';
import { TechPanel } from './components/TechPanel';
import { ProgressBar } from './components/ProgressBar';
import { MatchLogPanel } from './components/MatchLogPanel';
import { OrbitCameraControl } from './components/OrbitCameraControl';
import { factionColorSet, paletteFromColorblind, type FactionPalette } from './systems/FactionColors';
import { flashIntensity, deathFadeProgress } from './systems/HitFeedback';
import { effectiveGraphics } from './systems/SettingsSystem';
import './index.css';
import type { Building, Unit, ResourceNode as ResourceNodeEntity, Vector3 } from './types';

// ============================================================
// #36 — Render-Perf: selector subscriptions instead of the
// whole-store subscription. Before: App and Scene each ran
// useStoreState() (gameStore.subscribe(force)), so the ENTIRE
// React tree re-rendered on every simulation tick (~60/s) and
// reconciled every unit, HP bar and drei <Html> node.
//
// Now:
//   - App/Scene subscribe to narrow slices (phase, resources,
//     graphics settings) that only change discretely.
//   - Rosters come from `entityVersion` (bumped on every entity
//     add/remove; entitiesById itself is mutated in place).
//   - LiveUnit drives position (#21 movement), hit flash (#28)
//     and death fade imperatively via useFrame — React never
//     re-renders a unit for movement or damage.
//   - Everything that used to piggyback on the per-tick re-render
//     (HP bars, progress bars, spawn panel, tooltip) got its own
//     selector subscription.
// ============================================================

/** Stable identity for [0,0,0] position props — lets React.memo bail out. */
const ORIGIN: [number, number, number] = [0, 0, 0];

// ============================================================
// Static world layer: lights, sky, fog, terrain, grid.
// Re-renders only when terrain or showGrid change — never per tick.
// ============================================================
const StaticLayer = React.memo(function StaticLayer({
  terrain,
  showGrid,
}: {
  terrain: React.ComponentProps<typeof TerrainTiles>['terrain'];
  showGrid: boolean;
}) {
  // Sun target at the map centre so the shadow camera frames the
  // whole board instead of the world origin. #79: the 50×50 constants
  // (centre 25, light offset +40, ortho half-extent 45 = 25+20) scale
  // with the map extent — on 96/128 the old values left the sun and
  // shadows framing a corner of the map.
  const span = terrain.gridSize * terrain.cellSize;
  const sunTarget = React.useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(span / 2, 0, span / 2)
    return o
  }, [span])
  const sunOffset = span / 2 + 20

  return (
    <>
      {/* Lighting: PBR (meshStandardMaterial) renders pure black without
          lights — hemisphere ambient + warm directional sun with shadows. */}
      <hemisphereLight args={['#cfe0ff', '#26332a', 0.55]} />
      <directionalLight
        position={[span / 2 + 40, 85, span / 2 + 40]}
        intensity={2.0}
        color="#fff1d6"
        castShadow
        target={sunTarget}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-sunOffset}
        shadow-camera-right={sunOffset}
        shadow-camera-top={sunOffset}
        shadow-camera-bottom={-sunOffset}
        shadow-camera-near={20}
        shadow-camera-far={220}
        shadow-bias={-0.0004}
      />
      <primitive object={sunTarget} />
      {/* Sky + subtle depth fog so the board doesn't float on the page */}
      <color attach="background" args={['#16233a']} />
      {/* #79: fog bounds follow the map extent — the historical 90/200
          framed the 50×50 map; 96/128 would swallow the view otherwise. */}
      <fog attach="fog" args={['#16233a', Math.max(90, terrain.gridSize * terrain.cellSize * 1.4), Math.max(200, terrain.gridSize * terrain.cellSize * 3.2)]} />
      <TerrainTiles terrain={terrain} />
      {showGrid && <GridMap gridSize={Math.ceil((terrain.gridSize * terrain.cellSize) / 8)} />}
    </>
  )
})

// ============================================================
// Invisible ground plane: area selection, smart commands, build
// placement. Handlers read the store via getState() — but the plane
// SIZE follows the map (#79): the historical 50×50 plane at (25,25)
// left every click outside it dead on 96/128 maps, so it re-renders
// when the terrain extent changes (map swaps only — never per tick).
// ============================================================
const GroundPlane = React.memo(function GroundPlane() {
  const span = gameStore((s) => s.terrain.gridSize * s.terrain.cellSize);
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[span / 2, 0.01, span / 2]}
      onClick={(e) => {
        e.stopPropagation()
        // #9: a drag-release must not re-run click selection — the box
        // selection already applied on pointerup.
        if (consumeClickSuppression()) return
        const store = gameStore.getState()
        // #10: rally mode — the next ground click sets the rally point
        // of the building entered into rally mode.
        if (store.rallyMode) {
          store.setRallyPoint(store.rallyMode, { x: e.point.x, y: 0, z: e.point.z })
          store.setRallyMode(null)
          return
        }
        if (store.buildMode) {
          const id = store.placeBuilding(store.buildMode, { x: e.point.x, y: 0, z: e.point.z })
          // #21: keep build mode armed on rejection — the red ghost + flash
          // are the feedback; disarming only happens on success.
          if (id !== null) store.setBuildMode(null)
          return
        }
        store.selectUnitsInArea({ x: e.point.x, z: e.point.z }, 4, e.nativeEvent.shiftKey, 'player_1')
      }}
      onContextMenu={(e) => {
        // #8: right-click = smart command on the ground; cancels build mode.
        e.stopPropagation()
        const store = gameStore.getState()
        if (store.buildMode) {
          store.setBuildMode(null)
          return
        }
        // #10: right-click also cancels rally placement.
        if (store.rallyMode) {
          store.setRallyMode(null)
          return
        }
        store.rightClickCommand({ kind: 'ground', position: { x: e.point.x, z: e.point.z } })
      }}
      onPointerMove={(e) => {
        // #21: build ghost follows the hovered cell while build mode is armed.
        const store = gameStore.getState()
        if (store.buildMode) store.updateBuildGhost(e.point)
      }}
      onPointerLeave={() => gameStore.getState().clearBuildGhost()}
    >
      <planeGeometry args={[span, span]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  )
})

// ============================================================
// One unit: wrapper group (position/scale driven per frame),
// memoized 3D mesh, and the overlays that need React (selection
// ring, HP bar, progress bar). The per-frame driver owns motion
// and the #28 hit flash / death fade — React only re-renders on
// selection, HP or action changes of THIS unit.
// ============================================================
interface LiveUnitProps {
  id: string;
  unitType: Unit['unitType'];
  faction: Unit['faction'];
  palette: FactionPalette;
  showHPBars: boolean;
  onHoverUnit: (hovered: boolean, id: string) => void;
}

const LiveUnit = React.memo(function LiveUnit({
  id,
  unitType,
  faction,
  palette,
  showHPBars,
  onHoverUnit,
}: LiveUnitProps) {
  const wrapperRef = React.useRef<THREE.Group>(null);
  const matRefs = React.useRef<THREE.MeshStandardMaterial[]>([]);
  // #36: narrow subscriptions — each fires only for its own concern.
  const selected = gameStore((s) => s.selection.selectedUnitIds.includes(id));
  const hp = gameStore((s) => s.entitiesById.get(id)?.hp ?? -1);
  const action = gameStore((s) => {
    const e = s.entitiesById.get(id);
    if (!e || e.type !== 'unit') return 'gone';
    return (e as Unit).action;
  });

  // #36: per-frame driver — position (#21 movement), hit flash (#28)
  // and death fade are imperative; React never re-renders the unit
  // for motion. Pausing the sim freezes the clock, so a mid-flash
  // pause keeps the flash visible (E2E #28 depends on this).
  useFrame(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const s = gameStore.getState();
    const e = s.entitiesById.get(id);
    if (!e || e.type !== 'unit') return;
    const u = e as Unit;
    wrapper.position.set(u.position.x, 0, u.position.z);
    // Clamp like the old prop-based path: bad input can never produce
    // NaN matrices.
    const rawFade = u.dying ? deathFadeProgress(u.dyingAt, s.matchElapsedSeconds) : 0;
    const fade = Math.min(Math.max(rawFade, 0), 1);
    wrapper.scale.setScalar(Math.max(1 - fade, 0.001));
    const flash = Math.min(Math.max(flashIntensity(s.unitFlashes, id, s.matchElapsedSeconds), 0), 1);
    const mats = matRefs.current;
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      m.emissiveIntensity = flash;
      m.opacity = 1 - fade;
      const transparent = fade > 0;
      if (m.transparent !== transparent) m.transparent = transparent;
    }
  });

  // Stable handlers — keeps the memo on UnitEntity effective.
  const handleHover = React.useCallback((h: boolean) => onHoverUnit(h, id), [onHoverUnit, id]);
  const handleClick = React.useCallback((e: ThreeEvent<MouseEvent>) => {
    // #9: swallow the click that follows a box-select drag release.
    if (consumeClickSuppression()) return;
    // #7: precise click selection; shift-click adds. Enemy units
    // cannot be selected (no commanding the enemy army).
    if (faction !== 'player_1') return;
    gameStore.getState().selectUnits([id], e.nativeEvent.shiftKey);
  }, [faction, id]);
  const handleContext = React.useCallback(() => {
    // #8: right-click on a unit — enemies are attacked by combat
    // units, friends/neighbors are moved (resolveOrders decides).
    gameStore.getState().rightClickCommand({ kind: 'entity', id });
  }, [id]);

  // Initial placement — read fresh at render time; from the first
  // frame on the driver owns the transform, so re-renders (selection,
  // HP) never snap a moving unit.
  const init = gameStore.getState().entitiesById.get(id);
  const unit = init && init.type === 'unit' ? (init as Unit) : null;
  const colorSet = factionColorSet(faction, palette);

  return (
    <group ref={wrapperRef} position={unit ? [unit.position.x, 0, unit.position.z] : ORIGIN}>
      <UnitEntity
        unitType={unitType}
        color={colorSet.unit}
        position={ORIGIN}
        /* #91: seeded pose variation — same seed the instanced path
           derives for this unit id (canonical pose when 0). */
        variantSeed={unitVariantSeed(id)}
        matRefs={matRefs}
        onHover={handleHover}
        onClick={handleClick}
        onContextMenu={handleContext}
      />
      {selected && <SelectionRing position={ORIGIN} color={colorSet.ring} />}
      {showHPBars && unit && <HPBar position={ORIGIN} hp={hp} maxHp={unit.maxHp} lift={1.1} />}
      {action === 'gathering' && unit && <ProgressBar position={ORIGIN} unit={unit} lift={1.4} />}
    </group>
  );
});

/** All units — re-partitions only when the roster changes (entityVersion). */
const UnitsLayer = React.memo(function UnitsLayer({
  palette,
  showHPBars,
  onHoverUnit,
}: {
  palette: FactionPalette;
  showHPBars: boolean;
  onHoverUnit: (hovered: boolean, id: string) => void;
}) {
  // #36: entitiesById is mutated in place — the version subscription below
  // is what makes this layer re-render (on roster changes only, never per
  // tick); the single-pass partition then runs on those re-renders.
  // One iteration, zero intermediate arrays (kept from the #36-Teil).
  gameStore((s) => s.entityVersion);
  // #80: fog-of-war filter — re-render on visibility-set changes only
  // (roster-like cadence); the filter reads live positions at render time.
  gameStore((s) => s.visibilityVersion);
  // #80: the fog toggle itself must re-render the layer — otherwise a
  // setGraphics({fogOfWar}) flip leaves the filter stale until the next
  // roster/visibility bump (tests toggle fog on a paused match).
  gameStore((s) => s.settings.settings.graphics.fogOfWar);
  const fogState = gameStore.getState();
  const fogOn = fogState.settings.settings.graphics.fogOfWar;
  const playerSet = fogState.visibilitySets.get('player_1');
  const units: Unit[] = [];
  for (const e of fogState.entitiesById.values()) {
    if (e.type === 'unit' && isEntityRendered(fogOn, playerSet, e)) units.push(e as Unit);
  }

  // #70 / DEC-008: above the threshold (>100 units) the unit bodies
  // render through pooled InstancedMeshes (one batch per kind x part,
  // one driver) and the React overlays — selection ring, HP bar,
  // gathering progress bar — mount only for units whose overlays carry
  // information (selected / damaged / gathering). Below the threshold
  // the classic per-unit path runs unchanged — no risk for short
  // matches. The selector architecture (#36) is untouched either way.
  if (shouldUseInstancedUnits(units.length)) {
    return (
      <InstancedUnitsLayer
        units={units}
        palette={palette}
        showHPBars={showHPBars}
        onHoverUnit={onHoverUnit}
      />
    );
  }

  return (
    <>
      {units.map((u) => (
        <LiveUnit
          key={u.id}
          id={u.id}
          unitType={u.unitType}
          faction={u.faction}
          palette={palette}
          showHPBars={showHPBars}
          onHoverUnit={onHoverUnit}
        />
      ))}
    </>
  );
});

// ============================================================
// One building: static mesh + HP bar + rally marker. Subscribes
// to its own HP (buildings take damage — sappers get a bonus vs
// buildings). Positions are static, so no per-frame driver.
// ============================================================
interface LiveBuildingProps {
  id: string;
  buildingType: Building['buildingType'];
  faction: Building['faction'];
  palette: FactionPalette;
  showHPBars: boolean;
  selected: boolean;
  rallyPoint: Vector3 | null;
  onHoverUnit: (hovered: boolean, id: string) => void;
}

const LiveBuilding = React.memo(function LiveBuilding({
  id,
  buildingType,
  faction,
  palette,
  showHPBars,
  selected,
  rallyPoint,
  onHoverUnit,
}: LiveBuildingProps) {
  const hp = gameStore((s) => s.entitiesById.get(id)?.hp ?? -1);
  // #64: construction progress for sites — null when the building is done
  // (or gone), so finished buildings render no progress bar.
  const construction = gameStore((s) => {
    const e = s.entitiesById.get(id);
    if (!e || e.type !== 'building') return null;
    const b = e as Building;
    return b.state === 'site' ? constructionProgress(b) : null;
  });
  const handleHover = React.useCallback((h: boolean) => onHoverUnit(h, id), [onHoverUnit, id]);
  const handleClick = React.useCallback(() => {
    gameStore.getState().selectBuilding(id);
  }, [id]);
  const handleContext = React.useCallback(() => {
    gameStore.getState().rightClickCommand({ kind: 'entity', id });
  }, [id]);

  const init = gameStore.getState().entitiesById.get(id) as Building | undefined;
  if (!init) return null;

  return (
    <>
      <BuildingEntity
        buildingType={buildingType}
        position={[init.position.x, 0, init.position.z]}
        selected={selected}
        baseColor={factionColorSet(faction, palette).building}
        onClick={handleClick}
        onContextMenu={handleContext}
        onHover={handleHover}
      />
      {showHPBars && <HPBar position={[init.position.x, 1, init.position.z]} hp={hp} maxHp={init.maxHp} lift={2.2} />}
      {/* #64: construction progress over rising sites */}
      {showHPBars && construction !== null && (
        <ConstructionBar position={[init.position.x, 1, init.position.z]} progress={construction} lift={2.9} />
      )}
      {/* #10: rally point marker of the selected building */}
      {selected && rallyPoint && (
        <SelectionRing
          position={[rallyPoint.x, 0, rallyPoint.z]}
          color={factionColorSet('player_1', palette).ring}
        />
      )}
    </>
  );
});

const BuildingsLayer = React.memo(function BuildingsLayer({
  palette,
  showHPBars,
  onHoverUnit,
}: {
  palette: FactionPalette;
  showHPBars: boolean;
  onHoverUnit: (hovered: boolean, id: string) => void;
}) {
  // #36: version subscription = re-render trigger, see UnitsLayer.
  gameStore((s) => s.entityVersion);
  // #80: fog-of-war filter — enemy buildings outside player vision are not
  // drawn (buildings are static, so the position filter never goes stale).
  gameStore((s) => s.visibilityVersion);
  // #80: the fog toggle itself must re-render the layer (see UnitsLayer) —
  // a setGraphics({fogOfWar}) flip on a paused match has no roster/visibility
  // bump, so without this subscription the building filter stays stale.
  gameStore((s) => s.settings.settings.graphics.fogOfWar);
  const selectedBuildingId = gameStore((s) => s.selection.selectedBuildingId);
  const rallyPoints = gameStore((s) => s.rallyPoints);
  const fogState = gameStore.getState();
  const fogOn = fogState.settings.settings.graphics.fogOfWar;
  const playerSet = fogState.visibilitySets.get('player_1');
  const buildings: Building[] = [];
  for (const e of fogState.entitiesById.values()) {
    if (e.type === 'building' && isEntityRendered(fogOn, playerSet, e)) buildings.push(e as Building);
  }

  return (
    <>
      {buildings.map((b) => (
        <LiveBuilding
          key={b.id}
          id={b.id}
          buildingType={b.buildingType}
          faction={b.faction}
          palette={palette}
          showHPBars={showHPBars}
          selected={selectedBuildingId === b.id}
          rallyPoint={selectedBuildingId === b.id ? rallyPoints[b.id] ?? null : null}
          onHoverUnit={onHoverUnit}
        />
      ))}
    </>
  );
});

// ============================================================
// #46: one resource node — mesh from ResourceVisuals, scaled by
// its remaining amount (100 % → 30 %). The amount is read by a
// per-frame useFrame driver (same pattern as LiveUnit): draining
// a node never re-renders React; the roster subscription in
// NodesLayer below only fires when a node appears/disappears.
// ============================================================
const NODE_MIN_SCALE = 0.3;

const LiveResourceNode = React.memo(function LiveResourceNode({
  id,
  resourceType,
  onHoverUnit,
}: {
  id: string;
  resourceType: 'gold' | 'wood';
  onHoverUnit: (hovered: boolean, id: string) => void;
}) {
  const groupRef = React.useRef<THREE.Group>(null);
  const init = gameStore.getState().entitiesById.get(id) as ResourceNodeEntity | undefined;
  const handleHover = React.useCallback((h: boolean) => onHoverUnit(h, id), [onHoverUnit, id]);
  const handleContext = React.useCallback(() => {
    gameStore.getState().rightClickCommand({ kind: 'entity', id });
  }, [id]);

  useFrame(() => {
    const g = groupRef.current;
    if (!g) return;
    const e = gameStore.getState().entitiesById.get(id);
    if (!e || e.type !== 'resource_node') return;
    const node = e as ResourceNodeEntity;
    const max = node.maxAmount && node.maxAmount > 0 ? node.maxAmount : DEFAULT_NODE_AMOUNT;
    const frac = Math.min(Math.max(node.amount / max, 0), 1);
    const scale = NODE_MIN_SCALE + (1 - NODE_MIN_SCALE) * frac;
    if (Number.isFinite(scale)) g.scale.setScalar(scale);
  });

  if (!init) return null;
  return (
    <group ref={groupRef} position={[init.position.x, 0, init.position.z]}>
      <ResourceNode
        position={ORIGIN}
        resourceType={resourceType}
        onHover={handleHover}
        onContextMenu={handleContext}
      />
    </group>
  );
});

/** All resource nodes — static; re-mount only on roster changes. */
const NodesLayer = React.memo(function NodesLayer({
  onHoverUnit,
}: {
  onHoverUnit: (hovered: boolean, id: string) => void;
}) {
  // #36: version subscription = re-render trigger, see UnitsLayer.
  // #46: depletion shrinks nodes via the per-frame driver inside
  // LiveResourceNode — no re-render needed for amount changes.
  gameStore((s) => s.entityVersion);
  const nodes: ResourceNodeEntity[] = [];
  for (const e of gameStore.getState().entitiesById.values()) {
    if (e.type === 'resource_node') nodes.push(e as ResourceNodeEntity);
  }

  return (
    <>
      {nodes.map((r) => (
        <LiveResourceNode
          key={r.id}
          id={r.id}
          resourceType={r.resourceType}
          onHoverUnit={onHoverUnit}
        />
      ))}
    </>
  );
});

// ============================================================
// #47: in-flight projectiles — one InstancedMesh pool with fixed
// capacity (zero mount/unmount churn): every frame the layer reads
// the live list and writes one matrix per arrow along a slight arc.
// Time base is matchElapsedSeconds, so the flight freezes while the
// sim is paused — same contract as the hit flashes (#28). The layer
// never subscribes to the store for movement; spawns/landings only
// change `mesh.count` inside the frame loop.
// ============================================================
const PROJECTILE_POOL = 128;
const PROJECTILE_ARC = 0.4;

const ProjectilesLayer = React.memo(function ProjectilesLayer() {
  const meshRef = React.useRef<THREE.InstancedMesh>(null);
  const dummy = React.useMemo(() => new THREE.Object3D(), []);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const { projectiles, matchElapsedSeconds } = gameStore.getState();
    let n = 0;
    for (const p of projectiles) {
      if (n >= PROJECTILE_POOL) break;
      const t = Math.min(Math.max(((matchElapsedSeconds - p.launchedAtS) * 1000) / p.durationMs, 0), 1);
      dummy.position.set(
        p.from.x + (p.to.x - p.from.x) * t,
        p.from.y + (p.to.y - p.from.y) * t + PROJECTILE_ARC * Math.sin(Math.PI * t),
        p.from.z + (p.to.z - p.from.z) * t,
      );
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      n += 1;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, PROJECTILE_POOL]}
      frustumCulled={false}
      raycast={() => null}
    >
      <sphereGeometry args={[0.2, 8, 6]} />
      <meshBasicMaterial color="#ffe9a8" toneMapped={false} />
    </instancedMesh>
  );
});

const Scene: React.FC = () => {
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  // #36: narrow subscriptions — Scene re-renders on settings/terrain
  // changes or hover only, never on simulation ticks.
  const colorblind = gameStore((s) => s.settings.settings.accessibility.colorblindPalette);
  const showGrid = gameStore((s) => s.settings.settings.graphics.showGrid);
  const showHPBars = gameStore((s) => s.settings.settings.graphics.showHPBars);
  const terrain = gameStore((s) => s.terrain);
  // #24: faction colours — the colourblind toggle recolours units,
  // building base plates and selection rings in one go.
  const palette = React.useMemo(() => paletteFromColorblind(colorblind), [colorblind]);
  const onHoverUnit = React.useCallback((hovered: boolean, id: string) => {
    setHoveredId(hovered ? id : null);
  }, []);

  return (
    <>
      <StaticLayer terrain={terrain} showGrid={showGrid} />
      {/* #81: relief + deco layers (visual-only, raycast disabled) and the
          masked wave overlay — no logic coupling on purpose. */}
      <TerrainDecorLayer terrain={terrain} />
      <WaterSurface terrain={terrain} />
      {/* #80: fog-of-war dimming — mask re-bakes on visibilityVersion only */}
      <FogOverlay terrain={terrain} />
      <GroundPlane />
      <UnitsLayer palette={palette} showHPBars={showHPBars} onHoverUnit={onHoverUnit} />
      <BuildingsLayer palette={palette} showHPBars={showHPBars} onHoverUnit={onHoverUnit} />
      <NodesLayer onHoverUnit={onHoverUnit} />

      {/* #47: arrows in flight — pooled InstancedMesh, per-frame driver */}
      <ProjectilesLayer />

      {hoveredId && <Tooltip entityId={hoveredId} />}

      {/* #21: build ghost preview — only renders while build mode is armed */}
      <GhostPreview />

      <SpawnPanel />
    </>
  );
};

// ============================================================
// Test bridge: exposes the store and a world->screen projector on
// window.__rts so E2E tests (Playwright) can assert state and click
// precise 3D positions. #38: mounted only under import.meta.env.DEV,
// so the production bundle never exposes the cheat surface.
// ============================================================
interface RtsDebugBridge {
  store: typeof gameStore
  project: (x: number, y: number, z: number) => { x: number; y: number }
  /** Current OrbitControls target (#22 minimap click tests). */
  getCameraTarget: () => { x: number; z: number } | null
}

const TestBridge: React.FC = () => {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  // drei's `makeDefault` on OrbitControls publishes the instance here.
  const controls = useThree((s) => s.controls) as { target?: { x: number; z: number } } | null
  React.useEffect(() => {
    const w = window as Window & { __rts?: RtsDebugBridge }
    w.__rts = {
      store: gameStore,
      project: (x: number, y: number, z: number) => {
        // #79: v.project() reads matrixWorldInverse — a stale matrix when no
        // frame has rendered since the last controls change (headless renders
        // at ~2 fps). Refresh it here so pixel-crop tests sample the box the
        // camera ACTUALLY looks at, not the last rendered frame's box.
        camera.updateMatrixWorld()
        const v = new THREE.Vector3(x, y, z).project(camera)
        return { x: (v.x * 0.5 + 0.5) * size.width, y: (-v.y * 0.5 + 0.5) * size.height }
      },
      getCameraTarget: () =>
        controls?.target ? { x: controls.target.x, z: controls.target.z } : null,
    }
    return () => { delete w.__rts }
  }, [camera, size, controls])
  return null
}

// ============================================================
// WebGL availability: graceful fallback instead of a white screen
// ============================================================

/** One-shot WebGL support probe. Browsers without a working WebGL context
 *  (disabled GPU, blocklisted drivers) would otherwise crash the Three.js
 *  renderer and leave a blank page. */
const WEBGL_SUPPORTED = (() => {
  try {
    const probe = document.createElement('canvas')
    return Boolean(probe.getContext('webgl2') ?? probe.getContext('webgl'))
  } catch {
    return false
  }
})()

/** Shown instead of the game when WebGL is unavailable or the renderer
 *  fails to initialise. */
const WebGLOffFallback: React.FC = () => (
  <div
    data-testid="webgl-fallback"
    style={{
      width: '100vw',
      height: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: '#1a1d23',
      color: '#e8e8e8',
      fontFamily: 'system-ui, sans-serif',
      padding: 24,
      boxSizing: 'border-box',
    }}
  >
    <div style={{ maxWidth: 540, lineHeight: 1.6 }}>
      <h1 style={{ fontSize: 22, marginTop: 0 }}>WebGL is not available</h1>
      <p>Your browser could not create a WebGL context, so the 3D game world cannot be displayed.</p>
      <ul style={{ paddingLeft: 20 }}>
        <li>
          Enable hardware acceleration: Chrome/Brave → Settings → System → “Use graphics
          acceleration when available”, then restart the browser.
        </li>
        <li>
          Check <code>chrome://gpu</code> (Brave: <code>brave://gpu</code>) for blocked or
          disabled features.
        </li>
        <li>Update your graphics driver, or try a different browser (Firefox, Edge).</li>
      </ul>
    </div>
  </div>
)

/** Catches renderer-creation errors that slip past the probe (late context
 *  creation failure, lost GPU context) and shows the fallback instead of
 *  crashing the whole React tree. */
class CanvasErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('[rts] WebGL renderer failed to initialise:', error)
  }
  render() {
    return this.state.failed ? <WebGLOffFallback /> : this.props.children
  }
}

const App: React.FC = () => {
  // #36: narrow subscriptions — App re-renders on discrete concerns
  // (phase, resources, graphics), never on simulation ticks.
  const phase = gameStore((s) => s.phaseConfig.phase);
  const winner = gameStore((s) => s.phaseConfig.winner);
  const reason = gameStore((s) => s.phaseConfig.reason);
  const wood = gameStore((s) => s.playerResources.wood);
  const gold = gameStore((s) => s.playerResources.gold);
  const graphics = gameStore((s) => s.settings.settings.graphics);
  // #37: quality preset + explicit toggles -> effective render flags
  // (dpr is preset-driven; shadows/antialias are tier-capped by quality).
  const eff = effectiveGraphics(graphics);
  // Stable gl params — keeps the Canvas from re-creating renderer state.
  const glParams = React.useMemo(() => ({ antialias: eff.antialias }), [eff.antialias]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // First genuine user gesture unlocks WebAudio (Chrome autoplay policy).
      gameStore.getState().sound.unlock()
      // Don't hijack keystrokes while typing into text-entry controls.
      // Checkboxes/sliders/selects don't consume printable keys, so
      // keybindings must keep working while they hold focus.
      const target = e.target as HTMLElement | null
      if (target) {
        const tag = target.tagName
        const inputType = tag === 'INPUT' ? (target as HTMLInputElement).type : ''
        const isTextEntry =
          tag === 'TEXTAREA' ||
          target.isContentEditable ||
          (tag === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit', 'color', 'file'].includes(inputType))
        if (isTextEntry) return
      }
      const action = gameStore.getState().handleKey(e.key, { ctrl: e.ctrlKey })
      // #11: Ctrl+1..9 would switch browser tabs — swallow handled keys.
      if (action) e.preventDefault()
    }
    const onPointer = () => gameStore.getState().sound.unlock()
    // #8: right-click is a game command — never show the browser menu.
    const onContextMenu = (e: MouseEvent) => e.preventDefault()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointer, { once: true })
    window.addEventListener('contextmenu', onContextMenu)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('contextmenu', onContextMenu)
    }
  }, [])

  if (!WEBGL_SUPPORTED) return <WebGLOffFallback />

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <CanvasErrorBoundary>
        {/* #30: start centred on the 50×50 map — OrbitCameraControl sets the
            orbit target to (25,0,25) on mount; this offset (15,30,15) keeps
            the old isometric angle while framing the map centre. */}
        <Canvas data-testid="rts-canvas" camera={{ position: [40, 30, 40], fov: 60 }} dpr={eff.dpr} shadows={eff.shadows} gl={glParams}>
          <Scene />
          <OrbitCameraControl />
          {/* #38: dev-only — production builds must not expose window.__rts */}
          {import.meta.env.DEV && <TestBridge />}
          <BoxSelectController />
        </Canvas>
      </CanvasErrorBoundary>
      {/* #87 e2e regression fix: the settings overlay must stack ABOVE the
          build menu. Both panels are right-aligned and physically overlap;
          with the menu first in DOM order, its pointer-interactive buttons
          painted over the settings keybinding inputs and swallowed clicks
          (the taller 7-button menu after #69 made the overlap hit the pause
          input — BUG-012 e2e guard). DOM order, not z-index: a z-index here
          would also lift the panel above MainMenu/GameOverBanner. */}
      <BuildMenu />
      <SettingsPanel />
      <TechPanel />
      <MatchLogPanel />
      {phase === 'gameover' && <GameOverBanner winner={winner ?? null} reason={reason ?? null} />}
      <BoxSelectOverlay />
      <HUDOverlaySimple wood={wood} gold={gold} />
      <Minimap />
      {phase === 'menu' && <MainMenu />}
    </div>
  )
}

// Drive the game loop
let raf = 0
const loop = () => {
  gameStore.getState().tickTurn()
  raf = requestAnimationFrame(loop)
}
raf = requestAnimationFrame(loop)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

// Cleanup on unload
window.addEventListener('beforeunload', () => cancelAnimationFrame(raf))
