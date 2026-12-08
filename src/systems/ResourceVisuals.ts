// ============================================================
// Resource node visuals (#25, Epic 5)
//
// Single source of truth for what a resource node looks like, so
// the renderer (ResourceNode.tsx), the unit contract tests and the
// E2E pixel discriminator all agree on the same parts and colours.
//
//  wood → tree cluster: brown trunk box + green canopy boxes
//         (2–3 chunky primitives, AoE-style)
//  gold → crystal cluster: golden octahedra keeping the legacy
//         #FFA500 glow from the old gold-sphere look
//
// The two kinds share NO colour — that is what makes the E2E
// pixel check unambiguous (brown trunk vs gold crystal).
// ============================================================

export type ResourceKind = 'gold' | 'wood'

export interface ResourcePart {
  geometry: 'box' | 'octahedron'
  /** Geometry constructor args (box: w/h/d, octahedron: radius). */
  args: number[]
  /** Position relative to the node's ground anchor. */
  position: [number, number, number]
  color: string
  emissive?: string
  emissiveIntensity?: number
}

export const TRUNK_COLOR = '#8B5A2B'
export const CANOPY_COLOR = '#2F9E44'
export const CANOPY_LIGHT = '#40C057'
export const CRYSTAL_COLOR = '#FFD700'
export const CRYSTAL_GLOW = '#FFA500'

const WOOD_PARTS: ResourcePart[] = [
  // Trunk — chunky prism, base on the ground.
  { geometry: 'box', args: [0.45, 1.15, 0.45], position: [0, 0.575, 0], color: TRUNK_COLOR },
  // Canopy — two stacked boxes, slightly offset for a hand-placed look.
  { geometry: 'box', args: [1.4, 0.65, 1.4], position: [0, 1.45, 0], color: CANOPY_COLOR },
  { geometry: 'box', args: [0.85, 0.5, 0.85], position: [0.08, 2.0, -0.06], color: CANOPY_LIGHT },
]

const GOLD_PARTS: ResourcePart[] = [
  // Main crystal + two smaller shards.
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
    args: [0.3],
    position: [0.5, 0.32, 0.32],
    color: CRYSTAL_COLOR,
    emissive: CRYSTAL_GLOW,
    emissiveIntensity: 0.15,
  },
  {
    geometry: 'octahedron',
    args: [0.22],
    position: [-0.42, 0.24, -0.28],
    color: CRYSTAL_COLOR,
    emissive: CRYSTAL_GLOW,
    emissiveIntensity: 0.15,
  },
]

/** Parts for a resource node of the given kind. */
export function resourceParts(kind: ResourceKind): ResourcePart[] {
  return kind === 'wood' ? WOOD_PARTS : GOLD_PARTS
}