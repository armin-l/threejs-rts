import { describe, it, expect } from 'vitest'
import { MIN_CAMERA_DISTANCE, MAX_CAMERA_DISTANCE } from '../src/systems/CameraBounds'

describe('CameraBounds (zoom limits)', () => {
  it('range is sane for an RTS (min < max, min >= 5)', () => {
    expect(MIN_CAMERA_DISTANCE).toBeGreaterThanOrEqual(5)
    expect(MIN_CAMERA_DISTANCE).toBeLessThan(MAX_CAMERA_DISTANCE)
  })
})
