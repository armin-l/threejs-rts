import { describe, it, expect } from 'vitest'
import { clampCameraDistance, MIN_CAMERA_DISTANCE, MAX_CAMERA_DISTANCE } from '../src/systems/CameraBounds'

describe('CameraBounds (zoom limits)', () => {
  it('clamps below min and above max', () => {
    expect(clampCameraDistance(1)).toBe(MIN_CAMERA_DISTANCE)
    expect(clampCameraDistance(500)).toBe(MAX_CAMERA_DISTANCE)
  })

  it('passes through values inside the range', () => {
    expect(clampCameraDistance(40)).toBe(40)
    expect(clampCameraDistance(MIN_CAMERA_DISTANCE)).toBe(MIN_CAMERA_DISTANCE)
    expect(clampCameraDistance(MAX_CAMERA_DISTANCE)).toBe(MAX_CAMERA_DISTANCE)
  })

  it('falls back to min distance for non-finite input', () => {
    expect(clampCameraDistance(Infinity)).toBe(MIN_CAMERA_DISTANCE)
    expect(clampCameraDistance(NaN)).toBe(MIN_CAMERA_DISTANCE)
  })

  it('range is sane for an RTS (min < max, min >= 5)', () => {
    expect(MIN_CAMERA_DISTANCE).toBeGreaterThanOrEqual(5)
    expect(MIN_CAMERA_DISTANCE).toBeLessThan(MAX_CAMERA_DISTANCE)
  })
})
