// ============================================================
// Three.js RTS — Unit silhouette recipes (#26, Epic 5)
//
// Prism silhouettes per store unit type: one body part (tinted
// with the faction colour) + one accent tool part. The accent
// colours double as the E2E pixel discriminators and are kept
// pairwise far apart (>= 70 RGB distance; see UnitVisualsTests).
// Body sizes encode the role: worker small, sapper low+wide,
// archer slim+tall, warrior the biggest body.
//
// #89 detail pass — WORKER: the most-produced unit was the most
// anonymous one (body prism + tool wedge). The worker recipe now
// composes head + straw hat, backpack, arms and a hoe (handle +
// blade) around the same body prism — still box/cylinder
// primitives only (no GLTF pipeline). The sandy accent colour is
// KEPT for every worker accent part (hat + hoe) so the E2E pixel
// discriminator stays calibrated. The other three kinds keep the
// minimal #26 recipe (one body + one accent) until their own
// detail pass.
//
// #89 pose variation: `unitVariant(id)` derives a small rotation +
// scale jitter from the entity id (FNV-1a hash) so rows of the
// same kind no longer look like identical clones. Applied to the
// worker on BOTH render paths (classic group transform + instanced
// writer matrix) — same seed, same pose, instanced and classic
// stay visually identical.
// ============================================================

export type UnitKind = 'worker' | 'warrior' | 'archer' | 'sapper'

export const UNIT_KINDS: readonly UnitKind[] = [
  'worker',
  'warrior',
  'archer',
  'sapper',
] as const

export interface UnitPart {
  geometry: 'box' | 'cylinder'
  args: number[]
  position: [number, number, number]
  rotation?: [number, number, number]
  /** 'body' → main body prism (faction tint, renderer colour prop);
   *  'detail' → secondary faction-tinted part (#89 worker head /
   *  limbs / backpack); 'accent' → fixed tool colour */
  tint: 'body' | 'detail' | 'accent'
  color?: string
}

/** Accent tool colours — pairwise >= 70 apart (E2E discriminators). */
export const UNIT_ACCENTS: Record<UnitKind, string> = {
  worker: '#E8C170', // sandy tool wedge
  warrior: '#D5D8DC', // steel sword
  archer: '#FF2D95', // hot pink bow — teal collided with lit blue body faces
  sapper: '#8E44AD', // violet powder barrel — far from every accent
  // and every natural scene colour (grass/water/trunks), so the
  // E2E discriminator stays clean even on shadowed faces
}

/** Body dimensions [w, h, d] per type — size encodes the role. */
const BODY_DIMS: Record<UnitKind, [number, number, number]> = {
  worker: [0.45, 0.6, 0.45],
  warrior: [0.6, 0.85, 0.6],
  archer: [0.35, 0.9, 0.35],
  sapper: [0.65, 0.5, 0.65],
}

const TOOLS: Record<Exclude<UnitKind, 'worker'>, UnitPart> = {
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

// ============================================================
// #89 — worker detail recipe
// ============================================================

/** Max yaw jitter (rad) for `unitVariant` — deliberately small so
 *  the accent tools stay inside the E2E pixel crop boxes. */
export const VARIANT_MAX_ROT_Y = 0.18
/** Relative scale jitter (±fraction) for `unitVariant`. */
export const VARIANT_SCALE_RANGE = 0.06

/** FNV-1a 32-bit — tiny, stable, no dependency. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** #89: deterministic per-unit visual variant seeded from the
 *  entity id — rows of the same kind stop looking like identical
 *  clones. Stable for the unit's lifetime (the id never changes),
 *  so both render paths can cache it and a unit keeps its pose
 *  across re-renders. Worker-only for now (#89 scope); the other
 *  kinds keep the exact #26 transform until their detail pass. */
export function unitVariant(id: string): { rotY: number; scale: number } {
  const r = fnv1a(id) / 0xffffffff
  const s = fnv1a(`${id}\u0001v`) / 0xffffffff
  return {
    rotY: (r * 2 - 1) * VARIANT_MAX_ROT_Y,
    scale: 1 + (s * 2 - 1) * VARIANT_SCALE_RANGE,
  }
}

/** #89: the worker recipe — body prism (part 0, unchanged #26
 *  dims so the size-encoding contract holds) plus head, straw hat
 *  (brim + crown), backpack, two arms (right one reaching toward
 *  the hoe — the gather pose) and the hoe itself (handle + blade,
 *  replacing the old wedge). Every accent part keeps the sandy
 *  UNIT_ACCENTS.worker colour (E2E discriminator). */
const WORKER_PARTS: UnitPart[] = [
  // 0 — body prism (#26 contract: one faction-tinted body part)
  { geometry: 'box', args: [0.45, 0.6, 0.45], position: [0, 0.3, 0], tint: 'body' },
  // 1 — head, slightly forward (+z) for the lean-into-work pose
  { geometry: 'box', args: [0.26, 0.2, 0.26], position: [0, 0.7, 0.03], tint: 'detail' },
  // 2/3 — straw hat: wide flat brim + small crown (sandy accent)
  { geometry: 'cylinder', args: [0.3, 0.3, 0.04, 10], position: [0, 0.81, 0.03], tint: 'accent', color: UNIT_ACCENTS.worker },
  { geometry: 'cylinder', args: [0.17, 0.17, 0.12, 8], position: [0, 0.88, 0.03], tint: 'accent', color: UNIT_ACCENTS.worker },
  // 4 — backpack on the back (-z)
  { geometry: 'box', args: [0.34, 0.4, 0.18], position: [0, 0.4, -0.3], tint: 'detail' },
  // 5/6 — arms; the right one angles forward/down to the hoe grip
  { geometry: 'box', args: [0.12, 0.4, 0.12], position: [-0.29, 0.42, 0.04], rotation: [0.25, 0, 0.1], tint: 'detail' },
  { geometry: 'box', args: [0.12, 0.4, 0.12], position: [0.29, 0.44, 0.1], rotation: [0.6, 0, -0.15], tint: 'detail' },
  // 7/8 — the hoe: diagonal handle (grip near the right hand,
  // blade end down-forward) + blade plate, both sandy accent
  { geometry: 'box', args: [0.07, 0.55, 0.07], position: [0.4, 0.48, 0.08], rotation: [0, 0, 0.7], tint: 'accent', color: UNIT_ACCENTS.worker },
  { geometry: 'box', args: [0.24, 0.16, 0.05], position: [0.57, 0.28, 0.08], rotation: [0, 0, 0.7], tint: 'accent', color: UNIT_ACCENTS.worker },
]

/** Silhouette recipe for one unit kind: body box + accent tool
 *  (#26); the worker carries the #89 multi-part detail recipe. */
export function unitParts(kind: UnitKind): UnitPart[] {
  if (kind === 'worker') return WORKER_PARTS
  const [w, h, d] = BODY_DIMS[kind]
  return [
    { geometry: 'box', args: [w, h, d], position: [0, h / 2, 0], tint: 'body' },
    TOOLS[kind],
  ]
}