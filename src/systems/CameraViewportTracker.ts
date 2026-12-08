// ============================================================
// Three.js RTS Game — Camera viewport tracker (#22)
// Mutable singleton kept up to date by OrbitCameraControl on every
// controls 'change' event (pan, zoom, focus jump). The DOM minimap
// reads it from its own draw loop — no re-render coupling to the
// 3D scene, no per-frame React work.
// ============================================================

/** Minimal camera surface the tracker needs (PerspectiveCamera satisfies). */
export interface ViewportCamera {
  position: { x: number; y: number; z: number }
  fov: number
  aspect: number
}

export interface CameraViewportState {
  targetX: number
  targetZ: number
  /** Camera-to-target distance in world units. */
  distance: number
  fovDeg: number
  aspect: number
}

/**
 * Sensible defaults before the first controls sync: map centre of the
 * default 50×50 map, the initial camera offset |[40,50,40]| ≈ 75.5 and
 * the 1100×700 test viewport aspect.
 */
export const cameraViewport: CameraViewportState = {
  targetX: 25,
  targetZ: 25,
  distance: Math.sqrt(40 * 40 + 50 * 50 + 40 * 40),
  fovDeg: 60,
  aspect: 1100 / 700,
}

/** Refresh the tracked viewport from the live camera + orbit target. */
export function updateCameraViewport(
  camera: ViewportCamera,
  target: { x: number; y: number; z: number },
): void {
  const dx = camera.position.x - target.x
  const dy = camera.position.y - target.y
  const dz = camera.position.z - target.z
  cameraViewport.targetX = target.x
  cameraViewport.targetZ = target.z
  cameraViewport.distance = Math.sqrt(dx * dx + dy * dy + dz * dz)
  cameraViewport.fovDeg = camera.fov
  cameraViewport.aspect = camera.aspect
}