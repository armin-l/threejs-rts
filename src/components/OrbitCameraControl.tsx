import * as React from 'react';
import * as THREE from 'three';
import { OrbitControls } from '@react-three/drei';
import { MIN_CAMERA_DISTANCE, MAX_CAMERA_DISTANCE } from '../systems/CameraBounds';
import { gameStore } from '../store/gameStore';
import { updateCameraViewport } from '../systems/CameraViewportTracker';

// Left-drag is box selection (#9), so the left button must not rotate the
// camera anymore. Panning stays on right-drag, zoom on wheel/middle button.
const MOUSE_BUTTONS = {
  LEFT: undefined as unknown as THREE.MOUSE,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.PAN,
};

type OrbitControlsImpl = React.ComponentRef<typeof OrbitControls>;

/**
 * OrbitControls wrapper — provides camera pan/zoom around a target point
 * with RTS zoom bounds (min/max camera distance enforced by drei).
 *
 * #11: consumes one-shot `cameraFocus` targets (control-group recall,
 * goto-base) — recentres the orbit target, keeps the current camera
 * offset, then clears the flag.
 */
export const OrbitCameraControl: React.FC = () => {
  const controlsRef = React.useRef<OrbitControlsImpl>(null);
  const cameraFocus = gameStore((s) => s.cameraFocus);
  const clearCameraFocus = gameStore((s) => s.clearCameraFocus);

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
      maxDistance={MAX_CAMERA_DISTANCE}
      maxPolarAngle={Math.PI / 2.1}
    />
  );
};

// Re-export for consumers who want explicit import path
export default OrbitCameraControl;