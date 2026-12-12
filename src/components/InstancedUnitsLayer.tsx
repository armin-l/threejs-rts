// ============================================================
// Three.js RTS — Instanced unit layer (#70, DEC-008)
//
// Above the DEC-008 threshold (>100 units) the unit BODIES render
// through pooled InstancedMeshes instead of one React mesh tree per
// unit: one batch per (silhouette kind × part), matrices + instance
// colours written by a single per-frame driver. React never re-
// renders for motion — the #36 contract is preserved.
//
// The React OVERLAYS (selection ring, HP bar, gathering progress
// bar — the drei <Html> nodes) mount only for units whose overlays
// carry information: selected / damaged / gathering (see
// needsBarOverlay). Healthy idle units mount nothing — that is the
// cost this layer removes.
//
// Below the threshold UnitsLayer keeps the classic per-unit path
// unchanged; this component is only mounted above it.
// ============================================================

import * as React from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { gameStore } from '../store/gameStore';
import type { Unit } from '../types';
import { factionColorSet, type FactionPalette } from '../systems/FactionColors';
import { deathFadeProgress } from '../systems/HitFeedback';
import {
  barMembershipKey,
  buildInstancedBatches,
  unitNeedsHpBar,
  writeInstancedBatch,
  type InstancedBatchSpec,
  type InstancedWriteContext,
} from '../systems/InstancedUnits';
import { consumeClickSuppression } from './BoxSelect';
import { SelectionRing } from './SelectionRing';
import { HPBar } from './HPBar';
import { ProgressBar } from './ProgressBar';

const ORIGIN: [number, number, number] = [0, 0, 0];

interface InstancedUnitsLayerProps {
  /** Fog-filtered roster snapshot — re-passed on entityVersion /
   *  visibility bumps, exactly like the classic UnitsLayer partition. */
  units: Unit[];
  palette: FactionPalette;
  showHPBars: boolean;
  onHoverUnit: (hovered: boolean, id: string) => void;
}

/** #70: capacity bucket — meshes are only rebuilt when the per-kind
 *  count crosses a 32-unit bucket, so spawn/death churn does not
 *  recreate GPU buffers on every roster change. The writer clamps to
 *  the capacity, so a stale (smaller) mesh can never overflow. */
function batchCapacity(count: number): number {
  return Math.max(32, Math.ceil(count / 32) * 32);
}

export const InstancedUnitsLayer = React.memo(function InstancedUnitsLayer({
  units,
  palette,
  showHPBars,
  onHoverUnit,
}: InstancedUnitsLayerProps) {
  const meshRefs = React.useRef(new Map<string, THREE.InstancedMesh>());
  // #70: batches group the roster by (kind × part). Unit references
  // are live — the store mutates entities in place, so the driver
  // reads current positions from them without re-scanning the roster.
  const batches = React.useMemo(() => buildInstancedBatches(units), [units]);
  const batchesRef = React.useRef(batches);
  batchesRef.current = batches;
  // Hover bookkeeping: R3F may not re-fire pointerover when the cursor
  // moves between instances of the SAME mesh, so pointermove keeps the
  // tooltip id current (guarded — no re-render per mouse move).
  const hoverIdRef = React.useRef<string | null>(null);

  // #70: ONE driver for all batches — matrices + instance colours
  // (faction tint, #28 hit flash, #28 death fade) are written
  // imperatively; React never re-renders for motion (#36 contract).
  useFrame(() => {
    const s = gameStore.getState();
    const ctx: InstancedWriteContext = {
      flashes: s.unitFlashes,
      simTime: s.matchElapsedSeconds,
      palette,
    };
    const specs = batchesRef.current;
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      spec.mesh = meshRefs.current.get(spec.id) ?? null;
      writeInstancedBatch(spec, ctx);
    }
  });

  // #7: click selection — same rules as LiveUnit (player units only,
  // shift-add, box-select drag suppression). instanceId → unit id via
  // the frame's id map.
  const handleUnitClick = React.useCallback(
    (spec: InstancedBatchSpec) => (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      // #9: swallow the click that follows a box-select drag release.
      if (consumeClickSuppression()) return;
      const id = spec.ids[e.instanceId ?? -1];
      if (!id) return;
      const u = gameStore.getState().entitiesById.get(id);
      if (!u || u.type !== 'unit') return;
      // #7: enemy units cannot be selected (no commanding the enemy army).
      if (u.faction !== 'player_1') return;
      gameStore.getState().selectUnits([id], e.nativeEvent.shiftKey);
    },
    [],
  );

  // #8: right-click command on a unit (attack/move via resolveOrders).
  const handleUnitContext = React.useCallback(
    (spec: InstancedBatchSpec) => (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      const id = spec.ids[e.instanceId ?? -1];
      if (!id) return;
      gameStore.getState().rightClickCommand({ kind: 'entity', id });
    },
    [],
  );

  const handleHoverOver = React.useCallback(
    (spec: InstancedBatchSpec) => (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      const id = spec.ids[e.instanceId ?? -1];
      if (!id || hoverIdRef.current === id) return;
      hoverIdRef.current = id;
      onHoverUnit(true, id);
    },
    [onHoverUnit],
  );

  // NOTE: no stopPropagation here — the ground plane must keep seeing
  // pointermove for the #21 build ghost, same as the classic path
  // (UnitEntity does not handle pointermove either).
  const handleHoverMove = React.useCallback(
    (spec: InstancedBatchSpec) => (e: ThreeEvent<PointerEvent>) => {
      const id = spec.ids[e.instanceId ?? -1];
      if (!id || hoverIdRef.current === id) return;
      hoverIdRef.current = id;
      onHoverUnit(true, id);
    },
    [onHoverUnit],
  );

  const handleHoverOut = React.useCallback(() => {
    if (hoverIdRef.current === null) return;
    hoverIdRef.current = null;
    onHoverUnit(false, '');
  }, [onHoverUnit]);

  return (
    <>
      {batches.map((spec) => (
        <instancedMesh
          key={spec.id}
          ref={(m) => {
            if (m) meshRefs.current.set(spec.id, m);
            else meshRefs.current.delete(spec.id);
          }}
          args={[undefined, undefined, batchCapacity(spec.units.length)]}
          castShadow
          frustumCulled={false}
          onClick={handleUnitClick(spec)}
          onContextMenu={handleUnitContext(spec)}
          onPointerOver={handleHoverOver(spec)}
          onPointerMove={handleHoverMove(spec)}
          onPointerOut={handleHoverOut}
        >
          {spec.part.geometry === 'box' ? (
            <boxGeometry args={spec.part.args as [number, number, number]} />
          ) : (
            <cylinderGeometry args={spec.part.args as [number, number, number, number]} />
          )}
          {/* White base — faction tint / tool accent / #28 hit flash all
              arrive as instance colours (three multiplies them into the
              shader automatically once instanceColor exists). */}
          <meshStandardMaterial color="#ffffff" />
        </instancedMesh>
      ))}
      <UnitOverlays units={units} palette={palette} showHPBars={showHPBars} />
    </>
  );
});

interface UnitOverlaysProps {
  units: Unit[];
  palette: FactionPalette;
  showHPBars: boolean;
}

/** #70: the React overlays for instanced-mode units — selection ring,
 *  HP bar, gathering progress bar — mounted ONLY for units whose
 *  overlays carry information (selected / damaged / gathering; see
 *  needsBarOverlay). Membership is a stable string signature (#36
 *  pattern): this layer re-renders when the member SET changes —
 *  never per tick — and one driver positions every member group. */
const UnitOverlays = React.memo(function UnitOverlays({
  units,
  palette,
  showHPBars,
}: UnitOverlaysProps) {
  const members = gameStore((s) => barMembershipKey(units, s.selection.selectedUnitIds));
  const groupRefs = React.useRef(new Map<string, THREE.Group | null>());

  // #70: one driver for every overlay group — position (#21) and the
  // #28 death-fade scale, identical contract to LiveUnit's wrapper.
  useFrame(() => {
    const s = gameStore.getState();
    for (const [id, g] of groupRefs.current) {
      if (!g) continue;
      const e = s.entitiesById.get(id);
      if (!e || e.type !== 'unit') {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const u = e as Unit;
      g.position.set(u.position.x, 0, u.position.z);
      const rawFade = u.dying ? deathFadeProgress(u.dyingAt, s.matchElapsedSeconds) : 0;
      const fade = Math.min(Math.max(rawFade, 0), 1);
      g.scale.setScalar(Math.max(1 - fade, 0.001));
    }
  });

  const registerGroup = React.useCallback((id: string, g: THREE.Group | null) => {
    if (g) groupRefs.current.set(id, g);
    else groupRefs.current.delete(id);
  }, []);

  const memberIds = members ? members.split(',') : [];
  return (
    <>
      {memberIds.map((id) => (
        <OverlayUnit
          key={id}
          id={id}
          palette={palette}
          showHPBars={showHPBars}
          registerGroup={registerGroup}
        />
      ))}
    </>
  );
});

interface OverlayUnitProps {
  id: string;
  palette: FactionPalette;
  showHPBars: boolean;
  registerGroup: (id: string, g: THREE.Group | null) => void;
}

/** One overlay member — the exact classic LiveUnit overlay set,
 *  narrowed to the units that need it. Same lifts (1.1 / 1.4), same
 *  components, same narrow subscriptions (#36). */
const OverlayUnit = React.memo(function OverlayUnit({
  id,
  palette,
  showHPBars,
  registerGroup,
}: OverlayUnitProps) {
  // #36: narrow subscriptions — each fires only for its own concern.
  const selected = gameStore((s) => s.selection.selectedUnitIds.includes(id));
  const hp = gameStore((s) => s.entitiesById.get(id)?.hp ?? -1);
  const action = gameStore((s) => {
    const e = s.entitiesById.get(id);
    if (!e || e.type !== 'unit') return 'gone';
    return (e as Unit).action;
  });

  const setRef = React.useCallback(
    (g: THREE.Group | null) => registerGroup(id, g),
    [id, registerGroup],
  );

  // Initial placement — read fresh at render time; from the first
  // frame on the driver owns the transform (same as LiveUnit).
  const init = gameStore.getState().entitiesById.get(id);
  const unit = init && init.type === 'unit' ? (init as Unit) : null;
  if (!unit) return null;
  const colorSet = factionColorSet(unit.faction, palette);

  return (
    <group ref={setRef} position={[unit.position.x, 0, unit.position.z]}>
      {selected && <SelectionRing position={ORIGIN} color={colorSet.ring} />}
      {/* #70: the classic HPBar self-hides at full HP — gating here
          keeps the <Html> node unmounted for healthy units too. */}
      {showHPBars && unitNeedsHpBar(hp, unit.maxHp) && (
        <HPBar position={ORIGIN} hp={hp} maxHp={unit.maxHp} lift={1.1} />
      )}
      {action === 'gathering' && <ProgressBar position={ORIGIN} unit={unit} lift={1.4} />}
    </group>
  );
});