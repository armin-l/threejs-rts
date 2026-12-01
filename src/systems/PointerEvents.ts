// ============================================================
// Three.js RTS Game — Movement System with Smooth Lerp Animation
// Handles unit selection and movement commands via mouse input
// ============================================================

import React from 'react';
import type { Vec2 } from '../types/entity';

export interface UnitState {
  id: string;
  position: Vec2;
  target?: Vec2 | null;
  selected: boolean;
  action: 'idle' | 'moving' | 'gathering' | 'returning';
}

/** Interpolation factor per frame (~60fps → dt ≈ 0.0167) */
const LERP_FACTOR = 0.08; // adjust for speed of arrival animation

/** Linear interpolation helper */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Move one unit toward its target using smooth lerp */
export function updateUnitPosition(
  unit: UnitState,
  dt: number = 0.0167 // ~60fps default timestep
): UnitState {
  if (!unit.target || unit.action !== 'moving') return unit;
  
  const dx = unit.target.x - unit.position.x;
  const dz = unit.target.z - unit.position.z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  
  if (dist < 0.15) {
    // Arrived at destination
    return { ...unit, position: { x: unit.target!.x, z: unit.target!.z }, target: null, action: 'idle' };
  }
  
  // Smooth approach
  const newX = lerp(unit.position.x, unit.target.x, LERP_FACTOR);
  const newZ = lerp(unit.position.z, unit.target.z, LERP_FACTOR);
  
  return { ...unit, position: { x: newX, z: newZ } };
}
