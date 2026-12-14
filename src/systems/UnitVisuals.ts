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
// discriminator stays calibrated. Secondary parts use the 'detail'
// tint (faction-coloured); only 'accent' parts keep their fixed
// recipe colour.
//
// #91 detail pass — ARCHER: the slim prism + a plain box "bow"
// was the thinnest read of all. The archer recipe now composes
// head + leather hood, legs, a bow arm reaching forward, a draw
// arm, a curved bow (five box segments forming an arc), a back
// quiver and two arrows — still box/cylinder primitives only
// (no GLTF pipeline). The hot-pink accent (#FF2D95) stays the
// E2E discriminator: bow segments + arrow fletchings carry it;
// the leather detail colour (hood/quiver/shafts) is checked
// against every accent ref in UnitVisualsTests so it can never
// read as another kind's tool. Part 0 stays the faction-tinted
// body prism (0.35×0.9×0.35) — body-size contract + E2E
// projection anchor unchanged.
//
// #92 detail pass — SAPPER: the low+wide prism + a plain violet
// cylinder was the least readable carry pose of all. The sapper
// recipe now composes a crouched figure — head + iron helmet,
// hunched back, two arms reaching down to the barrel, two feet
// planted forward — around the SAME faction-tinted body prism
// (0.65×0.5×0.65, part 0 unchanged). The powder barrel keeps its
// #26 position/size envelope ([0, 0.26, 0.48], r 0.24 × 0.45) so
// the E2E pixel crop stays calibrated, and gains an iron plug
// (Daumen) + fuse (Docht) on top plus two iron hoops. The violet
// accent (#8E44AD) stays the E2E discriminator on the barrel; the
// iron detail colour (helmet, hoops, plug, fuse) is checked
// against every accent ref in UnitVisualsTests so it can never
// read as another kind's tool. Still box/cylinder primitives only
// (no GLTF pipeline).
//
// #90 detail pass — WARRIOR: the warrior recipe is a detailed
// multi-part model — torso, head, steel helmet with a red crest,
// shoulder plates, legs and boots, a shield on the left arm and the
// steel sword held in an angled attack stance — around the SAME
// faction-tinted body prism (0.6×0.85×0.6, part 0 unchanged, #26
// size contract). Still box/cylinder primitives only (no GLTF
// pipeline), and the steel accent (#D5D8DC) stays the E2E
// discriminator: sword + helmet carry it, nothing else, and the
// sword keeps roughly its old screen envelope around the projected
// unit centre. The extra warrior colours (crest red, shield brown)
// are checked against every accent ref in UnitVisualsTests so they
// can never read as another kind's tool.
//
// #91: per-instance variation — `unitVariantSeed(id)` hashes the
// entity id, `unitVariant(seed)` yields a small deterministic yaw
// + scale so rows of units never look cloned. Both render paths
// apply the SAME variant: the classic path via the UnitEntity
// group transform, the instanced path in writeInstancedBatch
// (T · R(yaw) · S(fade · scale) · partMatrix — uniform scale
// commutes with the yaw, so both paths stay pixel-identical).
// ============================================================

import { mulberry32 } from './TerrainGenerator'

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
  warrior: '#D5D8DC', // steel sword (+ helmet, #90)
  archer: '#FF2D95', // hot pink bow — teal collided with lit blue body faces
  sapper: '#8E44AD', // violet powder barrel — far from every accent
  // and every natural scene colour (grass/water/trunks), so the
  // E2E discriminator stays clean even on shadowed faces
}

/** #91 archer detail colour — leather (hood, quiver, arrow shafts).
 *  Deliberately NOT pink and far from every accent ref (vs worker
 *  ≈ 152, vs warrior ≈ 224, vs archer ≈ 159, vs sapper ≈ 124 — all
 *  well over the E2E TOL of 40), so it never reads as another kind's
 *  discriminator tool inside the sampling box. */
export const ARCHER_LEATHER = '#8A5A33'

/** #92 sapper detail colour — iron (helmet, barrel hoops, plug,
 *  fuse). Deliberately NOT violet and far from every accent ref
 *  (vs worker ≈ 198, vs warrior ≈ 239, vs archer ≈ 193, vs sapper
 *  ≈ 111 — all well over the E2E TOL of 40), so it never reads as
 *  another kind's discriminator tool inside the sampling box. */
export const SAPPER_IRON = '#4B4B55'

/** #90 warrior detail colours — deliberately NOT steel and far from
 *  every accent ref (crest vs archer ≈ 124, vs sapper ≈ 139, vs worker
 *  ≈ 158; shield vs sapper ≈ 127, vs archer ≈ 177, vs worker ≈ 181 —
 *  all well over the E2E TOL of 40), so they never read as another
 *  kind's discriminator tool. */
export const WARRIOR_CREST = '#C0392B'
export const WARRIOR_SHIELD = '#6E4B32'

/** Body dimensions [w, h, d] per type — size encodes the role. */
const BODY_DIMS: Record<UnitKind, [number, number, number]> = {
  worker: [0.45, 0.6, 0.45],
  warrior: [0.6, 0.85, 0.6],
  archer: [0.35, 0.9, 0.35],
  sapper: [0.65, 0.5, 0.65],
}

const TOOLS: Record<UnitKind, UnitPart> = {
  // Superseded by WORKER_PARTS (#89) — kept for the Record type;
  // unitParts() routes 'worker' to the detailed recipe.
  worker: {
    geometry: 'box',
    args: [0.55, 0.18, 0.18],
    position: [0.36, 0.52, 0],
    rotation: [0, 0, -0.5],
    tint: 'accent',
    color: UNIT_ACCENTS.worker,
  },
  // Superseded by WARRIOR_PARTS (#90) — kept for the Record type;
  // unitParts() routes 'warrior' to the detailed recipe.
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
    // Superseded by SAPPER_PARTS (#92) — kept for the Record type;
    // unitParts() routes 'sapper' to the detailed recipe.
    geometry: 'cylinder',
    args: [0.24, 0.24, 0.45, 8],
    position: [0, 0.26, 0.48],
    rotation: [0, 0, Math.PI / 2],
    tint: 'accent',
    color: UNIT_ACCENTS.sapper,
  },
}

// ------------------------------------------------------------
// #91: detailed archer recipe — 18 primitives. Part 0 stays the
// faction-tinted body prism (0.35×0.9×0.35, unchanged #26 dims so
// the size-encoding contract and the E2E projection anchor hold).
// The pink bow keeps roughly the old screen envelope around the
// unit centre (old box: 0.24×0.95 at x≈-0.32, y 0.05–1.0; new arc:
// five segments spanning y 0.29–1.01 at x=-0.28) so the E2E pixel
// crop stays calibrated. Everything else stacks on top of /
// protrudes from the prism so the silhouette reads at RTS camera
// distance: hood + head above, legs flanking below, quiver +
// arrows behind, bow arm forward-left, draw arm right.
// ------------------------------------------------------------
const ARCHER_PARTS: UnitPart[] = [
  // 0 — body prism (#26 contract: one faction-tinted body part).
  { geometry: 'box', args: [0.35, 0.9, 0.35], position: [0, 0.45, 0], tint: 'body' },
  // 1 — head, fused onto the prism top (slightly forward).
  { geometry: 'box', args: [0.22, 0.18, 0.22], position: [0, 0.99, 0.03], tint: 'body' },
  // 2/3 — leather hood: cap over the head + drape down the back.
  { geometry: 'box', args: [0.3, 0.09, 0.3], position: [0, 1.1, 0], tint: 'accent', color: ARCHER_LEATHER },
  { geometry: 'box', args: [0.24, 0.24, 0.09], position: [0, 0.98, -0.13], tint: 'accent', color: ARCHER_LEATHER },
  // 4/5 — legs flanking the lower prism (protrude past its sides,
  // visible in the side silhouette).
  { geometry: 'box', args: [0.1, 0.34, 0.14], position: [-0.21, 0.17, 0.02], tint: 'body' },
  { geometry: 'box', args: [0.1, 0.34, 0.14], position: [0.21, 0.17, 0.02], tint: 'body' },
  // 6 — bow arm: reaches forward-left to the bow grip (hand end
  // near [-0.23, 0.57, 0.21], shoulder end at the prism side).
  { geometry: 'box', args: [0.09, 0.34, 0.09], position: [-0.23, 0.65, 0.13], rotation: [-1.1, 0, 0], tint: 'body' },
  // 7 — draw arm: angled up-back-right (elbow out, hand drawn to
  // the chest — the loose-and-draw stance).
  { geometry: 'box', args: [0.09, 0.32, 0.09], position: [0.24, 0.68, -0.05], rotation: [-0.8, 0, -0.5], tint: 'body' },
  // 8–12 — the bow: five thin box segments forming a vertical arc
  // (tips curl back, grip bulges forward), all hot-pink accent.
  // Segment thickness keeps the arc a solid >=10 px discriminator
  // inside the E2E ±24 px crop (measured, not guessed). The arc
  // sits clearly in FRONT of the body (z 0.25–0.41): at the E2E
  // camera +z projects ~26 px left per world unit, so the pink
  // silhouette never touches the blue body pixels — a pink/blue AA
  // blend reads as sapper violet and would trip the foreign-accent
  // guard (measured 2026-12-14).
  { geometry: 'box', args: [0.12, 0.24, 0.12], position: [-0.28, 0.93, 0.25], rotation: [-0.6, 0, 0], tint: 'accent', color: UNIT_ACCENTS.archer },
  { geometry: 'box', args: [0.12, 0.24, 0.12], position: [-0.28, 0.79, 0.35], rotation: [-0.3, 0, 0], tint: 'accent', color: UNIT_ACCENTS.archer },
  { geometry: 'box', args: [0.13, 0.26, 0.13], position: [-0.28, 0.61, 0.41], tint: 'accent', color: UNIT_ACCENTS.archer },
  { geometry: 'box', args: [0.12, 0.24, 0.12], position: [-0.28, 0.43, 0.35], rotation: [0.3, 0, 0], tint: 'accent', color: UNIT_ACCENTS.archer },
  { geometry: 'box', args: [0.12, 0.24, 0.12], position: [-0.28, 0.29, 0.25], rotation: [0.6, 0, 0], tint: 'accent', color: UNIT_ACCENTS.archer },
  // 13 — leather quiver on the back, tilted away from the prism.
  { geometry: 'cylinder', args: [0.08, 0.1, 0.42, 8], position: [0.12, 0.58, -0.24], rotation: [-0.3, 0, -0.15], tint: 'accent', color: ARCHER_LEATHER },
  // 14–17 — two arrows in the quiver: leather shafts + pink
  // fletchings (the fletchings reinforce the E2E discriminator).
  { geometry: 'box', args: [0.03, 0.36, 0.03], position: [0.09, 0.86, -0.3], rotation: [-0.3, 0, -0.15], tint: 'accent', color: ARCHER_LEATHER },
  { geometry: 'box', args: [0.08, 0.12, 0.08], position: [0.08, 1.05, -0.36], tint: 'accent', color: UNIT_ACCENTS.archer },
  { geometry: 'box', args: [0.03, 0.36, 0.03], position: [0.17, 0.84, -0.27], rotation: [-0.35, 0, 0.05], tint: 'accent', color: ARCHER_LEATHER },
  { geometry: 'box', args: [0.08, 0.12, 0.08], position: [0.18, 1.03, -0.33], tint: 'accent', color: UNIT_ACCENTS.archer },
]

// ------------------------------------------------------------
// #92: detailed sapper recipe — 14 primitives. Part 0 stays the
// faction-tinted body prism (0.65×0.5×0.65, unchanged #26 dims so
// the size-encoding contract and the E2E projection anchor hold).
// The powder barrel keeps roughly the old screen envelope around
// the unit centre (old cylinder: r 0.24 × 0.45 at [0, 0.26, 0.48],
// axis along x — the new barrel is the SAME primitive at the SAME
// pose) so the E2E pixel crop stays calibrated. Everything else
// stacks on top of / protrudes from the prism so the crouched
// carry pose reads at RTS camera distance: hunched back + head +
// iron helmet above, arms reaching down-forward to the barrel,
// feet planted forward, iron hoops + plug + fuse on the barrel.
// ------------------------------------------------------------
const SAPPER_PARTS: UnitPart[] = [
  // 0 — body prism (#26 contract: one faction-tinted body part).
  { geometry: 'box', args: [0.65, 0.5, 0.65], position: [0, 0.25, 0], tint: 'body' },
  // 1 — hunched back: slab on the prism top, tilted forward over
  // the barrel (the crouch reads as a hunched shoulder line).
  { geometry: 'box', args: [0.5, 0.16, 0.38], position: [0, 0.55, -0.04], rotation: [0.3, 0, 0], tint: 'body' },
  // 2 — head, low and pushed forward between the shoulders.
  { geometry: 'box', args: [0.2, 0.18, 0.2], position: [0, 0.62, 0.14], tint: 'body' },
  // 3/4 — iron helmet: wide brim wrapping the head top + cap.
  { geometry: 'box', args: [0.34, 0.05, 0.34], position: [0, 0.68, 0.14], tint: 'accent', color: SAPPER_IRON },
  { geometry: 'box', args: [0.3, 0.1, 0.3], position: [0, 0.74, 0.14], tint: 'accent', color: SAPPER_IRON },
  // 5/6 — arms: from the prism shoulders down-forward to the
  // barrel ends (hands grip near the end caps, y ≈ 0.31).
  { geometry: 'box', args: [0.09, 0.34, 0.09], position: [-0.27, 0.42, 0.3], rotation: [-0.85, 0, 0.12], tint: 'body' },
  { geometry: 'box', args: [0.09, 0.34, 0.09], position: [0.27, 0.42, 0.3], rotation: [-0.85, 0, -0.12], tint: 'body' },
  // 7/8 — feet planted forward under the prism (bent-knee crouch).
  { geometry: 'box', args: [0.14, 0.1, 0.28], position: [-0.26, 0.05, 0.3], tint: 'body' },
  { geometry: 'box', args: [0.14, 0.1, 0.28], position: [0.26, 0.05, 0.3], tint: 'body' },
  // 9 — the powder barrel: the #26 accent cylinder, same pose and
  // size (r 0.24 × 0.45, axis along x) — the E2E discriminator.
  { geometry: 'cylinder', args: [0.24, 0.24, 0.45, 8], position: [0, 0.26, 0.48], rotation: [0, 0, Math.PI / 2], tint: 'accent', color: UNIT_ACCENTS.sapper },
  // 10/11 — iron hoops around the barrel (slightly proud of the
  // staves; powder barrels are bound).
  { geometry: 'cylinder', args: [0.25, 0.25, 0.05, 8], position: [-0.14, 0.26, 0.48], rotation: [0, 0, Math.PI / 2], tint: 'accent', color: SAPPER_IRON },
  { geometry: 'cylinder', args: [0.25, 0.25, 0.05, 8], position: [0.14, 0.26, 0.48], rotation: [0, 0, Math.PI / 2], tint: 'accent', color: SAPPER_IRON },
  // 12 — the plug (Daumen): iron stopper in the barrel top.
  { geometry: 'cylinder', args: [0.055, 0.055, 0.1, 8], position: [0.1, 0.55, 0.48], tint: 'accent', color: SAPPER_IRON },
  // 13 — the fuse (Docht): thin stick out of the plug, tilted
  // forward so it never hides behind the helmet from the camera.
  { geometry: 'cylinder', args: [0.02, 0.02, 0.2, 6], position: [0.1, 0.68, 0.48], rotation: [0.25, 0, 0], tint: 'accent', color: SAPPER_IRON },
]

// ------------------------------------------------------------
// #89: detailed worker recipe — 9 primitives. Part 0 stays the
// faction-tinted body prism (0.45×0.6×0.45, unchanged #26 dims so
// the size-encoding contract holds). Head + straw hat (brim +
// crown), backpack, two arms (the right one reaching toward the
// tool — the gather lean) and the hoe (handle + blade, replacing
// the old wedge) compose around it. Every accent part keeps the
// sandy UNIT_ACCENTS.worker colour (E2E discriminator); head /
// backpack / arms use the 'detail' tint (faction colour).
// ------------------------------------------------------------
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

// ------------------------------------------------------------
// #90: detailed warrior recipe — 12 box primitives. Part 0 stays
// the faction-tinted torso prism (0.6×0.85×0.6) so the body-size
// contract and the E2E projection anchor are unchanged; the steel
// sword (last part) keeps roughly the old screen envelope around
// the unit centre. Everything else stacks on top of / protrudes
// from the torso so the silhouette reads at RTS camera distance.
// ------------------------------------------------------------
const WARRIOR_PARTS: UnitPart[] = [
  // 0 — torso (faction-tinted body prism, unchanged size).
  { geometry: 'box', args: [0.6, 0.85, 0.6], position: [0, 0.425, 0], tint: 'body' },
  // 1 — head, fused onto the torso top.
  { geometry: 'box', args: [0.3, 0.26, 0.3], position: [0, 0.97, 0], tint: 'body' },
  // 2 — steel helmet cap (accent steel reinforces the E2E ref).
  { geometry: 'box', args: [0.38, 0.14, 0.38], position: [0, 1.14, 0], tint: 'accent', color: UNIT_ACCENTS.warrior },
  // 3 — crest ridge, front-to-back over the helmet.
  { geometry: 'box', args: [0.06, 0.14, 0.42], position: [0, 1.26, 0], tint: 'accent', color: WARRIOR_CREST },
  // 4/5 — shoulder plates, protruding past the torso sides.
  { geometry: 'box', args: [0.2, 0.16, 0.44], position: [-0.38, 0.78, 0], tint: 'body' },
  { geometry: 'box', args: [0.2, 0.16, 0.44], position: [0.38, 0.78, 0], tint: 'body' },
  // 6/7 — legs flanking the lower torso (visible from the side).
  { geometry: 'box', args: [0.16, 0.32, 0.26], position: [-0.33, 0.16, 0.04], tint: 'body' },
  { geometry: 'box', args: [0.16, 0.32, 0.26], position: [0.33, 0.16, 0.04], tint: 'body' },
  // 8/9 — boots stepping forward (front silhouette hint).
  { geometry: 'box', args: [0.18, 0.14, 0.3], position: [-0.15, 0.07, 0.22], tint: 'body' },
  { geometry: 'box', args: [0.18, 0.14, 0.3], position: [0.15, 0.07, 0.22], tint: 'body' },
  // 10 — shield on the left arm, protruding left (brown, never steel).
  { geometry: 'box', args: [0.09, 0.5, 0.42], position: [-0.44, 0.52, 0], tint: 'accent', color: WARRIOR_SHIELD },
  // 11 — steel sword in an angled attack stance (tilted up-and-out,
  // blade passing just outside the right shoulder plate).
  { geometry: 'box', args: [0.22, 0.78, 0.22], position: [0.44, 0.64, 0.1], rotation: [0, 0, -0.45], tint: 'accent', color: UNIT_ACCENTS.warrior },
]

/** Deep-copy one recipe part (#92 Copilot review): `args`,
 *  `position` and `rotation` are arrays SHARED with the
 *  module-level recipes — a shallow spread (`{ ...p }`) would
 *  alias them, so a caller mutating `part.args[0]` in place
 *  would corrupt the recipe for every future `unitParts()` call.
 *  Every array is cloned per returned part. */
function clonePart(p: UnitPart): UnitPart {
  return {
    ...p,
    args: [...p.args],
    position: [...p.position],
    ...(p.rotation ? { rotation: [...p.rotation] } : {}),
  }
}

/** Silhouette recipe for one kind: body box + accent tool (#26);
 *  the worker carries the detailed #89 recipe, the warrior the
 *  detailed #90 one, the archer the detailed #91 one and the
 *  sapper the detailed #92 one. Always
 *  returns a fresh array of fresh part objects with DEEP-COPIED
 *  args/position/rotation arrays — callers may mutate anything they
 *  get back without touching the shared recipes (#92 Copilot
 *  review). */
export function unitParts(kind: UnitKind): UnitPart[] {
  if (kind === 'worker') {
    return WORKER_PARTS.map(clonePart)
  }
  if (kind === 'archer') {
    return ARCHER_PARTS.map(clonePart)
  }
  if (kind === 'sapper') {
    return SAPPER_PARTS.map(clonePart)
  }
  if (kind === 'warrior') {
    return WARRIOR_PARTS.map(clonePart)
  }
  // #26 safety net: unreachable for the current four kinds (all
  // carry a detailed recipe above) — a future UnitKind without a
  // dedicated recipe still renders body prism + accent tool.
  const fallbackKind = kind as UnitKind
  const [w, h, d] = BODY_DIMS[fallbackKind]
  return [
    { geometry: 'box', args: [w, h, d], position: [0, h / 2, 0], tint: 'body' },
    clonePart(TOOLS[fallbackKind]),
  ]
}

// ============================================================
// #91: deterministic per-instance variation (seed over entity id)
// ============================================================

/** Variation caps — "leicht": a few degrees of yaw, ±4 % scale, so
 *  rows stop looking cloned without moving any accent pixel far
 *  from its calibrated E2E reference. */
export const UNIT_VARIANT = {
  maxYaw: 0.12, // rad ≈ 7°
  minScale: 0.96,
  maxScale: 1.04,
} as const

export interface UnitVariant {
  /** Yaw around the unit's vertical axis (rad). */
  yaw: number
  /** Uniform scale multiplier. */
  scale: number
}

/** FNV-1a hash of the entity id → stable uint32 seed. Same id always
 *  yields the same seed (and thus the same pose) across frames and
 *  reloads; distinct short ids never collide here. */
export function unitVariantSeed(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Seeded variant pose for one unit. Seed 0 is reserved for the
 *  canonical recipe (no variation — e.g. showcase renderers that
 *  have no entity id); any other seed derives yaw + scale from
 *  mulberry32, deterministic per seed. */
export function unitVariant(seed: number): UnitVariant {
  if (seed === 0) return { yaw: 0, scale: 1 }
  const rng = mulberry32(seed >>> 0)
  const yaw = (rng() * 2 - 1) * UNIT_VARIANT.maxYaw
  const scale = UNIT_VARIANT.minScale + rng() * (UNIT_VARIANT.maxScale - UNIT_VARIANT.minScale)
  return { yaw, scale }
}