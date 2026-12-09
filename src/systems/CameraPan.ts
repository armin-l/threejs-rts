// ============================================================
// Three.js RTS Game — CameraPan
// Pure logic for #30 (keyboard panning): axis mapping, zoom-scaled
// speed and map-bounds clamping. The camera math itself lives in
// OrbitCameraControl; everything here is testable without three.
// ============================================================

/** World units per second per unit of camera distance — zoom-scaled panning. */
export const PAN_SPEED_FACTOR = 1.1;

/**
 * Pan speed in world units/s. Scales with the camera distance so a
 * zoomed-out camera covers ground faster (same feel as classic RTS).
 */
export function panSpeed(cameraDistance: number): number {
  if (!Number.isFinite(cameraDistance) || cameraDistance <= 0) return 0;
  return cameraDistance * PAN_SPEED_FACTOR;
}

/**
 * Map held arrow keys to pan axes:
 * `right` +1 = screen right, `forward` +1 = away from the camera
 * (screen up). Opposing keys cancel out.
 */
export function panAxes(keys: ReadonlySet<string>): { right: number; forward: number } {
  let right = 0;
  let forward = 0;
  if (keys.has('ArrowLeft')) right -= 1;
  if (keys.has('ArrowRight')) right += 1;
  if (keys.has('ArrowDown')) forward -= 1;
  if (keys.has('ArrowUp')) forward += 1;
  return { right, forward };
}

/** Clamp world x/z into the map span [0, span] so panning never leaves the terrain. */
export function clampToMap(x: number, z: number, span: number): { x: number; z: number } {
  return {
    x: Math.min(span, Math.max(0, x)),
    z: Math.min(span, Math.max(0, z)),
  };
}