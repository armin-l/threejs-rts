// ============================================================
// Resource node visuals (#25, refined for #104)
//
// Single source of truth for what a resource node looks like, so the
// renderer (ResourceNode.tsx), the part contract tests and the E2E
// pixel discriminator all agree on the same parts and colours.
//
//  wood → tree: trunk prism with a root foot, canopy built from
//         layered, slightly offset boxes (conifer tiers + broad lobes).
//         Canopy colours stay green-only.
//  gold → crystal cluster in a grey rock bed; crystals in three sizes,
//         legacy #FFA500 glow kept.
//
// The two kinds share NO colour — that is what makes the E2E pixel
// check unambiguous. Discriminator forms (tests/e2e/resource-visuals.spec):
//   green  = within 20 RGB units of the measured lit canopy green;
//   gold   = warm/saturated (r >= 40, r > g > b, (r-b)/r >= 0.7).
// Browns (#8B5A2B trunk, #6E4B32 root) and the grey rock bed stay out of
// the gold form, so wood pixels never read as gold; greens never read as gold.
//
// Per-instance variation (#104) is seeded and capped. Parts flagged
// `varies` take a deterministic yaw plus height/lateral jitter; the two
// E2E-critical parts (main canopy box, main crystal) never jitter, so the
// ±20 px sampling envelope around the projected node centre stays intact.
// ============================================================

import { mulberry32 } from './TerrainGenerator'

export type ResourceKind = 'gold' | 'wood'

export interface ResourcePart {
  geometry: 'box' | 'octahedron'
  /** Geometry constructor args (box: w/h/d, octahedron: radius). */
  args: number[]
  /** Position relative to the node's ground anchor. */
  position: [number, number, number]
  /** Yaw (radians) applied by the per-instance layout, never by the base recipe. */
  rotation?: [number, number, number]
  color: string
  emissive?: string
  emissiveIntensity?: number
  /** true = this part takes the deterministic per-instance jitter (#104). */
  varies?: boolean
}

export const TRUNK_COLOR = '#8B5A2B'
/** Root foot — deliberately desaturated brown (S ≈ 0.53) so it never reads as gold. */
export const ROOT_COLOR = '#6E4B32'
export const CANOPY_COLOR = '#2F9E44'
export const CANOPY_LIGHT = '#40C057'
/** Rock bed — neutral grey (S ≈ 0.15): neither green nor gold. */
export const ROCK_COLOR = '#7B7468'
export const CRYSTAL_COLOR = '#FFD700'
export const CRYSTAL_GLOW = '#FFA500'

/** Jitter caps — keep varied parts inside the E2E ±20 px sampling envelope. */
export const JITTER = { height: 0.12, lateral: 0.10 }

const WOOD_PARTS: ResourcePart[] = [
  // Trunk — chunky prism, base on the ground (E2E-critical, no jitter).
  { geometry: 'box', args: [0.45, 1.15, 0.45], position: [0, 0.575, 0], color: TRUNK_COLOR },
  // Canopy tier 1 — the broad, measured green layer the pixel test reads.
  { geometry: 'box', args: [1.4, 0.65, 1.4], position: [0, 1.45, 0], color: CANOPY_COLOR },
  // Canopy tier 2 — conifer hint, stacked and offset.
  { geometry: 'box', args: [1.05, 0.3, 1.05], position: [0.2, 1.78, -0.2], color: CANOPY_COLOR, varies: true },
  // Canopy tier 3 — narrow top, lighter tone.
  { geometry: 'box', args: [0.85, 0.5, 0.85], position: [0.08, 2.0, -0.06], color: CANOPY_LIGHT, varies: true },
  // Deciduous hint — a low broad lobe hanging off the trunk side.
  { geometry: 'box', args: [0.95, 0.4, 0.95], position: [-0.28, 1.16, 0.3], color: CANOPY_LIGHT, varies: true },
  // Root foot — three low pads giving the trunk a base.
  { geometry: 'box', args: [0.62, 0.16, 0.62], position: [0, 0.08, 0], color: ROOT_COLOR },
  { geometry: 'box', args: [0.24, 0.12, 0.32], position: [0.34, 0.06, 0.18], color: ROOT_COLOR, varies: true },
  { geometry: 'box', args: [0.22, 0.11, 0.3], position: [-0.3, 0.055, -0.24], color: ROOT_COLOR, varies: true },
]

const GOLD_PARTS: ResourcePart[] = [
  // Main crystal (E2E-critical, no jitter) + shards in three sizes.
  {
    geometry: 'octahedron',
    args: [0.55],
    position: [0, 0.6, 0],
    color: CRYSTAL_COLOR,
    emissive: CRYSTAL_GLOW,
    emissiveIntensity: 0.15,
  },
  {
    geometry: 'octahedron',
    args: [0.34],
    position: [0.5, 0.34, 0.3],
    color: CRYSTAL_COLOR,
    emissive: CRYSTAL_GLOW,
    emissiveIntensity: 0.15,
    varies: true,
  },
  {
    geometry: 'octahedron',
    args: [0.24],
    position: [-0.42, 0.26, -0.28],
    color: CRYSTAL_COLOR,
    emissive: CRYSTAL_GLOW,
    emissiveIntensity: 0.15,
    varies: true,
  },
  {
    geometry: 'octahedron',
    args: [0.24],
    position: [0.1, 0.2, 0.5],
    color: CRYSTAL_COLOR,
    emissive: CRYSTAL_GLOW,
    emissiveIntensity: 0.15,
    varies: true,
  },
  // Rock bed — grey prisms the crystals sit in.
  { geometry: 'box', args: [0.8, 0.22, 0.8], position: [0, 0.11, 0], color: ROCK_COLOR, varies: true },
  { geometry: 'box', args: [0.46, 0.18, 0.4], position: [0.44, 0.09, -0.34], color: ROCK_COLOR, varies: true },
  { geometry: 'box', args: [0.36, 0.15, 0.32], position: [-0.34, 0.075, 0.32], color: ROCK_COLOR, varies: true },
]

/** Stable per-instance seed from the ground anchor + kind. */
export function instanceSeed(x: number, z: number, kind: ResourceKind): number {
  return (
    (Math.round(x * 1000) * 73819 +
      Math.round(z * 1000) * 19349 +
      (kind === 'wood' ? 2654435761 : 2246822519)) >>>
    0
  )
}

/**
 * Parts for a resource node of the given kind. `seed = 0` returns the
 * canonical recipe; any other seed applies the deterministic jitter to the
 * parts flagged `varies` (same seed always yields the same layout).
 */
export function resourceParts(kind: ResourceKind, seed = 0): ResourcePart[] {
  const base = kind === 'wood' ? WOOD_PARTS : GOLD_PARTS
  const rng = mulberry32(seed >>> 0)
  if (seed === 0) {
    return base.map((p) => ({ ...p, position: [...p.position] as [number, number, number] }))
  }
  return base.map((p) => {
    const yaw = rng() * Math.PI * 2
    if (!p.varies) {
      return { ...p, position: [...p.position] as [number, number, number] }
    }
    const height = 1 + rng() * JITTER.height
    const jx = (rng() - 0.5) * 2 * JITTER.lateral
    const jz = (rng() - 0.5) * 2 * JITTER.lateral
    return {
      ...p,
      position: [p.position[0] + jx, p.position[1] * height, p.position[2] + jz],
      rotation: [0, yaw, 0],
    }
  })
}
