// ============================================================
// Three.js RTS Game — Building silhouette definitions (#23)
// Pure data: every building type is composed of 2–4 standard
// primitives (box/cylinder/cone) so all 8 types read as clearly
// different shapes at a glance. No three.js imports here —
// BuildingEntity maps the parts onto meshes, which keeps the
// definitions unit-testable without a DOM/WebGL context.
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

/**
 * Silhouette recipe per building type. Every entry uses 2–4
 * primitives; heights span ~0.85 (barracks) to ~3.5 (watchtower)
 * so tall vs. low is readable from the default camera.
 *
 * Sizing rule (e2e building-silhouettes measures the rendered
 * warm-pixel mask): every part that carries height must be
 * chunky enough to survive antialiasing at ~6 px/unit — slim
 * parts (< ~0.4 u wide) fade into the grass colour and the
 * silhouette stops reading as tall. Roofs/shafts therefore run
 * ≥ 0.5 u across; detail props stay decorative.
 */
const SILHOUETTES: Record<BuildingTypeValue, SilhouettePart[]> = {
  // Keep: big lower block + chunky upper keep + pyramid roof.
  towncenter: [
    { geometry: 'box', args: [1.4, 1.6, 1.4], position: [0, 0.8, 0], color: WOOD },
    { geometry: 'box', args: [0.95, 1.4, 0.95], position: [0, 2.3, 0], color: WOOD_MID },
    { geometry: 'cone', args: [0.65, 0.6, 4], position: [0, 3.25, 0], rotation: [0, Math.PI / 4, 0], color: WOOD_DARK },
  ],
  // Barracks: low wide block + dark gate + half-cylinder gate arch.
  barracks: [
    { geometry: 'box', args: [1.5, 0.7, 1.5], position: [0, 0.35, 0], color: WOOD },
    { geometry: 'box', args: [0.6, 0.5, 0.1], position: [0, 0.25, 0.68], color: GATE },
    {
      geometry: 'cylinder',
      args: [0.26, 0.26, 0.12, 12, 1, false, 0, Math.PI],
      position: [0, 0.5, 0.66],
      rotation: [Math.PI / 2, 0, 0],
      color: WOOD_DARK,
    },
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

/** Silhouette parts for a building type (2–4 primitives). */
export function buildingParts(type: BuildingTypeValue): SilhouettePart[] {
  return SILHOUETTES[type]
}