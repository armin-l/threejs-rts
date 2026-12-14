// ============================================================
// Three.js RTS Game — Resource node visuals (#25, refined by #104)
//
// Contract: wood nodes render as a layered tree (brown trunk + root foot,
// green canopy tiers), gold nodes as crystal prisms in a grey rock bed
// keeping the legacy #FFA500 glow. The two kinds share no colour, so the
// E2E pixel discriminator stays unambiguous:
//   - green side: canopy colours within 20 RGB units of the measured lit
//     canopy green (59,168,69) — see tests/e2e/resource-visuals.spec.ts;
//   - gold side: warm saturated form r>=40, r>g>b, (r-b)/r >= 0.7.
// Trunk/root brown and rock grey must never satisfy the gold form; canopy
// greens must never satisfy it either. Layouts are deterministic per seed.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  resourceParts,
  instanceSeed,
  JITTER,
  TRUNK_COLOR,
  ROOT_COLOR,
  CANOPY_COLOR,
  CANOPY_LIGHT,
  ROCK_COLOR,
  CRYSTAL_COLOR,
} from '../src/systems/ResourceVisuals'

/** E2E discriminator forms, mirrored from tests/e2e/resource-visuals.spec.ts. */
const RGB = (hex: string) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]
/** Measured lit canopy green, tolerance 20 (see the spec header). Albedo
 * greens read darker under the scene lights, so the albedo guard uses 40. */
const GREEN_REF = [59, 168, 69]
const GREEN_TOL = 40
const isGoldForm = (hex: string) => {
  const [r, g, b] = RGB(hex)
  return r >= 40 && r > g && g > b && (r - b) / r >= 0.7
}
const isGreenForm = (hex: string) => {
  const [r, g, b] = RGB(hex)
  return Math.hypot(r - GREEN_REF[0], g - GREEN_REF[1], b - GREEN_REF[2]) <= GREEN_TOL
}

describe('ResourceVisuals (#25, #104)', () => {
  it('wood is a layered tree: brown trunk/root boxes + green canopy tiers', () => {
    const parts = resourceParts('wood')
    expect(parts.length).toBeGreaterThanOrEqual(5)
    const trunk = parts.find((p) => p.color === TRUNK_COLOR)
    expect(trunk?.geometry, 'trunk must be a box').toBe('box')
    expect(parts.some((p) => p.color === ROOT_COLOR)).toBe(true)
    const canopy = parts.filter((p) => p !== trunk && p.color !== ROOT_COLOR)
    expect(canopy.length).toBeGreaterThanOrEqual(3)
    const canopyColors = new Set(canopy.map((p) => p.color))
    expect(canopyColors.has(CANOPY_COLOR), 'broad canopy tone must be used').toBe(true)
    expect(canopyColors.has(CANOPY_LIGHT), 'lit canopy tier tone must be used').toBe(true)
    for (const p of canopy) {
      expect(p.geometry, `canopy tier must be a box`).toBe('box')
      expect(isGreenForm(p.color), `canopy ${p.color} must read as green`).toBe(true)
    }
  })

  it('gold is a crystal cluster in a rock bed: crystals in 2–3 sizes, legacy glow', () => {
    const gold = resourceParts('gold')
    const crystals = gold.filter((p) => p.geometry === 'octahedron')
    expect(crystals.length).toBeGreaterThanOrEqual(2)
    const sizes = new Set(crystals.map((p) => p.args[0]))
    expect(sizes.size, 'crystals must span 2–3 sizes').toBeGreaterThanOrEqual(2)
    expect(sizes.size).toBeLessThanOrEqual(3)
    for (const c of crystals) {
      expect(c.color).toBe(CRYSTAL_COLOR)
      expect(c.emissive, `crystal ${c.args[0]} must keep the legacy glow`).toBeTruthy()
      expect(c.emissiveIntensity).toBeGreaterThan(0)
    }
    expect(gold.some((p) => p.geometry === 'box' && p.color === ROCK_COLOR)).toBe(true)
  })

  it('the two kinds share no colour — the pixel discriminator is unambiguous', () => {
    const woodColors = new Set(resourceParts('wood').map((p) => p.color))
    const goldColors = new Set(resourceParts('gold').map((p) => p.color))
    for (const c of woodColors) {
      expect(goldColors.has(c), `wood colour ${c} must not appear on gold`).toBe(false)
    }
    // Wood must never read as gold, gold must never read as green.
    for (const c of woodColors) {
      expect(isGoldForm(c), `wood colour ${c} would read as gold`).toBe(false)
    }
    for (const c of goldColors) {
      expect(isGreenForm(c), `gold colour ${c} would read as green`).toBe(false)
    }
    // At least one wood colour must still hit the green discriminator.
    expect([...woodColors].some(isGreenForm), 'wood needs a green discriminator colour').toBe(true)
    expect([...goldColors].some(isGoldForm), 'gold needs a gold discriminator colour').toBe(true)
  })

  it('instance layouts are deterministic: the same seed always yields the same layout', () => {
    for (const kind of ['wood', 'gold'] as const) {
      const a = resourceParts(kind, 1234)
      const b = resourceParts(kind, 1234)
      expect(a).toEqual(b)
      expect(a).not.toEqual(resourceParts(kind, 5678))
    }
    // Seed 0 is the canonical recipe (renderer tests + E2E measure it).
    expect(resourceParts('wood', 0)).toEqual(resourceParts('wood'))
    expect(resourceParts('wood', 0).every((p) => p.rotation === undefined)).toBe(true)
    // Anchor-derived seeds are stable per node.
    expect(instanceSeed(28, 12, 'wood')).toBe(instanceSeed(28, 12, 'wood'))
    expect(instanceSeed(28, 12, 'wood')).not.toBe(instanceSeed(12, 28, 'gold'))
  })

  it('variation is bounded so the E2E sampling envelope survives', () => {
    for (const kind of ['wood', 'gold'] as const) {
      const base = resourceParts(kind, 0)
      for (let seed = 1; seed <= 40; seed++) {
        const parts = resourceParts(kind, seed)
        expect(parts.length).toBe(base.length)
        for (const [i, p] of parts.entries()) {
          expect(p.color, 'colours never vary per instance').toBe(base[i].color)
          if (!base[i].varies) {
            expect(p.position, `E2E-critical part ${i} must not jitter`).toEqual(base[i].position)
            continue
          }
          const dy = p.position[1] - base[i].position[1]
          expect(dy, `height jitter out of range on part ${i}`).toBeGreaterThanOrEqual(0)
          expect(dy, `height jitter out of range on part ${i}`).toBeLessThanOrEqual(base[i].position[1] * JITTER.height + 1e-9)
          expect(Math.abs(p.position[0] - base[i].position[0])).toBeLessThanOrEqual(JITTER.lateral + 1e-9)
          expect(Math.abs(p.position[2] - base[i].position[2])).toBeLessThanOrEqual(JITTER.lateral + 1e-9)
          // The varied parts must stay inside the ±20 px / ±0.8 unit envelope.
          expect(Math.hypot(p.position[0] - base[i].position[0], dy, p.position[2] - base[i].position[2]))
            .toBeLessThanOrEqual(0.8)
        }
      }
    }
  })
})
