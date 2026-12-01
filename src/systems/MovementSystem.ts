// ============================================================
// Three.js RTS Game — Movement System
// Advances a unit along its A* path, consuming waypoints.
// ============================================================

import type { Unit } from '../types'

/** Arrival threshold in world units */
const ARRIVAL_EPSILON = 0.05

/**
 * Advance one unit one tick along its path.
 * Mutates the unit in place (store owns the entity objects).
 */
export function advanceUnit(unit: Unit, dtSeconds: number): void {
  if (unit.action !== 'moving' && unit.action !== 'returning') return
  if (unit.path.length === 0) return

  const next = unit.path[0]
  const dx = next.x - unit.position.x
  const dz = next.z - unit.position.z
  const dist = Math.hypot(dx, dz)
  const step = unit.moveSpeed * dtSeconds

  if (dist <= Math.max(step, ARRIVAL_EPSILON)) {
    // Reached waypoint — consume it
    unit.position = { ...next }
    unit.path.shift()
  } else {
    unit.position = {
      x: unit.position.x + (dx / dist) * step,
      y: unit.position.y,
      z: unit.position.z + (dz / dist) * step,
    }
  }
}
