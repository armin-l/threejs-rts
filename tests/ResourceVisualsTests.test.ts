// ============================================================
// Three.js RTS Game — Resource node visuals (#25, Epic 5)
//
// Contract: wood nodes render as a tree cluster (brown trunk box +
// green canopy boxes, 2–3 primitives), gold nodes as golden crystal
// prisms (octahedra) keeping the legacy glow. The two kinds must
// share no colour so the E2E pixel discriminator is unambiguous.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  resourceParts,
  TRUNK_COLOR,
  CRYSTAL_COLOR,
} from '../src/systems/ResourceVisuals'

const isGreen = (hex: string) => {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return g > r && g > b
}

describe('ResourceVisuals (#25)', () => {
  it('wood is a tree cluster: brown trunk box + green canopy boxes', () => {
    const parts = resourceParts('wood')
    expect(parts.length).toBeGreaterThanOrEqual(2)
    expect(parts.length).toBeLessThanOrEqual(3)
    expect(parts[0].geometry).toBe('box')
    expect(parts[0].color).toBe(TRUNK_COLOR)
    for (const p of parts.slice(1)) {
      expect(p.geometry).toBe('box')
      expect(isGreen(p.color), `canopy ${p.color} must read as green`).toBe(true)
    }
  })

  it('gold is a crystal cluster: octahedra in gold with the legacy glow', () => {
    const parts = resourceParts('gold')
    expect(parts.length).toBeGreaterThanOrEqual(2)
    expect(parts.every((p) => p.geometry === 'octahedron')).toBe(true)
    expect(parts[0].color).toBe(CRYSTAL_COLOR)
    expect(parts[0].emissive).toBeTruthy()
    expect(parts[0].emissiveIntensity).toBeGreaterThan(0)
  })

  it('the two kinds share no colour — the pixel discriminator is unambiguous', () => {
    const woodColors = new Set(resourceParts('wood').map((p) => p.color))
    const goldColors = new Set(resourceParts('gold').map((p) => p.color))
    for (const c of woodColors) {
      expect(goldColors.has(c), `wood colour ${c} must not appear on gold`).toBe(false)
    }
  })
})