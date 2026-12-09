// ============================================================
// Three.js RTS — Unit silhouette recipes (#26, Epic 5)
//
// Prism silhouettes per store unit type: one body part (tinted
// with the faction colour) + one accent tool part. The accent
// colours double as the E2E pixel discriminators and are kept
// pairwise far apart (>= 70 RGB distance; see UnitVisualsTests).
// Body sizes encode the role: worker small, sapper low+wide,
// archer slim+tall, warrior the biggest body.
// ============================================================

export type UnitKind = 'worker' | 'lumberjack' | 'warrior' | 'archer' | 'sapper'

export const UNIT_KINDS: readonly UnitKind[] = [
  'worker',
  'lumberjack',
  'warrior',
  'archer',
  'sapper',
] as const

export interface UnitPart {
  geometry: 'box' | 'cylinder'
  args: number[]
  position: [number, number, number]
  rotation?: [number, number, number]
  /** 'body' → faction tint (renderer colour prop); 'accent' → fixed tool colour */
  tint: 'body' | 'accent'
  color?: string
}

/** Accent tool colours — pairwise >= 70 apart (E2E discriminators). */
export const UNIT_ACCENTS: Record<UnitKind, string> = {
  worker: '#E8C170', // sandy tool wedge
  lumberjack: '#E67E22', // orange axe
  warrior: '#D5D8DC', // steel sword
  archer: '#FF2D95', // hot pink bow — teal collided with lit blue body faces
  sapper: '#8E44AD', // violet powder barrel — far from every accent
  // and every natural scene colour (grass/water/trunks), so the
  // E2E discriminator stays clean even on shadowed faces
}

/** Body dimensions [w, h, d] per type — size encodes the role. */
const BODY_DIMS: Record<UnitKind, [number, number, number]> = {
  worker: [0.45, 0.6, 0.45],
  lumberjack: [0.55, 0.75, 0.55],
  warrior: [0.6, 0.85, 0.6],
  archer: [0.35, 0.9, 0.35],
  sapper: [0.65, 0.5, 0.65],
}

const TOOLS: Record<UnitKind, UnitPart> = {
  worker: {
    geometry: 'box',
    args: [0.55, 0.18, 0.18],
    position: [0.36, 0.52, 0],
    rotation: [0, 0, -0.5],
    tint: 'accent',
    color: UNIT_ACCENTS.worker,
  },
  lumberjack: {
    geometry: 'box',
    args: [0.6, 0.34, 0.34],
    position: [-0.42, 0.62, 0],
    rotation: [0, 0, 0.6],
    tint: 'accent',
    color: UNIT_ACCENTS.lumberjack,
  },
  warrior: {
    geometry: 'box',
    args: [0.28, 0.85, 0.28],
    position: [0.42, 0.62, 0],
    tint: 'accent',
    color: UNIT_ACCENTS.warrior,
  },
  archer: {
    // Box prism (not a thin cylinder): flat faces catch the light
    // uniformly, so the pink accent stays a solid pixel discriminator.
    geometry: 'box',
    args: [0.24, 0.95, 0.24],
    position: [-0.32, 0.52, 0.08],
    rotation: [0.12, 0, 0.18],
    tint: 'accent',
    color: UNIT_ACCENTS.archer,
  },
  sapper: {
    geometry: 'cylinder',
    args: [0.24, 0.24, 0.45, 8],
    position: [0, 0.26, 0.48],
    rotation: [0, 0, Math.PI / 2],
    tint: 'accent',
    color: UNIT_ACCENTS.sapper,
  },
}

/** Silhouette recipe for one unit kind: body box + accent tool. */
export function unitParts(kind: UnitKind): UnitPart[] {
  const [w, h, d] = BODY_DIMS[kind]
  return [
    { geometry: 'box', args: [w, h, d], position: [0, h / 2, 0], tint: 'body' },
    TOOLS[kind],
  ]
}