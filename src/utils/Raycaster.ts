// ============================================================
// Three.js RTS Game — Raycasting Utilities
// Converts screen coordinates to 3D world space positions on the ground plane
// ============================================================

import * as THREE from 'three';

export interface ScreenPosition { x: number; y: number }
export interface WorldPoint extends THREE.Vector3 {}

/** Convert pixel coords to normalized device coordinates (-1 to +1) */
export function pixelsToNDC(
  pixelX: number,
  pixelY: number,
  width: number,
  height: number
): [number, number] {
  const ndcX = (pixelX / width) * 2 - 1;
  const ndcY = -(pixelY / height) * 2 + 1; // flip Y for WebGL
  return [ndcX, ndcY];
}

/** Create a ray from NDC coordinates through the camera into world space */
export function createWorldRay(
  ndcCoords: [number, number],
  camera: THREE.Camera
): { origin: THREE.Vector3; direction: THREE.Vector3 } {
  const vec = new THREE.Vector3(ndcCoords[0], ndcCoords[1], 0.5);
  vec.unproject(camera);
  const dir = vec.sub(camera.position).normalize();
  return { origin: camera.position.clone(), direction: dir };
}

/** Intersect a ray with the XZ ground plane at y = 0 */
export function intersectGroundPlane(
  origin: THREE.Vector3,
  direction: THREE.Vector3
): WorldPoint | null {
  if (Math.abs(direction.y) < 0.0001) return null; // parallel
  
  const t = -origin.y / direction.y;
  if (t <= 0) return null;
  
  return new THREE.Vector3(
    origin.x + direction.x * t,
    0,
    origin.z + direction.z * t
  );
}
