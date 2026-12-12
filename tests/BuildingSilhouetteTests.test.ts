// ============================================================
// Three.js RTS Game — Building silhouette tests (#23)
// Pure-logic contract for the per-type silhouettes: 2–4
// primitives each, all 7 types structurally distinct, parts
// inside the gameplay footprint (1.5×1.5, overhang tolerance)
// and below the height cap. No DOM/three needed.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  buildingParts,
  type SilhouettePart,
} from '../src/systems/BuildingSilhouettes'
import type { BuildingTypeValue } from '../src/types'

const TYPES: BuildingTypeValue[] = [
  'towncenter',
  'barracks',
  'bow_caserne',
  'mine_fortress',
  'watchtower',
  'fortress',
  'mill',
  'house',
]

// Gameplay footprint stays 1.5×1.5 for all types (placement and
// pathfinding are untouched by #23) — silhouettes may overhang
// slightly, but stay within the tolerance below.
const FOOTPRINT_HALF = 0.75
const OVERHANG_TOL = 0.15
const TOP_CAP = 3.6

/** Leading dimension args only (segment counts/flags are not sizes). */
function dimsOf(p: SilhouettePart): number[] {
  const raw = p.geometry === 'cone' ? p.args.slice(0, 2) : p.args.slice(0, 3)
  return raw.filter((v): v is number => typeof v === 'number')
}

function isRotated(p: SilhouettePart): boolean {
  return Array.isArray(p.rotation) && p.rotation.some((v) => v !== 0)
}

/** Conservative half extent along Y for a part. */
function halfExtentY(p: SilhouettePart): number {
  const dims = dimsOf(p)
  if (isRotated(p)) return Math.max(...dims) / 2
  if (p.geometry === 'cylinder') return dims[2] / 2
  return dims[1] / 2 // box height / cone height
}

/** Half extent along X (unrotated parts are axis-exact). */
function halfExtentX(p: SilhouettePart): number {
  const dims = dimsOf(p)
  if (isRotated(p)) return Math.max(...dims) / 2
  if (p.geometry === 'cone') return dims[0] / 2
  if (p.geometry === 'cylinder') return Math.max(dims[0], dims[1]) / 2
  return dims[0] / 2 // box width
}

/** Half extent along Z (unrotated parts are axis-exact). */
function halfExtentZ(p: SilhouettePart): number {
  const dims = dimsOf(p)
  if (isRotated(p)) return Math.max(...dims) / 2
  if (p.geometry === 'cone') return dims[0] / 2
  if (p.geometry === 'cylinder') return Math.max(dims[0], dims[1]) / 2
  return dims[2] / 2 // box depth
}

function signature(p: SilhouettePart): string {
  return JSON.stringify([p.geometry, p.args, p.position, p.rotation ?? null, p.color])
}

describe('building silhouettes (#23)', () => {
  it('every building type gets 2–4 primitives (no mesh explosion)', () => {
    for (const t of TYPES) {
      const parts = buildingParts(t)
      expect(parts.length, t).toBeGreaterThanOrEqual(2)
      expect(parts.length, t).toBeLessThanOrEqual(4)
    }
  })

  it('all 7 silhouettes are structurally distinct', () => {
    const sigs = new Set<string>()
    for (const t of TYPES) {
      for (const p of buildingParts(t)) sigs.add(signature(p))
      // At least one part per type must be unique across all types.
      const own = buildingParts(t).map(signature)
      const others = TYPES.filter((o) => o !== t).flatMap((o) => buildingParts(o).map(signature))
      expect(own.some((s) => !others.includes(s)), t).toBe(true)
    }
    // Total: 7 types must not collapse into fewer distinct part mixes.
    const mixes = new Set(TYPES.map((t) => buildingParts(t).map(signature).join('|')))
    expect(mixes.size).toBe(TYPES.length)
  })

  it('parts stay within the footprint (+tolerance) and below the height cap', () => {
    for (const t of TYPES) {
      for (const p of buildingParts(t)) {
        const [x, y, z] = p.position
        expect(y, `${t} below ground`).toBeGreaterThanOrEqual(-0.01)
        expect(Math.abs(x) + halfExtentX(p), `${t} x overhang`).toBeLessThanOrEqual(FOOTPRINT_HALF + OVERHANG_TOL)
        expect(Math.abs(z) + halfExtentZ(p), `${t} z overhang`).toBeLessThanOrEqual(FOOTPRINT_HALF + OVERHANG_TOL)
        expect(y + halfExtentY(p), `${t} too tall`).toBeLessThanOrEqual(TOP_CAP)
      }
    }
  })

  it('every part carries a valid hex colour and geometry args', () => {
    for (const t of TYPES) {
      for (const p of buildingParts(t)) {
        expect(p.color, t).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(p.args.length, t).toBeGreaterThanOrEqual(3)
        expect(['box', 'cylinder', 'cone']).toContain(p.geometry)
        expect(p.position).toHaveLength(3)
      }
    }
  })

  it('silhouettes differ in overall height (tall vs. low readable at a glance)', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    const tops = TYPES.map(topOf)
    // There must be a clearly tall and a clearly low type (e2e pixel mask
    // relies on this spread); watchtower/TC tall, barracks/fortress low.
    expect(Math.max(...tops) / Math.min(...tops)).toBeGreaterThanOrEqual(2)
  })
})