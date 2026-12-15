// ============================================================
// Three.js RTS Game — Building silhouette definitions (#23)
// Pure data: every building type is composed of standard
// primitives (box/cylinder/cone) so all 8 types read as clearly
// different shapes at a glance. Simple types use 2–4 parts;
// #93/#95/#96/#97/#98/#99/#100 give the towncenter, the bow caserne,
// the mine fortress, the watchtower, the fortress, the mill and the
// house detailed recipes. No
// three.js imports here — BuildingEntity maps the parts onto
// meshes, which keeps the definitions unit-testable without a
// DOM/WebGL context.
//
// Coordinate frame: the group sits at the building's ground
// position (y = 0 at terrain level); part positions are
// offsets relative to that. The gameplay footprint stays
// 1.5×1.5 for every type (placement/pathfinding untouched);
// parts may overhang by a little (eaves, flag), but the
// silhouette tests cap that.
// ============================================================

import type { BuildingTypeValue } from '../types'
import { mulberry32 } from './TerrainGenerator'

export interface SilhouettePart {
  geometry: 'box' | 'cylinder' | 'cone'
  /**
   * Geometry constructor args, leading dimensions first:
   * box [w, h, d] · cylinder [rTop, rBottom, h, radialSegments,
   * heightSegments, openEnded, thetaStart, thetaLength]
   * · cone [radius, height, radialSegments]. Booleans (openEnded)
   * are allowed; the dimension helpers filter them out.
   */
  args: (number | boolean)[]
  /** Offset from the building origin (x = east, y = up, z = south). */
  position: [number, number, number]
  /** Optional euler rotation in radians. */
  rotation?: [number, number, number]
  color: string
  /**
   * Optional faction tint (#93): 'faction' makes the renderer use the
   * building's baseColor (faction palette) instead of `color` — used for
   * the town centre flag. Parts without a tint keep their recipe colour.
   */
  tint?: 'faction'
  /**
   * Optional seed-variation flag (#100, mirrors the #104 resource
   * variants): marks a part whose position may jitter with the
   * per-instance seed so rows of the same building don't read as
   * clones. buildingParts(type, seed) applies the jitter; seed 0 (the
   * canonical recipe the unit tests measure) never moves anything.
   */
  varies?: boolean
}

// Shared wood palette — the body colour stays the familiar
// BUILDING_COLOR brown, roofs/accents run darker.
const WOOD = '#8B4513'
const WOOD_DARK = '#5C3317'
const WOOD_MID = '#6B4423'
const GATE = '#3E2723'
const STONE_WARM = '#A1887F'
const STONE_WARM_DARK = '#8D776E'
const CRATE = '#7A5230'
const SILO = '#C19A6B'
/** Grain-sack burlap (#99) — darker than the SILO body so the
 *  Sakkostapel reads against the round mill wall. Warm (inside the
 *  e2e warm-pixel mask), like every load-carrying building tone. */
const SACK = '#9C7B4F'
/** Faction-flag fallback (#93) — dark red, clearly distinct from wood. */
const FLAG = '#A93226'
/** Smoke tones (#96) — cool greys with equal RGB channels, deliberately
 *  NOT warm: the e2e warm-pixel mask (r > g+8 && g >= b && r−b > 25)
 *  ignores them, so the chimney stays the warm read and the building's
 *  mask height is unchanged by the plume. */
const SMOKE = '#8E8E8E'
const SMOKE_LIGHT = '#ABABAB'
/** Lantern glow (#97) — warm amber lamp glass. Deliberately INSIDE the
 *  e2e warm-pixel mask (r > g+8 && g ≥ b && r−b > 25), so the watchtower's
 *  warm apex stays at the lamp top and the tall-tier read holds. */
const LANTERN = '#E8A33D'

/**
 * Silhouette recipe per building type. Simple types use 2–4
 * primitives (the #23 mesh-count guard); #93/#95/#96/#97/#98/#99/#100
 * turn the towncenter, the bow caserne, the mine fortress, the
 * watchtower, the fortress, the mill and the house into detailed
 * recipes. Heights span ~1.1 (barracks apex)
 * to ~3.5 (town centre pole; the watchtower lamp/cap tops out at
 * ~3.4) so tall vs. low is readable from the default camera.
 *
 * Sizing rule (e2e building-silhouettes measures the rendered
 * warm-pixel mask): every part that carries height must be
 * chunky enough to survive antialiasing at ~6 px/unit — slim
 * parts (< ~0.4 u wide) fade into the grass colour and the
 * silhouette stops reading as tall. Roofs/shafts therefore run
 * ≥ 0.5 u across; detail props stay decorative.
 */
const SILHOUETTES: Record<BuildingTypeValue, SilhouettePart[]> = {
  // Town centre (#93): the biggest building and the faction's
  // identity on the map — gable roof with ridge beam, faction flag
  // on the ridge pole, arched entrance on the +z face. Purely
  // visual: the 1.5×1.5 gameplay footprint, the faction plinth and
  // the HP-bar anchor are untouched (#23/#24 contract). Body and
  // upper storey keep the familiar masses; everything above is new
  // detail. Rotated parts respect the conservative test bound
  // (|z| 0.28 + max-extent 0.6 = 0.88 ≤ 0.9).
  towncenter: [
    { geometry: 'box', args: [1.4, 1.6, 1.4], position: [0, 0.8, 0], color: WOOD },
    { geometry: 'box', args: [1.05, 0.55, 1.05], position: [0, 1.875, 0], color: WOOD_MID },
    // Gable roof: two slabs leaning against a ridge along x. Eaves at
    // y≈2.11 / z≈±0.63 rest on the upper storey, ridge ends meet at y≈2.89.
    { geometry: 'box', args: [1.2, 0.09, 0.95], position: [0, 2.5, 0.28], rotation: [0.85, 0, 0], color: WOOD_DARK },
    { geometry: 'box', args: [1.2, 0.09, 0.95], position: [0, 2.5, -0.28], rotation: [-0.85, 0, 0], color: WOOD_DARK },
    // Ridge beam caps the seam and gives the pole something to sit in.
    { geometry: 'box', args: [1.26, 0.1, 0.22], position: [0, 2.88, 0], color: WOOD_DARK },
    // Flag pole on the ridge; the flag carries the faction colour via
    // tint: 'faction' (BuildingEntity swaps in the building's baseColor).
    { geometry: 'cylinder', args: [0.03, 0.045, 0.62, 6], position: [0, 3.2, 0], color: GATE },
    { geometry: 'box', args: [0.3, 0.2, 0.03], position: [0.17, 3.38, 0], color: FLAG, tint: 'faction' },
    // Arched entrance on the +z face: dark door slab + half-cylinder
    // arch. thetaStart π/2 + rotation [π/2,0,0] makes the half disc
    // bulge UP (verified against the real CylinderGeometry mapping).
    { geometry: 'box', args: [0.44, 0.62, 0.12], position: [0, 0.31, 0.66], color: GATE },
    { geometry: 'cylinder', args: [0.26, 0.26, 0.14, 12, 1, false, Math.PI / 2, Math.PI], position: [0, 0.62, 0.66], rotation: [Math.PI / 2, 0, 0], color: WOOD_DARK },
  ],
  // Barracks (#94): low wide hall + pyramid roof + dark entrance
  // door + sandbag pile at the gate. The old 3-part recipe hid its
  // gate slab and arch INSIDE the body (z 0.63-0.73 against a hall
  // face at z 0.75), so nothing but the flat block ever rendered.
  // The detail parts now protrude past the hall face and read from
  // the default camera; the roofline stays the lowest on the map
  // (apex y 1.08) next to the fortress walls.
  barracks: [
    // Hall: the widest, lowest mass — the garrison footprint.
    { geometry: 'box', args: [1.5, 0.62, 1.5], position: [0, 0.31, 0], color: WOOD },
    // Pyramid roof: r 1.06 rotated 45° yields a base square that
    // exactly covers the 1.5×1.5 hall (half-side r·√2/2 = 0.75).
    { geometry: 'cone', args: [1.06, 0.46, 4], position: [0, 0.85, 0], rotation: [0, Math.PI / 4, 0], color: WOOD_DARK },
    // Entrance door on the +z face, protruding 0.07 past it.
    { geometry: 'box', args: [0.5, 0.44, 0.12], position: [0, 0.22, 0.76], color: GATE },
    // Sandbag pile beside the gate (#94 identifier) — burlap tan,
    // protruding 0.13 so it survives the e2e warm-pixel mask.
    { geometry: 'box', args: [0.4, 0.24, 0.22], position: [0.48, 0.12, 0.77], color: SILO },
  ],
  // Archer camp (#95): the old 2-part block + cone hid the bow
  // theme completely. The detailed recipe adds the three issue
  // identifiers — a shooting-range target wall (Zielwand) on the +z
  // face, a bow rack (Bogenständer) on the +x flank and a roof
  // cupola (Dachreiter) on the ridge — while keeping the pyramid
  // roofline and the faction plinth. Every part respects the #23
  // contract bounds (|extent| ≤ 0.9, top ≤ 3.6); the bullseye keeps
  // the faction palette alive via tint: 'faction' (#93 pattern).
  bow_caserne: [
    // Hall: wide, low body — the archery range house.
    { geometry: 'box', args: [1.4, 1.0, 1.4], position: [0, 0.5, 0], color: WOOD },
    // Pyramid roof: r 1.06 rotated 45° covers the 1.4-wide hall
    // (half-side r·√2/2 ≈ 0.75); apex y 1.5.
    { geometry: 'cone', args: [1.06, 0.5, 4], position: [0, 1.25, 0], rotation: [0, Math.PI / 4, 0], color: WOOD_DARK },
    // Dachreiter (#95 identifier): a lantern box on the ridge with
    // its own pyramid cap — reads from above and from the side.
    { geometry: 'box', args: [0.3, 0.3, 0.3], position: [0, 1.62, 0], color: WOOD_MID },
    { geometry: 'cone', args: [0.26, 0.26, 4], position: [0, 1.9, 0], rotation: [0, Math.PI / 4, 0], color: WOOD_DARK },
    // Schießstand (#95 identifier): a free-standing target butt on
    // the +z face — dark backboard, straw target face, and a
    // faction-tinted bullseye (BuildingEntity swaps in baseColor).
    { geometry: 'box', args: [0.8, 0.66, 0.1], position: [-0.28, 0.33, 0.78], color: WOOD_DARK },
    { geometry: 'box', args: [0.52, 0.52, 0.05], position: [-0.28, 0.44, 0.85], color: SILO },
    { geometry: 'box', args: [0.2, 0.2, 0.05], position: [-0.28, 0.44, 0.87], color: FLAG, tint: 'faction' },
    // Bogenständer (#95 identifier): a rack panel against the +x
    // flank with a crossbar and two stored bows (slim cylinders).
    { geometry: 'box', args: [0.1, 0.72, 0.7], position: [0.75, 0.36, 0], color: WOOD_MID },
    { geometry: 'box', args: [0.12, 0.08, 0.76], position: [0.78, 0.64, 0], color: WOOD_DARK },
    { geometry: 'cylinder', args: [0.04, 0.04, 0.56, 6], position: [0.83, 0.32, 0.17], color: CRATE },
    { geometry: 'cylinder', args: [0.04, 0.04, 0.56, 6], position: [0.83, 0.32, -0.17], color: CRATE },
  ],
  // Mine Fortress (#96): the old three-part stack (block + corner
  // chimney + roof crate) read as a dwelling. The detailed recipe
  // keeps the familiar #23 body mass and the corner chimney, then
  // adds the three issue identifiers — an arched mine portal on the
  // +z face ("toward the mine"), a mine cart with an ore load on a
  // short rail bed at the front right, and a hinted smoke plume
  // above the chimney — plus a flat roof slab, a faction banner and
  // the roof crate re-cast as the ore depot. The cart assembly sits
  // on the plinth top (y 0.11): below that line the faction plinth
  // plate hides the parts. The chimney stays dark wood (not grey
  // stone) so the tall corner reads in the warm-pixel mask; smoke
  // tones are cool grey on purpose — outside the mask, so the warm
  // apex stays at the old 2.2 u chimney top and the height spread
  // is unchanged.
  mine_fortress: [
    // Body: the familiar #23 mass — unchanged footprint read.
    { geometry: 'box', args: [1.5, 1.1, 1.5], position: [0, 0.55, 0], color: WOOD },
    // Flat roof slab with a slight eave overhang — industrial top.
    { geometry: 'box', args: [1.58, 0.12, 1.58], position: [0, 1.16, 0], color: WOOD_DARK },
    // Corner chimney: kept landmark, warm apex y 2.2 (dark wood).
    { geometry: 'cylinder', args: [0.26, 0.32, 1.1, 8], position: [0.45, 1.65, -0.45], color: WOOD_DARK },
    // Smoke (#96 identifier): two cool-grey puffs drifting up from
    // the chimney — decorative, outside the warm-pixel mask. The
    // first puff overlaps the chimney top so the plume reads
    // connected; the second drifts with the wind (+x, −z).
    { geometry: 'box', args: [0.3, 0.22, 0.3], position: [0.47, 2.3, -0.47], color: SMOKE },
    { geometry: 'box', args: [0.22, 0.18, 0.22], position: [0.55, 2.5, -0.53], color: SMOKE_LIGHT },
    // Arched mine portal (#96 identifier) on the +z face: dark mouth
    // slab protruding 0.04 past the body face (the #94 lesson —
    // flush parts never render) + timber half-cylinder arch
    // springing from the mouth top (radius > half the mouth width).
    { geometry: 'box', args: [0.46, 0.54, 0.14], position: [-0.18, 0.27, 0.72], color: GATE },
    { geometry: 'cylinder', args: [0.27, 0.27, 0.16, 12, 1, false, Math.PI / 2, Math.PI], position: [-0.18, 0.54, 0.72], rotation: [Math.PI / 2, 0, 0], color: WOOD_DARK },
    // Mine cart (#96 identifier): rail bed on the plinth top +
    // crate-toned cart body on two wheels + an ore chunk load.
    { geometry: 'box', args: [0.5, 0.06, 0.3], position: [0.42, 0.14, 0.66], color: WOOD_DARK },
    { geometry: 'box', args: [0.4, 0.24, 0.3], position: [0.42, 0.44, 0.66], color: CRATE },
    { geometry: 'cylinder', args: [0.075, 0.075, 0.05, 8], position: [0.29, 0.245, 0.82], rotation: [Math.PI / 2, 0, 0], color: GATE },
    { geometry: 'cylinder', args: [0.075, 0.075, 0.05, 8], position: [0.55, 0.245, 0.82], rotation: [Math.PI / 2, 0, 0], color: GATE },
    { geometry: 'box', args: [0.2, 0.14, 0.2], position: [0.42, 0.63, 0.66], color: STONE_WARM_DARK },
    // Faction banner (#93 tint pattern) on the +z wall above the
    // cart — thin slab, protrudes 0.05 past the body face.
    { geometry: 'box', args: [0.16, 0.3, 0.04], position: [0.42, 0.87, 0.78], color: FLAG, tint: 'faction' },
    // Ore depot crate on the roof (the old #23 roof crate, re-cast):
    // bottom lands exactly on the roof slab top (y 1.22).
    { geometry: 'box', args: [0.46, 0.36, 0.46], position: [-0.38, 1.4, 0.38], color: CRATE },
  ],
  // Watchtower (#97): the old three-part stack (shaft + platform
  // slab + closed pyramid roof) read as a bare pole — every issue
  // identifier was missing. The detailed recipe keeps the familiar
  // 0.85 u shaft (the "tall" read at ~6 px/unit) and swaps the closed
  // roof for an OPEN battlement platform, then adds the issue
  // identifiers: a visibly flared base tier (1.3 u against the 0.85 u
  // shaft), a ladder on the +z face (rails + rungs protruding past the
  // shaft face — the #94 lesson: flush parts never render) and a warm
  // lantern on the front-right corner post. The faction colour stays
  // on the untouched plinth (#24); the lamp glass is deliberately NOT
  // faction-tinted — it is the light source, and its warm amber keeps
  // the e2e warm-pixel apex at the lamp/cap top (~3.4 u), so the
  // watchtower remains the tall tier next to the town centre pole.
  watchtower: [
    // Flared base tier (#97 identifier): the tower stands on a
    // visibly wider footing than the shaft.
    { geometry: 'box', args: [1.3, 0.6, 1.3], position: [0, 0.3, 0], color: WOOD_DARK },
    // Shaft: the familiar 0.85 u-wide mass — the tall read.
    { geometry: 'box', args: [0.85, 1.9, 0.85], position: [0, 1.55, 0], color: WOOD },
    // Platform slab: the open watch deck, wider than the shaft.
    { geometry: 'box', args: [1.3, 0.18, 1.3], position: [0, 2.59, 0], color: WOOD_MID },
    // Battlement (#97 identifier): four corner posts + four mid-edge
    // merlons ring the deck — the crenellation reads from above AND
    // from the side (corner posts chunkier than the merlons).
    { geometry: 'box', args: [0.26, 0.36, 0.26], position: [0.5, 2.86, 0.5], color: WOOD_DARK },
    { geometry: 'box', args: [0.26, 0.36, 0.26], position: [-0.5, 2.86, 0.5], color: WOOD_DARK },
    { geometry: 'box', args: [0.26, 0.36, 0.26], position: [0.5, 2.86, -0.5], color: WOOD_DARK },
    { geometry: 'box', args: [0.26, 0.36, 0.26], position: [-0.5, 2.86, -0.5], color: WOOD_DARK },
    { geometry: 'box', args: [0.3, 0.3, 0.2], position: [0, 2.83, 0.5], color: WOOD_DARK },
    { geometry: 'box', args: [0.3, 0.3, 0.2], position: [0, 2.83, -0.5], color: WOOD_DARK },
    { geometry: 'box', args: [0.2, 0.3, 0.3], position: [0.5, 2.83, 0], color: WOOD_DARK },
    { geometry: 'box', args: [0.2, 0.3, 0.3], position: [-0.5, 2.83, 0], color: WOOD_DARK },
    // Ladder (#97 identifier) on the +z face: two rails from the
    // base tier top (0.6) up to the deck underside (2.5), plus three
    // rungs. Rails and rungs sit at z 0.47 — past the shaft face
    // (0.425) — so the whole ladder renders against the wall.
    { geometry: 'box', args: [0.07, 1.9, 0.07], position: [0.17, 1.55, 0.47], color: WOOD_DARK },
    { geometry: 'box', args: [0.07, 1.9, 0.07], position: [-0.17, 1.55, 0.47], color: WOOD_DARK },
    { geometry: 'box', args: [0.42, 0.06, 0.06], position: [0, 1.0, 0.47], color: SILO },
    { geometry: 'box', args: [0.42, 0.06, 0.06], position: [0, 1.6, 0.47], color: SILO },
    { geometry: 'box', args: [0.42, 0.06, 0.06], position: [0, 2.2, 0.47], color: SILO },
    // Lantern (#97 identifier): warm amber glass resting exactly on
    // the front-right corner post (top 3.04) with a tiny pyramid cap.
    { geometry: 'box', args: [0.2, 0.22, 0.2], position: [0.5, 3.15, 0.5], color: LANTERN },
    { geometry: 'cone', args: [0.16, 0.14, 4], position: [0.5, 3.33, 0.5], color: WOOD_DARK },
  ],
  // Fortress (#98): the old recipe was a solid stone block + parapet
  // slab + two bare corner cylinders — barely distinct from the
  // watchtower and without any castle character. The detailed recipe
  // rebuilds it as a proper fortress: an encircling wall ring
  // (umlaufender Mauerkranz) with merlons (Zinnen), two chunky tapered
  // corner towers (Ecktürme) with cone caps on the NW/SE diagonal,
  // and a gate passage (Tordurchgang) on the +z face — a half-cylinder
  // arch springing from the wall top over a recessed dark gate door.
  // The courtyard stays open so the faction plinth (#24) shows through
  // — the faction colour path is untouched. Everything is stone-warm
  // (inside the e2e warm-pixel mask); the conservative top (1.65) stays
  // in the low tier under the mine fortress (2.59), while the full
  // 1.5×1.5 footprint of thick stone reads massive next to the slim
  // watchtower.
  fortress: [
    // Wall ring (Mauerkranz, #98 identifier): 0.7 u-high, 0.25 u-thick
    // stone walls with the outer faces exactly on the 1.5×1.5
    // footprint — the north wall spans the full width, the south face
    // is split into two stubs leaving the gate gap in the middle.
    { geometry: 'box', args: [1.5, 0.7, 0.25], position: [0, 0.35, -0.625], color: STONE_WARM },
    { geometry: 'box', args: [0.25, 0.7, 1.0], position: [-0.625, 0.35, 0], color: STONE_WARM },
    { geometry: 'box', args: [0.25, 0.7, 1.0], position: [0.625, 0.35, 0], color: STONE_WARM },
    { geometry: 'box', args: [0.42, 0.7, 0.25], position: [-0.54, 0.35, 0.625], color: STONE_WARM },
    { geometry: 'box', args: [0.42, 0.7, 0.25], position: [0.54, 0.35, 0.625], color: STONE_WARM },
    // Gate passage (Tordurchgang, #98 identifier): a half-cylinder arch
    // (the towncenter thetaStart π/2 + Rx(π/2) mapping — the half disc
    // bulges UP) spanning the 0.66 u stub gap, springing from the wall
    // top (y 0.7). Below it the dark gate door sits RECESSED inside the
    // passage — the open gate carries the read, not a flush slab (#94
    // lesson), and the recess keeps the door off the wall face line.
    { geometry: 'cylinder', args: [0.36, 0.36, 0.24, 12, 1, false, Math.PI / 2, Math.PI], position: [0, 0.7, 0.635], rotation: [Math.PI / 2, 0, 0], color: STONE_WARM_DARK },
    { geometry: 'box', args: [0.66, 0.66, 0.12], position: [0, 0.33, 0.6], color: GATE },
    // Corner towers (Ecktürme, #98 identifier): chunky tapered stone
    // drums on the NW/SE diagonal — the old bare cylinders re-cast as
    // wider bastions (rBottom 0.34 against the old 0.24) with a cone
    // cap each. They absorb the wall ends at their corners (corner
    // forts), which keeps the ring closed.
    { geometry: 'cylinder', args: [0.28, 0.34, 1.35, 10], position: [-0.5, 0.675, -0.5], color: STONE_WARM_DARK },
    { geometry: 'cylinder', args: [0.28, 0.34, 1.35, 10], position: [0.5, 0.675, 0.5], color: STONE_WARM_DARK },
    { geometry: 'cone', args: [0.36, 0.3, 10], position: [-0.5, 1.5, -0.5], color: STONE_WARM },
    { geometry: 'cone', args: [0.36, 0.3, 10], position: [0.5, 1.5, 0.5], color: STONE_WARM },
    // Merlons (Zinnen): dark-stone caps ringing the wall top, spaced
    // clear of the towers and the gate — the crenellation reads from
    // above AND from the side (the #23 sizing rule: 0.18 u tall ×
    // 0.2+ u wide survives the ~6 px/unit mask).
    { geometry: 'box', args: [0.24, 0.18, 0.2], position: [0, 0.79, -0.625], color: STONE_WARM_DARK },
    { geometry: 'box', args: [0.24, 0.18, 0.2], position: [0.5, 0.79, -0.625], color: STONE_WARM_DARK },
    { geometry: 'box', args: [0.2, 0.18, 0.24], position: [0.625, 0.79, -0.2], color: STONE_WARM_DARK },
    { geometry: 'box', args: [0.2, 0.18, 0.24], position: [-0.625, 0.79, 0.15], color: STONE_WARM_DARK },
    { geometry: 'box', args: [0.24, 0.18, 0.2], position: [-0.55, 0.79, 0.625], color: STONE_WARM_DARK },
  ],
  // Mill (#99): the old two-part recipe (round silo + cone roof) had
  // no mill character at all — both issue identifiers were missing. The
  // detailed recipe keeps the familiar round silo mass and the cone
  // roof, then adds them: a windmill sail assembly (Flügelwerk) on the
  // +z Stirnseite — an axle with a hub cap carrying four chunky sails
  // in a + cross (Kreuzform) — and a grain-sack pile (Sakkostapel) at
  // the foot on the plinth top. Plus a dark entrance door on the +z
  // face and a faction banner on the +x flank (the #93 tint pattern —
  // the faction palette stays alive). Sail rotation is deliberately NOT
  // animated: the recipe schema is pure static data (no per-part
  // animation channel; BuildingEntity maps parts onto static meshes)
  // and the e2e pixel mask relies on a paused deterministic scene — a
  // render animation would need a schema/renderer change beyond this
  // additive recipe task. The + cross (instead of the classic X) is
  // forced by the #23 conservative bound: rotated parts are capped at
  // max-extent/2 on EVERY axis, so at the Stirnseite (z ≈ 0.7) only
  // sails ≤ 0.4 u would fit — below the ~0.4 u sizing rule. Unrotated
  // + sails keep the full 0.85 u length within |extent| ≤ 0.9 and read
  // at ~6 px/unit. Body, roof, footprint (1.5×1.5), faction plinth
  // (#24), HP-bar anchor and the buildingParts() signature untouched.
  mill: [
    // Body: the familiar #23 round silo mass — unchanged.
    { geometry: 'cylinder', args: [0.62, 0.68, 1.6, 10], position: [0, 0.8, 0], color: SILO },
    // Cone roof: the familiar #23 cap, apex y 2.2 — unchanged.
    { geometry: 'cone', args: [0.78, 0.6, 10], position: [0, 1.9, 0], color: WOOD },
    // Axle (Flügelwelle): a stubby cylinder pointing out of the +z face
    // at hub height (y 1.5; the body face sits at z ≈ 0.62 there) — the
    // sails hang on it, proud of the wall (the #94 lesson: flush parts
    // never render). Rotation [π/2,0,0] puts the cylinder axis along z.
    { geometry: 'cylinder', args: [0.09, 0.09, 0.18, 8], position: [0, 1.5, 0.68], rotation: [Math.PI / 2, 0, 0], color: WOOD_DARK },
    // Hub cap: a disc closing the axle IN FRONT of the sail plane — it
    // holds the four sail roots together and reads from the front.
    { geometry: 'cylinder', args: [0.12, 0.12, 0.06, 8], position: [0, 1.5, 0.8], rotation: [Math.PI / 2, 0, 0], color: WOOD_DARK },
    // Sails (Flügel, #99 identifier): four chunky dark-wood blades in a
    // + cross around the hub — two vertical + two horizontal, all
    // coplanar at z 0.70 (proud of the body face ≈ 0.62), 0.85 u long
    // so they survive the ~6 px/unit warm-pixel mask.
    { geometry: 'box', args: [0.18, 0.85, 0.05], position: [0, 1.925, 0.7], color: WOOD_DARK },
    { geometry: 'box', args: [0.18, 0.85, 0.05], position: [0, 1.075, 0.7], color: WOOD_DARK },
    { geometry: 'box', args: [0.85, 0.18, 0.05], position: [-0.44, 1.5, 0.7], color: WOOD_DARK },
    { geometry: 'box', args: [0.85, 0.18, 0.05], position: [0.44, 1.5, 0.7], color: WOOD_DARK },
    // Entrance door on the +z face, left of the sail column: dark slab
    // resting on the plinth top (y 0.11), protruding ≈ 0.08 past the
    // round body face at its x position — a ground-level read.
    { geometry: 'box', args: [0.4, 0.5, 0.12], position: [-0.25, 0.36, 0.64], color: GATE },
    // Sakkostapel (#99 identifier): three grain sacks heaped at the
    // foot, front-right of the door, resting on the plinth top (y 0.11
    // — the #96 cart lesson). Two bottom sacks + one capping sack
    // straddling them; the bottom sacks lean against the round wall
    // (inner faces embed slightly, outer faces stay clear).
    { geometry: 'box', args: [0.34, 0.22, 0.26], position: [0.42, 0.22, 0.62], color: SACK },
    { geometry: 'box', args: [0.34, 0.22, 0.26], position: [0.16, 0.22, 0.66], color: SACK },
    { geometry: 'box', args: [0.3, 0.2, 0.24], position: [0.29, 0.43, 0.64], color: SACK },
    // Faction banner (#93 tint pattern) on the +x flank: thin cloth
    // slab protruding ≈ 0.045 past the body face — the faction
    // palette stays alive on the mill (plinth #24 untouched).
    { geometry: 'box', args: [0.05, 0.3, 0.22], position: [0.665, 0.95, 0], color: FLAG, tint: 'faction' },
  ],
  // House (#100): the most common building on the map — the old
  // recipe was a plain block + pyramid roof + bare door slab. The
  // detailed recipe rebuilds it as a proper dwelling: a gable roof
  // with ridge beam (#100 identifier — the #93 towncenter pattern
  // scaled down), a stone chimney poking through the +z slope, a
  // front door and two lit windows flanking it, all detail parts
  // proud of the wall so they render (#94 lesson). The chimney is
  // the only seed-varied part (#104 pattern): it slides along the
  // roof so rows of houses stop reading as clones. Deliberately
  // short and wide so it reads as a dwelling, never as a tower.
  // Rotated roof slabs respect the conservative test bound
  // (|z| 0.27 + max-extent 0.6 = 0.87 ≤ 0.9); the gameplay
  // footprint, faction plinth (#24), HP-bar anchor and the
  // buildingParts() signature are untouched.
  house: [
    // Body: low, wide dwelling block.
    { geometry: 'box', args: [1.1, 0.6, 1.0], position: [0, 0.3, 0], color: WOOD },
    // Gable roof: two slabs leaning against a ridge along x; the eaves
    // (z ±0.56) overhang the walls (z ±0.5) so the roof reads from above.
    { geometry: 'box', args: [1.2, 0.08, 0.879], position: [0, 0.93, 0.27], rotation: [0.85, 0, 0], color: WOOD_DARK },
    { geometry: 'box', args: [1.2, 0.08, 0.879], position: [0, 0.93, -0.27], rotation: [-0.85, 0, 0], color: WOOD_DARK },
    // Ridge beam capping the two slope tops.
    { geometry: 'box', args: [1.24, 0.1, 0.2], position: [0, 1.3, 0], color: WOOD_DARK },
    // Chimney (#100 identifier): stone stack through the +z slope, right
    // of the ridge. The only `varies` part — it slides along the roof
    // (seed jitter) so neighbouring houses don't clone. Embedded in the
    // slope at every seed (bottom stays under the roof surface).
    { geometry: 'box', args: [0.18, 0.65, 0.18], position: [0.38, 1.1, 0.25], color: STONE_WARM, varies: true },
    // Front door on the +z face: dark slab, proud of the wall.
    { geometry: 'box', args: [0.34, 0.46, 0.12], position: [0, 0.23, 0.54], color: GATE },
    // Two lit windows flanking the door: dark frame + amber pane, both
    // proud of the wall so they render (flush parts never render, #94).
    { geometry: 'box', args: [0.3, 0.3, 0.08], position: [0.38, 0.42, 0.53], color: WOOD_DARK },
    { geometry: 'box', args: [0.2, 0.2, 0.1], position: [0.38, 0.42, 0.57], color: LANTERN },
    { geometry: 'box', args: [0.3, 0.3, 0.08], position: [-0.38, 0.42, 0.53], color: WOOD_DARK },
    { geometry: 'box', args: [0.2, 0.2, 0.1], position: [-0.38, 0.42, 0.57], color: LANTERN },
    // Faction awning (#93 tint pattern) above the door: the faction
    // palette stays alive on the house (plinth #24 untouched).
    { geometry: 'box', args: [0.44, 0.1, 0.14], position: [0, 0.52, 0.56], color: FLAG, tint: 'faction' },
  ],
}

/**
 * Per-instance seed for a building at world position (x, z) — the #104
 * resource-variant pattern applied to buildings. Deterministic from the
 * cell, so a given house always renders the same while two neighbouring
 * houses get different seeds (rows stop reading as clones). Mirrors
 * instanceSeed() in ResourceVisuals.
 */
export function buildingSeed(x: number, z: number): number {
  return (Math.round(x * 1000) * 73819 + Math.round(z * 1000) * 19349 + 100) >>> 0
}

/**
 * Lateral jitter cap for seed-varied building parts (#100). Only the
 * house chimney is flagged `varies`; it slides along the roof by up to
 * this much in x and z. Kept small so the chimney stays embedded in the
 * roof slope and inside the footprint cap at every seed.
 */
export const BUILDING_VARIANT_JITTER = { lateral: 0.1 }

/** Silhouette parts for a building type (2–4 primitives for the simple
 *  types; towncenter #93, bow_caserne #95, mine_fortress #96, watchtower
 *  #97, fortress #98, mill #99 and house #100 are the detailed recipes).
 *  `seed` (default 0) returns the canonical recipe unchanged; a non-zero
 *  seed jitters the parts flagged `varies` (#104 pattern) so rows of the
 *  same building don't read as clones. The signature stays backwards
 *  compatible — buildingParts(type) still works everywhere. */
export function buildingParts(type: BuildingTypeValue, seed = 0): SilhouettePart[] {
  const base = SILHOUETTES[type]
  if (seed === 0) {
    return base.map((p) => ({ ...p, position: [...p.position] as [number, number, number] }))
  }
  const rng = mulberry32(seed >>> 0)
  return base.map((p) => {
    if (!p.varies) {
      return { ...p, position: [...p.position] as [number, number, number] }
    }
    const jx = (rng() - 0.5) * 2 * BUILDING_VARIANT_JITTER.lateral
    const jz = (rng() - 0.5) * 2 * BUILDING_VARIANT_JITTER.lateral
    return {
      ...p,
      position: [p.position[0] + jx, p.position[1], p.position[2] + jz] as [number, number, number],
    }
  })
}