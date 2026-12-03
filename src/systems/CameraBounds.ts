// ============================================================
// Three.js RTS Game — CameraBounds
// Pure logic: clamp OrbitControls distance to a sane RTS range.
// ============================================================

export const MIN_CAMERA_DISTANCE = 8
export const MAX_CAMERA_DISTANCE = 120

/** Clamp a desired camera distance into [MIN, MAX]. */
export function clampCameraDistance(distance: number): number {
  if (!Number.isFinite(distance)) return MIN_CAMERA_DISTANCE
  return Math.min(MAX_CAMERA_DISTANCE, Math.max(MIN_CAMERA_DISTANCE, distance))
}
