import * as React from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { create } from 'zustand';
import { gameStore } from '../store/gameStore';

/**
 * Box selection (#9): left-drag draws a screen-space rectangle; on release
 * every player unit whose projected position falls inside it is selected
 * (Shift adds to the existing selection). Mirrors the classic RTS feel and
 * replaces the old radius-4 ground click as the main selection tool.
 */

const DRAG_THRESHOLD_PX = 5;

interface BoxRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface BoxSelectState {
  rect: BoxRect | null;
  setRect: (rect: BoxRect | null) => void;
}

export const useBoxSelectStore = create<BoxSelectState>((set) => ({
  rect: null,
  setRect: (rect) => set({ rect }),
}));

/** Projects a world position to canvas-relative pixels (same math as the
 *  TestBridge project() helper). */
function projectToCanvas(
  x: number,
  y: number,
  z: number,
  camera: THREE.Camera,
  width: number,
  height: number,
): { x: number; y: number } {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height };
}

/** Selects all player_1 units whose screen position lies in the rect. */
export function boxSelect(
  rect: BoxRect,
  additive: boolean,
  camera: THREE.Camera,
  width: number,
  height: number,
): number {
  const state = gameStore.getState();
  const minX = Math.min(rect.x1, rect.x2);
  const maxX = Math.max(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const maxY = Math.max(rect.y1, rect.y2);

  const ids: string[] = [];
  state.entitiesById.forEach((entity) => {
    if (entity.type !== 'unit' || entity.faction !== 'player_1') return;
    const p = projectToCanvas(entity.position.x, 0.4, entity.position.z, camera, width, height);
    if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) ids.push(entity.id);
  });

  state.selectUnits(ids, additive);
  return ids.length;
}

/** Lives inside the Canvas: tracks left-button drags on the canvas element
 *  and turns a released drag (past the threshold) into a box selection. */
export const BoxSelectController: React.FC = () => {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);

  React.useEffect(() => {
    const canvas = gl.domElement;
    let start: { x: number; y: number } | null = null;
    let dragging = false;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return; // left button only
      clickSuppressed = false; // a new gesture cancels any stale suppression
      start = { x: e.clientX, y: e.clientY };
      dragging = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!dragging && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        dragging = true;
      }
      if (dragging) {
        useBoxSelectStore.getState().setRect({
          x1: start.x,
          y1: start.y,
          x2: e.clientX,
          y2: e.clientY,
        });
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!start || e.button !== 0) return;
      const wasDragging = dragging;
      const rect = wasDragging
        ? { x1: start.x, y1: start.y, x2: e.clientX, y2: e.clientY }
        : null;
      start = null;
      dragging = false;
      useBoxSelectStore.getState().setRect(null);

      if (rect) {
        // Convert client coords to canvas-relative before testing.
        const bounds = canvas.getBoundingClientRect();
        const localRect = {
          x1: rect.x1 - bounds.left,
          y1: rect.y1 - bounds.top,
          x2: rect.x2 - bounds.left,
          y2: rect.y2 - bounds.top,
        };
        boxSelect(localRect, e.shiftKey, camera, size.width, size.height);
        // A drag-release must not also fire the ground/unit click handlers.
        // R3F synthesizes click on pointerup, so swallow the next one.
        suppressNextClick();
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [camera, gl, size]);

  return null;
};

// Click suppression shared with main.tsx click handlers.
let clickSuppressed = false;
export function suppressNextClick() {
  clickSuppressed = true;
}
export function consumeClickSuppression(): boolean {
  if (clickSuppressed) {
    clickSuppressed = false;
    return true;
  }
  return false;
}

/** DOM overlay drawing the selection rectangle while dragging. */
export const BoxSelectOverlay: React.FC = () => {
  const rect = useBoxSelectStore((s) => s.rect);
  if (!rect) return null;
  const left = Math.min(rect.x1, rect.x2);
  const top = Math.min(rect.y1, rect.y2);
  const width = Math.abs(rect.x2 - rect.x1);
  const height = Math.abs(rect.y2 - rect.y1);
  return (
    <div
      data-testid="box-select-overlay"
      style={{
        position: 'fixed',
        left,
        top,
        width,
        height,
        border: '1px solid rgba(120, 200, 255, 0.9)',
        background: 'rgba(120, 200, 255, 0.15)',
        pointerEvents: 'none',
        zIndex: 30,
      }}
    />
  );
};