import * as React from 'react';
import * as THREE from 'three';
import { OrbitControls } from '@react-three/drei';
import { MIN_CAMERA_DISTANCE, MAX_CAMERA_DISTANCE } from '../systems/CameraBounds';

// Left-drag is box selection (#9), so the left button must not rotate the
// camera anymore. Panning stays on right-drag, zoom on wheel/middle button.
const MOUSE_BUTTONS = {
  LEFT: undefined as unknown as THREE.MOUSE,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.PAN,
};

/**
 * OrbitControls wrapper — provides camera pan/zoom around a target point
 * with RTS zoom bounds (min/max camera distance enforced by drei).
 */
export const OrbitCameraControl: React.FC = () => {
  return (
    <OrbitControls
      mouseButtons={MOUSE_BUTTONS}
      minDistance={MIN_CAMERA_DISTANCE}
      maxDistance={MAX_CAMERA_DISTANCE}
      maxPolarAngle={Math.PI / 2.1}
    />
  );
};

// Re-export for consumers who want explicit import path
export default OrbitCameraControl;
