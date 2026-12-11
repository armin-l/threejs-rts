import * as React from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { MIN_CAMERA_DISTANCE, maxCameraDistanceFor } from '../systems/CameraBounds';
import { panAxes, panSpeed, clampToMap } from '../systems/CameraPan';
import { gameStore } from '../store/gameStore';
import { updateCameraViewport } from '../systems/CameraViewportTracker';

// Left-drag is box selection (#9), so the left button must not rotate the
// camera anymore. Panning stays on right-drag, zoom on wheel/middle button.
// drei's mouseButtons prop is Partial<{LEFT,MIDDLE,RIGHT}> (three-stdlib),
// so LEFT: undefined disables it without any cast (#34).
const MOUSE_BUTTONS: Partial<Record<'LEFT' | 'MIDDLE' | 'RIGHT', THREE.MOUSE>> = {
  LEFT: undefined,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.PAN,
};

const UP = new THREE.Vector3(0, 1, 0);

type OrbitControlsImpl = React.ComponentRef<typeof OrbitControls>;

/**
 * OrbitControls wrapper — provides camera pan/zoom around a target point
 * with RTS zoom bounds (min/max camera distance enforced by drei).
 *
 * #11: consumes one-shot `cameraFocus` targets (control-group recall,
 * goto-base) — recentres the orbit target, keeps the current camera
 * offset, then clears the flag.
 *
 * #30: opens centred on the map (the terrain spans 0..gridSize*cellSize,
 * the old (0,0,0) target pointed the start view at the map corner) and
 * adds arrow-key panning in the camera plane, speed scaled with zoom.
 * WASD is deliberately NOT used — 'w'/'a'/'s' are gameplay hotkeys.
 */
export const OrbitCameraControl: React.FC = () => {
  const controlsRef = React.useRef<OrbitControlsImpl>(null);
  const cameraFocus = gameStore((s) => s.cameraFocus);
  const clearCameraFocus = gameStore((s) => s.clearCameraFocus);
  // #79: zoom-out bound follows the map size (startMatch swaps the terrain
  // handle, so this re-renders with the new extent).
  const terrain = gameStore((s) => s.terrain);
  // #30: held arrow keys drive keyboard panning (window-level so the
  // canvas never needs focus; cleared on blur so keys can't stick).
  const pressedKeys = React.useRef<Set<string>>(new Set());
  // Scratch vectors — the pan loop runs every frame, so no allocations.
  const fwd = React.useRef(new THREE.Vector3());
  const rgt = React.useRef(new THREE.Vector3());

  // #30/#79: centre the orbit target on the map. Re-runs whenever the terrain
  // handle changes (startMatch swaps it on a map-size/seed change) so the
  // start view always centres on the CURRENT map — with `[]` deps the camera
  // stayed on the initial 50×50 centre after a 96×96 match began. On a map
  // swap the camera translates with the target (same delta as a keyboard
  // pan) so the isometric start offset — and thus the screen-relative pan
  // directions — are preserved; the first run only sets the target because
  // the JSX camera position is already calibrated for the initial map.
  const centredOnce = React.useRef(false);
  React.useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const span = terrain.gridSize * terrain.cellSize;
    const tx = span / 2;
    const tz = span / 2;
    if (centredOnce.current) {
      const cam = controls.object as THREE.PerspectiveCamera;
      cam.position.x += tx - controls.target.x;
      cam.position.z += tz - controls.target.z;
    }
    controls.target.set(tx, 0, tz);
    controls.update();
    centredOnce.current = true;
  }, [terrain]);

  // #30: track arrow keys (preventDefault stops page scrolling).
  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!e.key.startsWith('Arrow')) return;
      e.preventDefault();
      pressedKeys.current.add(e.key);
    };
    const up = (e: KeyboardEvent) => {
      pressedKeys.current.delete(e.key);
    };
    const blur = () => pressedKeys.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  // #30: apply held-key panning per frame. Camera AND target move by the
  // same clamped delta, so the view direction is preserved (a pure pan).
  useFrame((_, dt) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const { right, forward } = panAxes(pressedKeys.current);
    if (right === 0 && forward === 0) return;
    const cam = controls.object as THREE.PerspectiveCamera;
    // Horizontal basis: view direction projected onto XZ + its right vector.
    cam.getWorldDirection(fwd.current);
    fwd.current.y = 0;
    if (fwd.current.lengthSq() < 1e-6) return; // looking straight down: no basis
    fwd.current.normalize();
    rgt.current.crossVectors(fwd.current, UP).normalize();
    const speed = panSpeed(cam.position.distanceTo(controls.target));
    const step = Math.min(dt, 0.1) * speed; // cap dt spikes (tab switch)
    const { gridSize, cellSize } = gameStore.getState().terrain;
    const span = gridSize * cellSize;
    const next = clampToMap(
      controls.target.x + (rgt.current.x * right + fwd.current.x * forward) * step,
      controls.target.z + (rgt.current.z * right + fwd.current.z * forward) * step,
      span,
    );
    cam.position.x += next.x - controls.target.x;
    cam.position.z += next.z - controls.target.z;
    controls.target.set(next.x, controls.target.y, next.z);
    controls.update();
  });

  React.useEffect(() => {
    const controls = controlsRef.current;
    if (!cameraFocus || !controls) return;
    controls.target.set(cameraFocus.x, 0, cameraFocus.z);
    controls.update();
    clearCameraFocus();
  }, [cameraFocus, clearCameraFocus]);

  // #22: keep the camera viewport tracker in sync on every controls
  // change (pan, zoom, focus jump) so the DOM minimap can draw the
  // viewport rectangle without per-frame React work.
  React.useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const sync = () =>
      updateCameraViewport(controls.object as THREE.PerspectiveCamera, controls.target);
    sync();
    controls.addEventListener('change', sync);
    return () => {
      controls.removeEventListener('change', sync);
    };
  }, []);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      mouseButtons={MOUSE_BUTTONS}
      minDistance={MIN_CAMERA_DISTANCE}
      maxDistance={maxCameraDistanceFor(terrain.gridSize * terrain.cellSize)}
      maxPolarAngle={Math.PI / 2.1}
    />
  );
};

// Re-export for consumers who want explicit import path
export default OrbitCameraControl;