// ============================================================
// Three.js RTS Game — CameraBounds
// Camera zoom distance bounds (MIN/MAX) consumed by OrbitControls.
// ============================================================

export const MIN_CAMERA_DISTANCE = 8
export const MAX_CAMERA_DISTANCE = 120

/** #79: The zoom-out bound follows the map extent (span = gridSize ×
 *  cellSize) so the big presets (96/128) can still be viewed whole —
 *  the historical 120 cap framed the full 50×50 map with headroom but
 *  left 128×128 maps unreachable at max zoom. */
export const maxCameraDistanceFor = (span: number): number =>
  Math.max(MAX_CAMERA_DISTANCE, span * 1.6);
