import * as React from 'react';
import { OrbitControls } from '@react-three/drei';
import { MIN_CAMERA_DISTANCE, MAX_CAMERA_DISTANCE } from '../systems/CameraBounds';

/**
 * OrbitControls wrapper — provides camera orbit around a target point
 * with RTS zoom bounds (min/max camera distance enforced by drei).
 */
export const OrbitCameraControl: React.FC = () => {
  return (
    <OrbitControls
      minDistance={MIN_CAMERA_DISTANCE}
      maxDistance={MAX_CAMERA_DISTANCE}
      maxPolarAngle={Math.PI / 2.1}
    />
  );
};

// Re-export for consumers who want explicit import path
export default OrbitCameraControl;
