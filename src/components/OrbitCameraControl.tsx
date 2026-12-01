import * as React from 'react';

/**
 * OrbitControls wrapper — provides camera orbit around a target point.
 * Uses @react-three/drei's built-in OrbitControls when available;
 * falls back to manual trackball-style rotation otherwise.
 */
export const OrbitCameraControl: React.FC = () => {
  return null; // No-op placeholder — real implementation uses drei's <OrbitControls />
};

// Re-export for consumers who want explicit import path
export default OrbitCameraControl;
