import React from 'react';
import { Html } from '@react-three/drei';
import { gameStore } from '../store/gameStore';
import { PRODUCIBLE_UNITS, QUEUE_CAP, UNIT_COSTS, canAffordUnit, countLivingUnits, countQueuedUnits, popCapFor } from '../systems/ProductionLogic';
import { buildingLabel, unitLabel } from '../systems/Labels';
import type { Building, Unit } from '../types';

const BTN_STYLE: React.CSSProperties = {
  padding: '4px 10px',
  margin: '2px',
  border: '1px solid rgba(255,255,255,0.25)',
  borderRadius: '6px',
  background: 'rgba(46,139,87,0.7)',
  color: '#fff',
  fontFamily: 'monospace',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer',
};

const BTN_DISABLED: React.CSSProperties = {
  ...BTN_STYLE,
  background: 'rgba(60,60,70,0.6)',
  color: '#888',
  cursor: 'not-allowed',
};

/** Cost label like "50g" or "25w/30g" (#3) */
function costLabel(unitType: string): string {
  const c = UNIT_COSTS[unitType];
  if (!c) return '';
  const parts: string[] = [];
  if (c.wood > 0) parts.push(`${c.wood}w`);
  if (c.gold > 0) parts.push(`${c.gold}g`);
  return parts.join('/');
}

/** Spawn panel: shows production buttons (with costs, #3) for the
 *  selected player building. Which units a building can produce lives
 *  in ProductionLogic (#5: town center produces workers; #82: they
 *  gather wood and gold). */
export const SpawnPanel: React.FC = () => {
  const resources = gameStore((s) => s.playerResources);
  const rallyMode = gameStore((s) => s.rallyMode);
  // #36: self-subscribing — no more `building` prop fed by the Scene's
  // per-tick re-render. The production queue mutates in place, so a
  // derived-key selector fires on enqueue/cancel/complete and keeps the
  // queue display fresh.
  const buildingId = gameStore((s) => s.selection.selectedBuildingId);
  gameStore((s) => {
    const id = s.selection.selectedBuildingId;
    if (!id) return '';
    const b = s.entitiesById.get(id) as Building | undefined;
    if (!b) return '';
    // #64: state is part of the derived key so the panel flips from the
    // construction view to the production buttons the moment a site ends.
    // #69: the faction's pop is part of the key too — the train buttons
    // disable the moment the cap fills (roster changes ride entityVersion,
    // the #36 cadence; no per-frame polling). #87: queued (in-training)
    // units reserve pop too, so the key counts them — the buttons disable
    // as soon as the reservations fill the cap.
    const pop = `${countLivingUnits(s.entitiesById, b.faction) + countQueuedUnits(s.entitiesById, b.faction)}/${popCapFor(s.entitiesById, b.faction)}`;
    return `${b.state ?? 'done'}|${b.productionQueue.map((q) => q.unitTypeId).join('|')}|${pop}`;
  });
  const building = buildingId
    ? (gameStore.getState().entitiesById.get(buildingId) as Building | undefined) ?? null
    : null;
  if (!building) return null;

  // #64: construction site — no production UI, just cancel (50 % refund).
  if (building.state === 'site') {
    return (
      <Html position={[building.position.x, building.position.y + 3, building.position.z]} center zIndexRange={[150, 0]}>
        <div data-testid="rts-spawn-panel" style={{
          padding: '8px 12px',
          backgroundColor: 'rgba(15,15,25,0.85)',
          backdropFilter: 'blur(8px)',
          borderRadius: '8px',
          color: '#e0e0e0',
          fontFamily: 'monospace',
          minWidth: '120px',
          boxShadow: '0 2px 12px rgba(0,0,0,0.4)',
        }}>
          <div data-testid="rts-spawn-panel-title" style={{ fontSize: '11px', fontWeight: 700, marginBottom: '4px' }}>
            {buildingLabel(building.buildingType)}
          </div>
          <div style={{ fontSize: '11px', opacity: 0.85, marginBottom: '6px' }}>Under construction…</div>
          <button
            data-testid="cancel-construction"
            title="Cancel construction (50% refund)"
            style={{ ...BTN_STYLE, background: 'rgba(120,30,30,0.7)' }}
            onClick={() => gameStore.getState().cancelConstruction(building.id)}
          >
            Cancel (50% refund)
          </button>
        </div>
      </Html>
    );
  }

  const options = PRODUCIBLE_UNITS[building.buildingType];
  if (!options || options.length === 0) return null;

  const queue = building.productionQueue;
  // #69: caps — visible refusal: the train buttons disable when the
  // queue or the faction pop is full (same pattern as affordability).
  // #87: pop "used" includes the faction's unfinished orders — queued
  // units reserve their slot, matching the store's admission check.
  const snap = gameStore.getState();
  const popUsed = countLivingUnits(snap.entitiesById, building.faction) + countQueuedUnits(snap.entitiesById, building.faction);
  const popCap = popCapFor(snap.entitiesById, building.faction);
  const queueFull = queue.length >= QUEUE_CAP;
  const popFull = popUsed >= popCap;

  const spawn = (unitType: string) => {
    gameStore.getState().queueProduction(building.id, unitType);
  };

  return (
    <Html position={[building.position.x, building.position.y + 3, building.position.z]} center zIndexRange={[150, 0]}>
      <div data-testid="rts-spawn-panel" style={{
        padding: '8px 12px',
        backgroundColor: 'rgba(15,15,25,0.85)',
        backdropFilter: 'blur(8px)',
        borderRadius: '8px',
        color: '#e0e0e0',
        fontFamily: 'monospace',
        minWidth: '120px',
        boxShadow: '0 2px 12px rgba(0,0,0,0.4)',
      }}>
        <div data-testid="rts-spawn-panel-title" style={{ fontSize: '11px', fontWeight: 700, marginBottom: '4px' }}>
          {buildingLabel(building.buildingType)}
        </div>
        <div data-testid="rts-queue-counter" style={{ fontSize: '10px', opacity: 0.85, marginBottom: '4px' }}>
          Queue {queue.length}/{QUEUE_CAP}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap' }}>
          {options.map((u) => {
            // #69: queue full or pop full also disables the button —
            // the store refuses the order either way (no side effects).
            const enabled = canAffordUnit(resources, u) && !queueFull && !popFull;
            return (
              <button
                key={u}
                style={enabled ? BTN_STYLE : BTN_DISABLED}
                disabled={!enabled}
                onClick={() => spawn(u)}
              >
                +{unitLabel(u as Unit['unitType'])} {costLabel(u)}
              </button>
            );
          })}
        </div>
        {queue.length > 0 && (
          <div style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
            {queue.map((q, i) => (
              <span
                key={`${q.unitTypeId}-${i}`}
                style={{ fontSize: '10px', opacity: 0.85, display: 'inline-flex', alignItems: 'center', marginRight: '6px' }}
              >
                +{unitLabel(q.unitTypeId as Unit['unitType'])}
                <button
                  data-testid={`queue-cancel-${i}`}
                  title="Cancel (50% refund)"
                  style={{
                    marginLeft: '3px',
                    padding: '0 4px',
                    border: '1px solid rgba(255,120,120,0.5)',
                    borderRadius: '4px',
                    background: 'rgba(120,30,30,0.6)',
                    color: '#fff',
                    cursor: 'pointer',
                    fontSize: '10px',
                    lineHeight: '14px',
                  }}
                  onClick={() => gameStore.getState().cancelQueueItem(building.id, i)}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
        {/* #10: rally point — click, then click the ground */}
        <button
          data-testid="rally-button"
          style={rallyMode === building.id ? { ...BTN_STYLE, background: 'rgba(70,130,220,0.85)' } : BTN_STYLE}
          onClick={() =>
            gameStore.getState().setRallyMode(rallyMode === building.id ? null : building.id)
          }
        >
          {rallyMode === building.id ? 'Rally…' : 'Rally'}
        </button>
      </div>
    </Html>
  );
};

export default SpawnPanel;
