// ============================================================
// Three.js RTS Game — Building silhouette tests (#23)
// Pure-logic contract for the per-type silhouettes: simple
// types compose 2–4 primitives each, all types structurally
// distinct, parts inside the gameplay footprint (1.5×1.5,
// overhang tolerance) and below the height cap. #93 turns the
// towncenter into the first detailed recipe (gable roof,
// faction flag, arched entrance) and #95 the bow caserne into
// the archery-range recipe (target wall, bow rack, roof cupola)
// — both covered below. No DOM/three needed.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  buildingParts,
  type SilhouettePart,
} from '../src/systems/BuildingSilhouettes'
import type { BuildingTypeValue } from '../src/types'

const TYPES: BuildingTypeValue[] = [
  'towncenter',
  'barracks',
  'bow_caserne',
  'mine_fortress',
  'watchtower',
  'fortress',
  'mill',
  'house',
]

// Gameplay footprint stays 1.5×1.5 for all types (placement and
// pathfinding are untouched by #23) — silhouettes may overhang
// slightly, but stay within the tolerance below.
const FOOTPRINT_HALF = 0.75
const OVERHANG_TOL = 0.15
const TOP_CAP = 3.6

/** Leading dimension args only (segment counts/flags are not sizes). */
function dimsOf(p: SilhouettePart): number[] {
  const raw = p.geometry === 'cone' ? p.args.slice(0, 2) : p.args.slice(0, 3)
  return raw.filter((v): v is number => typeof v === 'number')
}

function isRotated(p: SilhouettePart): boolean {
  return Array.isArray(p.rotation) && p.rotation.some((v) => v !== 0)
}

/** Conservative half extent along Y for a part. */
function halfExtentY(p: SilhouettePart): number {
  const dims = dimsOf(p)
  if (isRotated(p)) return Math.max(...dims) / 2
  if (p.geometry === 'cylinder') return dims[2] / 2
  return dims[1] / 2 // box height / cone height
}

/** Half extent along X (unrotated parts are axis-exact). */
function halfExtentX(p: SilhouettePart): number {
  const dims = dimsOf(p)
  if (isRotated(p)) return Math.max(...dims) / 2
  if (p.geometry === 'cone') return dims[0] / 2
  if (p.geometry === 'cylinder') return Math.max(dims[0], dims[1]) / 2
  return dims[0] / 2 // box width
}

/** Half extent along Z (unrotated parts are axis-exact). */
function halfExtentZ(p: SilhouettePart): number {
  const dims = dimsOf(p)
  if (isRotated(p)) return Math.max(...dims) / 2
  if (p.geometry === 'cone') return dims[0] / 2
  if (p.geometry === 'cylinder') return Math.max(dims[0], dims[1]) / 2
  return dims[2] / 2 // box depth
}

function signature(p: SilhouettePart): string {
  return JSON.stringify([p.geometry, p.args, p.position, p.rotation ?? null, p.color, p.tint ?? null])
}

// #93/#95: towncenter and bow_caserne are detailed recipes; every
// other type stays within the original 2–4 primitive cap.
const DETAILED_TYPES: BuildingTypeValue[] = ['towncenter', 'bow_caserne']
const SIMPLE_TYPES: BuildingTypeValue[] = TYPES.filter((t) => !DETAILED_TYPES.includes(t))

describe('building silhouettes (#23)', () => {
  it('simple building types stay within 2–4 primitives (no mesh explosion)', () => {
    for (const t of SIMPLE_TYPES) {
      const parts = buildingParts(t)
      expect(parts.length, t).toBeGreaterThanOrEqual(2)
      expect(parts.length, t).toBeLessThanOrEqual(4)
    }
  })

  it('towncenter is the detailed #93 recipe within a sane mesh budget', () => {
    const parts = buildingParts('towncenter')
    expect(parts.length).toBeGreaterThanOrEqual(5)
    expect(parts.length).toBeLessThanOrEqual(12)
  })

  it('all 7 silhouettes are structurally distinct', () => {
    const sigs = new Set<string>()
    for (const t of TYPES) {
      for (const p of buildingParts(t)) sigs.add(signature(p))
      // At least one part per type must be unique across all types.
      const own = buildingParts(t).map(signature)
      const others = TYPES.filter((o) => o !== t).flatMap((o) => buildingParts(o).map(signature))
      expect(own.some((s) => !others.includes(s)), t).toBe(true)
    }
    // Total: 7 types must not collapse into fewer distinct part mixes.
    const mixes = new Set(TYPES.map((t) => buildingParts(t).map(signature).join('|')))
    expect(mixes.size).toBe(TYPES.length)
  })

  it('parts stay within the footprint (+tolerance) and below the height cap', () => {
    for (const t of TYPES) {
      for (const p of buildingParts(t)) {
        const [x, y, z] = p.position
        expect(y, `${t} below ground`).toBeGreaterThanOrEqual(-0.01)
        expect(Math.abs(x) + halfExtentX(p), `${t} x overhang`).toBeLessThanOrEqual(FOOTPRINT_HALF + OVERHANG_TOL)
        expect(Math.abs(z) + halfExtentZ(p), `${t} z overhang`).toBeLessThanOrEqual(FOOTPRINT_HALF + OVERHANG_TOL)
        expect(y + halfExtentY(p), `${t} too tall`).toBeLessThanOrEqual(TOP_CAP)
      }
    }
  })

  it('every part carries a valid hex colour and geometry args', () => {
    for (const t of TYPES) {
      for (const p of buildingParts(t)) {
        expect(p.color, t).toMatch(/^#[0-9A-Fa-f]{6}$/)
        expect(p.args.length, t).toBeGreaterThanOrEqual(3)
        expect(['box', 'cylinder', 'cone']).toContain(p.geometry)
        expect(p.position).toHaveLength(3)
      }
    }
  })

  it('silhouettes differ in overall height (tall vs. low readable at a glance)', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    const tops = TYPES.map(topOf)
    // There must be a clearly tall and a clearly low type (e2e pixel mask
    // relies on this spread); watchtower/TC tall, barracks/fortress low.
    expect(Math.max(...tops) / Math.min(...tops)).toBeGreaterThanOrEqual(2)
  })
  // #94: the barracks is no longer a flat block — its old gate slab
  // and arch sat INSIDE the body (z 0.63–0.73 vs. the hall face at
  // 0.75) and never rendered. The detail recipe adds a pyramid roof,
  // a protruding entrance door and a sandbag pile at the gate.
  it('barracks detail recipe: roof + protruding gate + sandbags (#94)', () => {
    const parts = buildingParts('barracks')
    expect(parts).toHaveLength(4)

    // Pyramid roof: cone with 4 radial segments whose base square
    // exactly covers the 1.5×1.5 hall (half-side = r·√2/2 ≈ 0.75).
    const roof = parts.find((p) => p.geometry === 'cone')
    expect(roof, 'barracks roof').toBeDefined()
    expect(roof!.args[2]).toBe(4)
    expect((roof!.args[0] as number) * Math.SQRT1_2).toBeCloseTo(0.75, 1)

    // Entrance door: dark gate colour, protruding past the hall face
    // (z = 0.75) so it renders instead of hiding inside the body.
    const door = parts.find((p) => p.geometry === 'box' && p.color === '#3E2723')
    expect(door, 'barracks door').toBeDefined()
    const doorFront = door!.position[2] + dimsOf(door!)[2] / 2
    expect(doorFront).toBeGreaterThan(0.75)

    // Sandbag pile beside the gate: burlap tan, at the entrance
    // (+z), right of the door, also protruding past the hall face.
    const sandbags = parts.find((p) => p.geometry === 'box' && p.color === '#C19A6B')
    expect(sandbags, 'barracks sandbags').toBeDefined()
    expect(sandbags!.position[2]).toBeGreaterThan(0.5) // at the entrance
    expect(sandbags!.position[0]).toBeGreaterThan(0) // right of the door
    const sandbagFront = sandbags!.position[2] + dimsOf(sandbags!)[2] / 2
    expect(sandbagFront).toBeGreaterThan(0.75)
    // The pile must not intersect the door slab.
    const doorRight = door!.position[0] + dimsOf(door!)[0] / 2
    const sandbagLeft = sandbags!.position[0] - dimsOf(sandbags!)[0] / 2
    expect(sandbagLeft).toBeGreaterThan(doorRight)

    // Still the low building: the conservative top bound stays ≤ 1.5 u,
    // keeping barracks in the low tier of the #23 height-spread contract.
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    expect(topOf('barracks')).toBeLessThanOrEqual(1.5)
  })
})


describe('towncenter detail recipe (#93)', () => {
  const parts = buildingParts('towncenter')
  const by = (pred: (p: SilhouettePart) => boolean) => parts.filter(pred)

  it('keeps the familiar #23 body mass', () => {
    expect(parts[0]).toMatchObject({
      geometry: 'box',
      args: [1.4, 1.6, 1.4],
      position: [0, 0.8, 0],
      color: '#8B4513',
    })
  })

  it('has a gable roof: two mirrored slope slabs + a ridge beam', () => {
    const slopes = by((p) => p.geometry === 'box' && p.rotation !== undefined && Math.abs(p.rotation[0]) > 0.5)
    expect(slopes).toHaveLength(2)
    const [a, b] = slopes
    expect(a.args).toEqual(b.args)
    expect(a.rotation![0]).toBeCloseTo(-b.rotation![0], 6) // mirrored pitch
    expect(a.position[2]).toBeCloseTo(-b.position[2], 6) // mirrored eaves
    expect(a.position[1]).toBe(b.position[1])
    // Ridge beam: unrotated, z-centred, above the slope centres, slim.
    const ridge = by((p) => p.geometry === 'box' && p.rotation === undefined && Math.abs(p.position[2]) < 0.12 && p.position[1] > 2.5 && (p.args[0] as number) > 1)
    expect(ridge).toHaveLength(1)
    expect(ridge[0].args[2]).toBeLessThanOrEqual(0.3)
  })

  it('has a flag pole with a faction-tinted flag', () => {
    const pole = by((p) => p.geometry === 'cylinder' && Math.max(p.args[0] as number, p.args[1] as number) <= 0.06 && p.position[1] > 2.9)
    expect(pole).toHaveLength(1)
    expect(pole[0].position[0]).toBe(0) // centred on the ridge
    const flag = by((p) => p.tint === 'faction')
    expect(flag).toHaveLength(1)
    expect(flag[0].geometry).toBe('box')
    expect(flag[0].args[2]).toBeLessThanOrEqual(0.05) // thin cloth
    expect(flag[0].position[1]).toBeGreaterThan(pole[0].position[1]) // hangs from the pole
    expect(Math.abs(flag[0].position[0])).toBeGreaterThan(0.05) // off to one side
  })

  it('has an arched entrance on the +z face', () => {
    const arch = by((p) => p.geometry === 'cylinder' && p.args[7] === Math.PI)
    expect(arch).toHaveLength(1)
    expect(arch[0].args[6]).toBeCloseTo(Math.PI / 2, 6) // thetaStart: bulges up after Rx(π/2)
    expect(arch[0].rotation![0]).toBeCloseTo(Math.PI / 2, 6)
    expect(arch[0].position[2]).toBeGreaterThan(0.5) // front face
    const door = by((p) => p.geometry === 'box' && p.position[2] > 0.5 && p.position[1] < 0.5)
    expect(door).toHaveLength(1)
    // The arch springs exactly from the door top.
    expect(door[0].position[1] + (door[0].args[1] as number) / 2).toBeCloseTo(arch[0].position[1], 6)
  })
})

// #95: the bow caserne was a plain block + cone — the bow theme was
// invisible. The detailed recipe adds the three issue identifiers:
// shooting-range target wall (Zielwand), bow rack (Bogenständer) and
// roof cupola (Dachreiter). The pyramid roofline, the footprint
// contract and the faction tint mechanism (#93 pattern) stay intact.
describe('bow caserne detail recipe (#95)', () => {
  const parts = buildingParts('bow_caserne')
  const by = (pred: (p: SilhouettePart) => boolean) => parts.filter(pred)

  it('stays within a sane mesh budget for a detailed recipe', () => {
    expect(parts.length).toBeGreaterThanOrEqual(8)
    expect(parts.length).toBeLessThanOrEqual(12)
  })

  it('keeps the #23 body mass and the pyramid roof', () => {
    expect(parts[0]).toMatchObject({
      geometry: 'box',
      args: [1.4, 1.0, 1.4],
      position: [0, 0.5, 0],
      color: '#8B4513',
    })
    const roof = parts.find(
      (p) => p.geometry === 'cone' && (p.args[2] as number) === 4 && (p.args[0] as number) > 1,
    )
    expect(roof, 'bow caserne roof').toBeDefined()
    // Base square covers the 1.4-wide hall (half-side r·√2/2 ≥ 0.7).
    expect((roof!.args[0] as number) * Math.SQRT1_2).toBeGreaterThanOrEqual(0.7)
  })

  it('has a roof cupola (Dachreiter) above the roofline', () => {
    const lantern = by(
      (p) => p.geometry === 'box' && p.position[1] > 1.4 && Math.abs(p.position[0]) < 0.1 && Math.abs(p.position[2]) < 0.1,
    )
    expect(lantern).toHaveLength(1)
    expect(lantern[0].position[0]).toBe(0) // centred on the ridge
    const cap = by((p) => p.geometry === 'cone' && p.position[1] > lantern[0].position[1])
    expect(cap).toHaveLength(1) // its own pyramid cap
  })

  it('has a shooting-range target wall (Zielwand) on the +z face', () => {
    const board = by(
      (p) => p.geometry === 'box' && p.position[2] > 0.7 && p.color === '#5C3317' && (p.args[2] as number) <= 0.12,
    )
    expect(board, 'target backboard').toHaveLength(1)
    const face = by((p) => p.geometry === 'box' && p.color === '#C19A6B' && p.position[2] > 0.7)
    expect(face, 'straw target face').toHaveLength(1)
    // The face protrudes past the backboard towards the camera.
    expect(face[0].position[2] + (face[0].args[2] as number) / 2).toBeGreaterThan(
      board[0].position[2] + (board[0].args[2] as number) / 2,
    )
    // Faction-tinted bullseye: exactly one faction part, in front of the face.
    const bulls = by((p) => p.tint === 'faction')
    expect(bulls).toHaveLength(1)
    expect(bulls[0].position[2]).toBeGreaterThan(face[0].position[2])
  })

  it('has a bow rack (Bogenständer) on the +x flank', () => {
    const panel = by(
      (p) => p.geometry === 'box' && p.position[0] > 0.7 && (p.args[0] as number) <= 0.12 && (p.args[1] as number) > 0.5,
    )
    expect(panel, 'rack panel').toHaveLength(1)
    const crossbar = by(
      (p) => p.geometry === 'box' && p.position[0] > 0.7 && p.position[1] > 0.55 && (p.args[1] as number) <= 0.1,
    )
    expect(crossbar, 'rack crossbar').toHaveLength(1)
    const bows = by((p) => p.geometry === 'cylinder' && p.position[0] > 0.75 && (p.args[0] as number) <= 0.05)
    expect(bows, 'stored bows').toHaveLength(2)
    // Bows hang below the crossbar, mirrored around the rack centre.
    for (const b of bows) {
      expect(b.position[1] + (b.args[2] as number) / 2).toBeLessThanOrEqual(crossbar[0].position[1])
    }
    expect(bows[0].position[2]).toBeCloseTo(-bows[1].position[2], 6)
  })

  it('keeps the mid-tier roofline of the #23 height spread', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    // Above the barracks/fortress low tier, clearly below the
    // watchtower/towncenter tall tier.
    expect(topOf('bow_caserne')).toBeGreaterThan(topOf('barracks'))
    expect(topOf('bow_caserne')).toBeLessThanOrEqual(2.2)
    expect(topOf('bow_caserne')).toBeLessThan(topOf('watchtower'))
  })
})
