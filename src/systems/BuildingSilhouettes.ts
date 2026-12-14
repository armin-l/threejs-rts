// ============================================================
// Three.js RTS Game — Building silhouette definitions (#23)
// Pure data: every building type is composed of standard
// primitives (box/cylinder/cone) so all 8 types read as clearly
// different shapes at a glance. Simple types use 2–4 parts;
// #93 gives the towncenter a detailed civic silhouette. No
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
/** Faction-flag fallback (#93) — dark red, clearly distinct from wood. */
const FLAG = '#A93226'

/**
 * Silhouette recipe per building type. Simple types use 2–4
 * primitives (the #23 mesh-count guard); #93 turns the towncenter
 * into the first detailed recipe. Heights span ~1.1 (barracks apex)
 * to ~3.5 (watchtower, towncenter pole) so tall vs. low is readable
 * from the default camera.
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
  // Archer camp: narrow block + pyramid roof.
  bow_caserne: [
    { geometry: 'box', args: [1.05, 1.3, 1.5], position: [0, 0.65, 0], color: WOOD },
    {
      geometry: 'cone',
      args: [0.92, 0.8, 4],
      position: [0, 1.7, 0],
      rotation: [0, Math.PI / 4, 0],
      color: WOOD_DARK,
    },
  ],
  // Mine fortress: block + corner chimney + roof crate. The
  // chimney is dark wood (not grey stone) so the tall corner
  // reads in the warm-pixel mask too.
  mine_fortress: [
    { geometry: 'box', args: [1.5, 1.1, 1.5], position: [0, 0.55, 0], color: WOOD },
    { geometry: 'cylinder', args: [0.26, 0.32, 1.1, 8], position: [0.45, 1.65, -0.45], color: WOOD_DARK },
    { geometry: 'box', args: [0.5, 0.4, 0.5], position: [-0.4, 1.3, 0.4], color: CRATE },
  ],
  // Watchtower: tall shaft + platform + pyramid roof. Shaft is
  // 0.85 u wide so the tower survives antialiasing as "tall".
  watchtower: [
    { geometry: 'box', args: [0.85, 2.5, 0.85], position: [0, 1.25, 0], color: WOOD },
    { geometry: 'box', args: [1.15, 0.3, 1.15], position: [0, 2.65, 0], color: WOOD_MID },
    { geometry: 'cone', args: [0.75, 0.75, 4], position: [0, 3.2, 0], rotation: [0, Math.PI / 4, 0], color: WOOD_DARK },
  ],
  // Fortress: low broad stone wall + parapet slab + two corner towers.
  fortress: [
    { geometry: 'box', args: [1.5, 0.7, 1.5], position: [0, 0.35, 0], color: STONE_WARM },
    { geometry: 'box', args: [1.5, 0.2, 1.5], position: [0, 0.8, 0], color: STONE_WARM_DARK },
    { geometry: 'cylinder', args: [0.24, 0.24, 1.1, 8], position: [-0.53, 0.55, -0.53], color: STONE_WARM_DARK },
    { geometry: 'cylinder', args: [0.24, 0.24, 1.1, 8], position: [0.53, 0.55, 0.53], color: STONE_WARM_DARK },
  ],
  // Mill: round silo + cone roof. Both chunky so the round
  // silhouette reads at a glance (and in the pixel mask).
  mill: [
    { geometry: 'cylinder', args: [0.62, 0.68, 1.6, 10], position: [0, 0.8, 0], color: SILO },
    { geometry: 'cone', args: [0.78, 0.6, 10], position: [0, 1.9, 0], color: WOOD },
  ],
  // House (#69): low body + pyramid roof + front door — the pop
  // building. Deliberately short and wide so it reads as a
  // dwelling, never as a tower.
  house: [
    { geometry: 'box', args: [1.1, 0.8, 1.1], position: [0, 0.4, 0], color: WOOD },
    { geometry: 'cone', args: [0.8, 0.55, 4], position: [0, 1.07, 0], rotation: [0, Math.PI / 4, 0], color: WOOD_DARK },
    { geometry: 'box', args: [0.3, 0.44, 0.08], position: [0, 0.22, 0.56], color: GATE },
  ],
}

/** Silhouette parts for a building type (2–4 primitives; towncenter is the detailed #93 recipe). */
export function buildingParts(type: BuildingTypeValue): SilhouettePart[] {
  return SILHOUETTES[type]
}