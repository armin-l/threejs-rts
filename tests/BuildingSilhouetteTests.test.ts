// ============================================================
// Three.js RTS Game — Building silhouette tests (#23)
// Pure-logic contract for the per-type silhouettes: simple
// types compose 2–4 primitives each, all types structurally
// distinct, parts inside the gameplay footprint (1.5×1.5,
// overhang tolerance) and below the height cap. #93 turns the
// towncenter into the first detailed recipe (gable roof,
// faction flag, arched entrance), #95 the bow caserne into the
// archery-range recipe (target wall, bow rack, roof cupola),
// #96 the mine fortress into the mining recipe (arched portal,
// ore cart, smoke plume), #97 the watchtower into the watch recipe
// (flared base, battlement platform, ladder, lantern), #98 the
// fortress into the castle recipe (wall ring, corner towers, gate
// passage), #99 the mill into the mill recipe (sail assembly, sack
// pile) and #100 the house into the dwelling recipe (gable roof,
// chimney, door + windows) — all covered below. No DOM/three needed.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  buildingParts,
  buildingSeed,
  BUILDING_VARIANT_JITTER,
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

// #93/#95/#96/#97/#98/#99/#100: towncenter, bow_caserne, mine_fortress,
// watchtower, fortress, mill and house are detailed recipes; every
// other type stays within the original 2–4 primitive cap.
const DETAILED_TYPES: BuildingTypeValue[] = ['towncenter', 'bow_caserne', 'mine_fortress', 'watchtower', 'fortress', 'mill', 'house']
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

// #96: the mine fortress was a block + corner chimney + roof crate —
// the mining theme was invisible and the model read as a dwelling.
// The detailed recipe adds the three issue identifiers: arched mine
// portal (Bogen-Eingang), mine cart with an ore load (Grubenkarre)
// and a smoke plume (Rauch) above the chimney. The #23 body mass,
// the corner chimney and the footprint/height contracts stay intact.
describe('mine fortress detail recipe (#96)', () => {
  const parts = buildingParts('mine_fortress')
  const by = (pred: (p: SilhouettePart) => boolean) => parts.filter(pred)

  it('stays within a sane mesh budget for a detailed recipe', () => {
    expect(parts.length).toBeGreaterThanOrEqual(12)
    expect(parts.length).toBeLessThanOrEqual(14)
  })

  it('keeps the #23 body mass and the corner chimney', () => {
    expect(parts[0]).toMatchObject({
      geometry: 'box',
      args: [1.5, 1.1, 1.5],
      position: [0, 0.55, 0],
      color: '#8B4513',
    })
    const chimney = by(
      (p) => p.geometry === 'cylinder' && p.position[1] > 1.5 && (p.args[2] as number) >= 1,
    )
    expect(chimney, 'corner chimney').toHaveLength(1)
    expect(chimney[0].args[1]).toBeCloseTo(0.32, 6) // wider base taper
    // Warm apex stays at the old 2.2 u chimney top — the e2e
    // warm-pixel mask height (and the #23 spread) is unchanged.
    expect(chimney[0].position[1] + (chimney[0].args[2] as number) / 2).toBeCloseTo(2.2, 6)
  })

  it('has an arched mine portal (Bogen-Eingang) on the +z face', () => {
    const arch = by((p) => p.geometry === 'cylinder' && p.args[7] === Math.PI)
    expect(arch).toHaveLength(1)
    expect(arch[0].args[6]).toBeCloseTo(Math.PI / 2, 6) // thetaStart: bulges up after Rx(π/2)
    expect(arch[0].rotation![0]).toBeCloseTo(Math.PI / 2, 6)
    expect(arch[0].position[2]).toBeGreaterThan(0.5) // front face ("toward the mine")
    // Dark mouth slab: gate colour, low, protruding past the body
    // face (z = 0.75) so it renders instead of hiding inside.
    const mouth = by(
      (p) => p.geometry === 'box' && p.color === '#3E2723' && p.position[2] > 0.5 && p.position[1] < 0.5,
    )
    expect(mouth, 'portal mouth').toHaveLength(1)
    expect(mouth[0].position[2] + (mouth[0].args[2] as number) / 2).toBeGreaterThan(0.75)
    // The arch springs exactly from the mouth top and covers its width.
    expect(mouth[0].position[1] + (mouth[0].args[1] as number) / 2).toBeCloseTo(arch[0].position[1], 6)
    expect(arch[0].args[0] as number).toBeGreaterThan((mouth[0].args[0] as number) / 2)
  })

  it('has a mine cart (Grubenkarre) with an ore load at the front', () => {
    // Rail bed: dark wood slab on the plinth top (y ≥ 0.11), front.
    const rails = by(
      (p) => p.geometry === 'box' && p.color === '#5C3317' && p.position[1] >= 0.1 && p.position[1] <= 0.2 && p.position[2] > 0.5,
    )
    expect(rails, 'rail bed').toHaveLength(1)
    // Cart body: crate-toned box riding on the wheels.
    const cart = by(
      (p) => p.geometry === 'box' && p.color === '#7A5230' && p.position[2] > 0.5 && p.position[1] < 0.6,
    )
    expect(cart, 'cart body').toHaveLength(1)
    expect(cart[0].position[1] - (cart[0].args[1] as number) / 2).toBeGreaterThan(
      rails[0].position[1] + (rails[0].args[1] as number) / 2,
    )
    // Two wheels: small rotated cylinders (axle along z) between the
    // rail bed and the cart body, mirrored around the cart centre.
    const wheels = by(
      (p) => p.geometry === 'cylinder' && p.rotation !== undefined && (p.args[0] as number) <= 0.1 && p.position[1] < 0.35,
    )
    expect(wheels, 'cart wheels').toHaveLength(2)
    expect(wheels[0].position[0] + wheels[1].position[0]).toBeCloseTo(2 * cart[0].position[0], 6)
    for (const w of wheels) {
      expect(w.position[1]).toBeGreaterThan(rails[0].position[1])
      expect(w.position[1]).toBeLessThan(cart[0].position[1])
    }
    // Ore chunk (Grube): stone-dark box resting exactly on the cart top.
    const ore = by(
      (p) => p.geometry === 'box' && p.color === '#8D776E' && p.position[2] > 0.5,
    )
    expect(ore, 'ore load').toHaveLength(1)
    expect(ore[0].position[1] - (ore[0].args[1] as number) / 2).toBeCloseTo(
      cart[0].position[1] + (cart[0].args[1] as number) / 2, 6,
    )
  })

  it('hints smoke (Rauch) above the chimney in cool grey', () => {
    const isGrey = (p: SilhouettePart) => {
      const r = parseInt(p.color.slice(1, 3), 16)
      const g = parseInt(p.color.slice(3, 5), 16)
      const b = parseInt(p.color.slice(5, 7), 16)
      return r === g && g === b
    }
    const puffs = by((p) => p.geometry === 'box' && isGrey(p) && p.position[1] > 2.2)
    expect(puffs, 'smoke puffs').toHaveLength(2)
    // Rising from the chimney corner: the first puff overlaps the
    // chimney top (2.2) so the plume reads connected.
    for (const s of puffs) {
      expect(Math.abs(s.position[0] - 0.45)).toBeLessThan(0.2)
      expect(Math.abs(s.position[2] + 0.45)).toBeLessThan(0.2)
    }
    const lowest = Math.min(...puffs.map((p) => p.position[1] - (p.args[1] as number) / 2))
    expect(lowest).toBeLessThanOrEqual(2.2)
  })

  it('has a faction banner on the +z wall and an ore depot crate on the roof', () => {
    // Faction banner (#93 tint pattern): thin cloth on the +z wall.
    const banner = by((p) => p.tint === 'faction')
    expect(banner, 'faction banner').toHaveLength(1)
    expect(banner[0].geometry).toBe('box')
    expect(banner[0].args[2]).toBeLessThanOrEqual(0.05)
    expect(banner[0].position[2]).toBeGreaterThan(0.7)
    expect(banner[0].position[2] + (banner[0].args[2] as number) / 2).toBeGreaterThan(0.75)
    // Ore depot crate: crate-toned box resting on the roof slab top.
    const depot = by(
      (p) => p.geometry === 'box' && p.color === '#7A5230' && p.position[1] > 1.1,
    )
    expect(depot, 'roof depot crate').toHaveLength(1)
    expect(depot[0].position[1] - (depot[0].args[1] as number) / 2).toBeCloseTo(1.22, 6)
  })

  it('keeps the mid-tier height of the #23 spread (conservative top ≤ 2.7)', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    // Above the barracks/fortress low tier, clearly below the
    // watchtower/towncenter tall tier (the smoke plume stays low).
    expect(topOf('mine_fortress')).toBeGreaterThan(topOf('barracks'))
    expect(topOf('mine_fortress')).toBeLessThanOrEqual(2.7)
    expect(topOf('mine_fortress')).toBeLessThan(topOf('watchtower'))
  })
})

// #97: the watchtower was a shaft + platform slab + closed pyramid
// roof — a bare pole without any of the issue identifiers. The
// detailed recipe adds them: a visibly flared base tier (Breiter
// Sockel), an open battlement platform with merlons (Zinnen), a
// ladder on the +z face (Leiter) and a warm lantern (Laterne) on
// the front-right corner post. The 0.85 u shaft mass, the footprint
// contract and the tall tier of the #23 height spread stay intact.
describe('watchtower detail recipe (#97)', () => {
  const parts = buildingParts('watchtower')
  const by = (pred: (p: SilhouettePart) => boolean) => parts.filter(pred)
  const isWarm = (p: SilhouettePart) => {
    const r = parseInt(p.color.slice(1, 3), 16)
    const g = parseInt(p.color.slice(3, 5), 16)
    const b = parseInt(p.color.slice(5, 7), 16)
    return r > g + 8 && g >= b && r - b > 25 // e2e warm-pixel mask
  }

  it('stays within a sane mesh budget for a detailed recipe', () => {
    expect(parts.length).toBeGreaterThanOrEqual(16)
    expect(parts.length).toBeLessThanOrEqual(19)
  })

  it('keeps the #23 shaft mass and stands on a visibly flared base', () => {
    // Shaft: the familiar 0.85 u-wide wood mass — the tall read.
    const shaft = by(
      (p) => p.geometry === 'box' && (p.args[0] as number) === 0.85 && (p.args[2] as number) === 0.85,
    )
    expect(shaft, 'shaft').toHaveLength(1)
    // Base tier: wider than the shaft (the flare must read), dark
    // wood, sitting on the ground around the shaft.
    const base = by(
      (p) => p.geometry === 'box' && (p.args[0] as number) > 1.2 && p.position[1] < 0.5,
    )
    expect(base, 'flared base tier').toHaveLength(1)
    expect(base[0].color).toBe('#5C3317')
    expect(base[0].position[1] - (base[0].args[1] as number) / 2).toBeCloseTo(0, 6)
    expect(base[0].args[0] as number).toBeGreaterThan(shaft[0].args[0] as number)
  })

  it('has an open battlement platform (Zinnen) ringing the deck', () => {
    // Watch deck: the wide slab above the shaft.
    const deck = by(
      (p) => p.geometry === 'box' && (p.args[0] as number) === 1.3 && (p.args[2] as number) === 1.3 && (p.args[1] as number) <= 0.2,
    )
    expect(deck, 'watch deck').toHaveLength(1)
    const deckTop = deck[0].position[1] + (deck[0].args[1] as number) / 2
    // Merlons: eight dark-wood boxes ringing the deck top — four
    // chunky corner posts + four mid-edge merlons. Every merlon
    // rests exactly on the deck slab (no floating, no flush hiding).
    const merlons = by(
      (p) => p.geometry === 'box' && p.color === '#5C3317' && p.position[1] > deckTop && Math.max(p.args[0] as number, p.args[2] as number) <= 0.3,
    )
    expect(merlons, 'merlons').toHaveLength(8)
    for (const m of merlons) {
      expect(m.position[1] - (m.args[1] as number) / 2).toBeCloseTo(deckTop, 6)
    }
    const corners = merlons.filter((m) => Math.abs(m.position[0]) > 0.4 && Math.abs(m.position[2]) > 0.4)
    expect(corners, 'corner posts').toHaveLength(4)
    // Corner posts chunkier than the mid-edge merlons (the crenellation
    // rhythm reads from the side).
    for (const c of corners) {
      const sides = merlons.filter((m) => !corners.includes(m))
      for (const s of sides) {
        expect(c.args[1] as number).toBeGreaterThan(s.args[1] as number)
      }
    }
  })

  it('has a ladder (Leiter) on the +z face, proud of the shaft wall', () => {
    const shaftFace = 0.425 // 0.85/2
    // Rails: slim dark-wood posts past the shaft face, spanning from
    // the base tier top up to the deck underside.
    const rails = by(
      (p) => p.geometry === 'box' && p.color === '#5C3317' && p.position[2] > shaftFace && (p.args[0] as number) <= 0.1 && (p.args[1] as number) > 1.5,
    )
    expect(rails, 'ladder rails').toHaveLength(2)
    expect(rails[0].position[0] + rails[1].position[0]).toBeCloseTo(0, 6) // mirrored
    const deck = by(
      (p) => p.geometry === 'box' && (p.args[0] as number) === 1.3 && (p.args[1] as number) <= 0.2,
    )
    const base = by((p) => p.geometry === 'box' && (p.args[0] as number) > 1.2 && p.position[1] < 0.5)
    for (const r of rails) {
      expect(r.position[1] - (r.args[1] as number) / 2).toBeCloseTo(
        base[0].position[1] + (base[0].args[1] as number) / 2, 6,
      ) // foot on the base tier
      expect(r.position[1] + (r.args[1] as number) / 2).toBeCloseTo(
        deck[0].position[1] - (deck[0].args[1] as number) / 2, 6,
      ) // head under the deck
    }
    // Rungs: burlap slabs spanning the rails at the same z, stacked
    // between the rail ends.
    const rungs = by(
      (p) => p.geometry === 'box' && p.color === '#C19A6B' && (p.args[1] as number) <= 0.1,
    )
    expect(rungs, 'ladder rungs').toHaveLength(3)
    for (const g of rungs) {
      expect(g.position[2]).toBeCloseTo(rails[0].position[2], 6)
      expect(g.args[0] as number).toBeGreaterThan(Math.abs(rails[0].position[0]) * 2)
    }
    const ys = rungs.map((g) => g.position[1]).sort((a, b) => a - b)
    const railBottom = rails[0].position[1] - (rails[0].args[1] as number) / 2
    const railTop = rails[0].position[1] + (rails[0].args[1] as number) / 2
    expect(ys[0]).toBeGreaterThan(railBottom)
    expect(ys[2]).toBeLessThan(railTop)
  })

  it('has a warm lantern (Laterne) on the front-right corner post', () => {
    const lamp = by((p) => p.geometry === 'box' && p.color === '#E8A33D')
    expect(lamp, 'lantern glass').toHaveLength(1)
    // Rests exactly on the front-right corner post top.
    const post = by(
      (p) => p.geometry === 'box' && p.color === '#5C3317' && Math.abs(p.position[0] - 0.5) < 0.01 && Math.abs(p.position[2] - 0.5) < 0.01 && (p.args[1] as number) > 0.3,
    )
    expect(post, 'front-right corner post').toHaveLength(1)
    expect(lamp[0].position[1] - (lamp[0].args[1] as number) / 2).toBeCloseTo(
      post[0].position[1] + (post[0].args[1] as number) / 2, 6,
    )
    expect(lamp[0].position[0]).toBeCloseTo(0.5, 6)
    expect(lamp[0].position[2]).toBeCloseTo(0.5, 6)
    // Tiny pyramid cap resting exactly on the lamp.
    const cap = by((p) => p.geometry === 'cone' && p.position[1] > lamp[0].position[1])
    expect(cap, 'lantern cap').toHaveLength(1)
    expect(cap[0].position[1] - (cap[0].args[1] as number) / 2).toBeCloseTo(
      lamp[0].position[1] + (lamp[0].args[1] as number) / 2, 6,
    )
    // The lamp glass is warm amber — inside the e2e warm-pixel mask —
    // so the rendered warm apex stays at the lamp/cap top.
    expect(isWarm(lamp[0]), 'lamp glass is warm').toBe(true)
  })

  it('keeps the tall tier of the #23 spread (conservative top ≤ 3.6)', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    // Still the tall structure next to the town centre pole; the
    // lamp cap tops out at 3.4, under the 3.6 cap.
    expect(topOf('watchtower')).toBeGreaterThan(topOf('mine_fortress'))
    expect(topOf('watchtower')).toBeGreaterThan(topOf('bow_caserne'))
    expect(topOf('watchtower')).toBeGreaterThanOrEqual(3.2)
    expect(topOf('watchtower')).toBeLessThanOrEqual(TOP_CAP)
    // The apex part (the lantern cap) is warm — the e2e pixel mask
    // measures the watchtower's height, so the tall read survives.
    const topY = topOf('watchtower')
    const apex = parts.find((p) => Math.abs(p.position[1] + halfExtentY(p) - topY) < 1e-9)
    expect(isWarm(apex!), 'warm apex').toBe(true)
  })
})

// #98: the fortress was a solid stone block + parapet slab + two bare
// corner cylinders — barely distinct from the watchtower and without
// any castle character. The detailed recipe rebuilds it as a fortress:
// an encircling wall ring (Mauerkranz) with merlons (Zinnen), two
// chunky tapered corner towers (Ecktürme) with cone caps, and a gate
// passage (Tordurchgang) on the +z face — arch over a recessed gate
// door. The open courtyard lets the faction plinth (#24) show through;
// the conservative top stays in the low tier of the #23 spread while
// the full 1.5×1.5 stone footprint reads massive.
describe('fortress detail recipe (#98)', () => {
  const parts = buildingParts('fortress')
  const by = (pred: (p: SilhouettePart) => boolean) => parts.filter(pred)
  const WALL_H = 0.7
  const WALL_T = 0.25

  it('stays within a sane mesh budget for a detailed recipe', () => {
    expect(parts.length).toBeGreaterThanOrEqual(15)
    expect(parts.length).toBeLessThanOrEqual(18)
  })

  it('has an encircling wall ring (Mauerkranz) on the footprint edge', () => {
    const walls = by(
      (p) => p.geometry === 'box' && p.color === '#A1887F' && (p.args[1] as number) === WALL_H && Math.min(p.args[0] as number, p.args[2] as number) === WALL_T,
    )
    expect(walls, 'wall segments').toHaveLength(5)
    // North wall spans the full 1.5 width at the back, standing on the ground.
    const north = walls.find((p) => p.position[2] < -0.5 && (p.args[0] as number) === 1.5)
    expect(north, 'north wall').toBeDefined()
    expect(north!.position[1] - WALL_H / 2).toBeCloseTo(0, 6)
    // Side walls close the ring, mirrored on ±x.
    const sides = walls.filter((p) => Math.abs(p.position[0]) > 0.5 && Math.abs(p.position[2]) < 0.5)
    expect(sides, 'side walls').toHaveLength(2)
    expect(sides[0].position[0] + sides[1].position[0]).toBeCloseTo(0, 6)
    // South face is split into two stubs with the gate gap in the middle.
    const south = walls.filter((p) => p.position[2] > 0.5)
    expect(south, 'south stubs').toHaveLength(2)
    const left = south.find((p) => p.position[0] < 0)!
    const right = south.find((p) => p.position[0] > 0)!
    const gap = right.position[0] - (right.args[0] as number) / 2 - (left.position[0] + (left.args[0] as number) / 2)
    expect(gap).toBeCloseTo(0.66, 6) // the Tordurchgang opening
    expect(gap).toBeGreaterThan(0.4) // chunky enough to read at ~6 px/unit
  })

  it('has two chunky corner towers (Ecktürme) with cone caps', () => {
    const towers = by(
      (p) => p.geometry === 'cylinder' && (p.args[2] as number) >= 1.2 && (p.args[1] as number) > (p.args[0] as number),
    )
    expect(towers, 'corner towers').toHaveLength(2)
    for (const t of towers) {
      // Diagonal corners (NW/SE), tapered, standing on the ground.
      expect(Math.abs(t.position[0])).toBeCloseTo(0.5, 6)
      expect(Math.abs(t.position[2])).toBeCloseTo(0.5, 6)
      expect(t.position[0] * t.position[2]).toBeGreaterThan(0)
      expect(t.position[1] - (t.args[2] as number) / 2).toBeCloseTo(0, 6)
    }
    // Cone caps rest exactly on the tower tops, overhanging the taper.
    const caps = by((p) => p.geometry === 'cone' && p.color === '#A1887F')
    expect(caps, 'tower caps').toHaveLength(2)
    for (const c of caps) {
      const tower = towers.find(
        (t) => Math.abs(t.position[0] - c.position[0]) < 1e-9 && Math.abs(t.position[2] - c.position[2]) < 1e-9,
      )
      expect(tower, 'cap sits on a tower').toBeDefined()
      expect(c.position[1] - (c.args[1] as number) / 2).toBeCloseTo(
        tower!.position[1] + (tower!.args[2] as number) / 2, 6,
      )
      expect(c.args[0] as number).toBeGreaterThan(tower!.args[0] as number)
    }
  })

  it('has a gate passage (Tordurchgang) with arch and recessed door', () => {
    // Arch: half-cylinder over the gate gap, springing from the wall top.
    const arch = by((p) => p.geometry === 'cylinder' && p.args[7] === Math.PI)
    expect(arch, 'gate arch').toHaveLength(1)
    expect(arch[0].args[6]).toBeCloseTo(Math.PI / 2, 6) // thetaStart — half disc bulges up
    expect(arch[0].rotation![0]).toBeCloseTo(Math.PI / 2, 6)
    expect(arch[0].position[2]).toBeGreaterThan(0.5) // +z face
    expect(arch[0].position[1]).toBeCloseTo(WALL_H, 6) // springs from the wall top
    // The arch radius covers the gate opening and embeds into the stubs.
    expect(arch[0].args[0] as number).toBeGreaterThan(0.33)
    // Gate door: dark slab filling the passage, recessed behind the wall face.
    const door = by((p) => p.geometry === 'box' && p.color === '#3E2723')
    expect(door, 'gate door').toHaveLength(1)
    expect(door[0].args[0] as number).toBeCloseTo(0.66, 6) // spans the opening
    const doorFront = door[0].position[2] + (door[0].args[2] as number) / 2
    expect(doorFront).toBeLessThan(0.75) // recessed into the passage
    expect(doorFront).toBeGreaterThan(0.5) // inside the wall band, visible through the gap
    expect(door[0].position[1] - (door[0].args[1] as number) / 2).toBeCloseTo(0, 6)
  })

  it('rings the wall top with merlons (Zinnen), clear of towers and gate', () => {
    const merlons = by(
      (p) => p.geometry === 'box' && p.color === '#8D776E' && Math.abs(p.position[1] - (p.args[1] as number) / 2 - WALL_H) < 1e-6,
    )
    expect(merlons.length).toBeGreaterThanOrEqual(4)
    const towers = by((p) => p.geometry === 'cylinder' && (p.args[2] as number) >= 1.2)
    for (const m of merlons) {
      // No merlon buried inside a tower drum.
      for (const t of towers) {
        expect(Math.hypot(m.position[0] - t.position[0], m.position[2] - t.position[2])).toBeGreaterThan(0.34)
      }
      // South face: only the west stub carries a merlon (the gate
      // passage owns the middle of the +z face).
      if (m.position[2] > 0.5) expect(m.position[0]).toBeLessThan(0)
    }
  })

  it('keeps the massive low tier of the #23 spread', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    // Low tier: above the barracks roofline, under mine fortress and
    // watchtower — the mass reads through the full 1.5×1.5 stone
    // footprint, not through height.
    expect(topOf('fortress')).toBeGreaterThan(topOf('barracks'))
    expect(topOf('fortress')).toBeLessThanOrEqual(1.8)
    expect(topOf('fortress')).toBeLessThan(topOf('mine_fortress'))
    expect(topOf('fortress')).toBeLessThan(topOf('watchtower'))
  })
})

// ------------------------------------------------------------
// Mill detail recipe (#99): the familiar round silo body and cone
// roof stay, and the two issue identifiers land: a windmill sail
// assembly (Flügelwerk — axle, hub cap, four + cross sails) on the
// +z Stirnseite and a grain-sack pile (Sakkostapel) at the foot on
// the plinth top, plus an entrance door and a faction banner. The
// footprint contract and the mid tier of the #23 height spread stay
// intact. Sail rotation is deliberately static (render-only
// animation is out of scope for the pure-data recipe schema).
// ------------------------------------------------------------
describe('mill detail recipe (#99)', () => {
  const parts = buildingParts('mill')
  const by = (pred: (p: SilhouettePart) => boolean) => parts.filter(pred)
  const SILO_BODY = '#C19A6B'
  const SAIL = '#5C3317' // WOOD_DARK
  const SACK = '#9C7B4F'
  const HUB_Y = 1.5 // axle/sail hub height
  const SAIL_Z = 0.7 // sail plane, proud of the round body face (~0.62)

  it('stays within the detailed-recipe mesh budget', () => {
    expect(parts.length).toBeGreaterThanOrEqual(12)
    expect(parts.length).toBeLessThanOrEqual(14)
  })

  it('keeps the familiar #23 silo body and cone roof', () => {
    const body = parts.find((p) => p.geometry === 'cylinder' && p.color === SILO_BODY)
    expect(body).toBeDefined()
    expect(body!.args.slice(0, 3)).toEqual([0.62, 0.68, 1.6])
    expect(body!.position).toEqual([0, 0.8, 0])
    const roof = parts.find((p) => p.geometry === 'cone' && p.color === '#8B4513')
    expect(roof).toBeDefined()
    expect(roof!.position).toEqual([0, 1.9, 0])
    expect(roof!.position[1] + (roof!.args[1] as number) / 2).toBeCloseTo(2.2, 6)
  })

  it('has a windmill sail assembly (Flügelwerk) on the +z face', () => {
    // Axle: stubby cylinder pointing out of the +z face at hub height.
    const axle = by(
      (p) => p.geometry === 'cylinder' && p.color === SAIL && isRotated(p) && p.position[2] > 0.5 && p.position[2] < 0.75,
    )
    expect(axle, 'axle').toHaveLength(1)
    expect(axle[0].position[1]).toBeCloseTo(HUB_Y, 6)
    // Hub cap: disc in FRONT of the sail plane, holding the roots.
    const cap = by((p) => p.geometry === 'cylinder' && p.color === SAIL && isRotated(p) && p.position[2] > 0.75)
    expect(cap, 'hub cap').toHaveLength(1)
    expect(cap[0].position[1]).toBeCloseTo(HUB_Y, 6)
    expect(cap[0].position[2]).toBeGreaterThan(SAIL_Z + 0.05)
    // Sails: four chunky unrotated blades, coplanar, proud of the wall.
    const sails = by((p) => p.geometry === 'box' && p.color === SAIL)
    expect(sails, 'sails').toHaveLength(4)
    for (const s of sails) {
      expect(s.rotation, 'unrotated — keeps the #23 extent bound honest').toBeUndefined()
      expect(s.position[2]).toBeCloseTo(SAIL_Z, 6)
      expect(s.position[2] - (s.args[2] as number) / 2).toBeGreaterThan(0.62) // proud of the body face
      const long = Math.max(s.args[0] as number, s.args[1] as number)
      expect(long).toBeGreaterThanOrEqual(0.8) // survives the ~6 px/unit mask
      expect(Math.min(s.args[0] as number, s.args[1] as number)).toBeLessThanOrEqual(0.2) // chunky blade
    }
    // + cross: two vertical + two horizontal, symmetric about the hub.
    const vertical = sails.filter((s) => (s.args[1] as number) > (s.args[0] as number))
    const horizontal = sails.filter((s) => (s.args[0] as number) > (s.args[1] as number))
    expect(vertical, 'vertical sails').toHaveLength(2)
    expect(horizontal, 'horizontal sails').toHaveLength(2)
    expect(vertical[0].position[0]).toBeCloseTo(0, 6)
    expect(vertical[0].position[1] + vertical[1].position[1]).toBeCloseTo(2 * HUB_Y, 6)
    expect(horizontal[0].position[1]).toBeCloseTo(HUB_Y, 6)
    expect(horizontal[0].position[0] + horizontal[1].position[0]).toBeCloseTo(0, 6)
  })

  it('has a grain-sack pile (Sakkostapel) at the foot', () => {
    const sacks = by((p) => p.geometry === 'box' && p.color === SACK)
    expect(sacks, 'sacks').toHaveLength(3)
    const bottom = sacks.filter((s) => s.position[1] < 0.3)
    const top = sacks.filter((s) => s.position[1] >= 0.3)
    expect(bottom, 'bottom layer').toHaveLength(2)
    expect(top, 'capping sack').toHaveLength(1)
    for (const s of bottom) {
      // Resting on the plinth top (#96 cart lesson), front-right of the door.
      expect(s.position[1] - (s.args[1] as number) / 2).toBeCloseTo(0.11, 6)
      expect(s.position[0]).toBeGreaterThan(0)
      expect(s.position[2]).toBeGreaterThan(0.4)
    }
    // The capping sack straddles both bottom sacks.
    for (const b of bottom) {
      expect(Math.abs(top[0].position[0] - b.position[0])).toBeLessThan(0.2)
    }
    expect(top[0].position[1] - (top[0].args[1] as number) / 2).toBeCloseTo(0.33, 6)
  })

  it('has an entrance door proud of the +z face', () => {
    const door = by((p) => p.geometry === 'box' && p.color === '#3E2723')
    expect(door, 'door').toHaveLength(1)
    expect(door[0].position[0]).toBeLessThan(0) // left of the sail column
    expect(door[0].position[2]).toBeGreaterThan(0.5)
    const front = door[0].position[2] + (door[0].args[2] as number) / 2
    expect(front).toBeGreaterThan(0.68) // proud of the round body face
    expect(door[0].position[1] - (door[0].args[1] as number) / 2).toBeCloseTo(0.11, 6) // on the plinth top
  })

  it('keeps the faction palette alive (banner with tint)', () => {
    const banner = by((p) => p.tint === 'faction')
    expect(banner, 'faction banner').toHaveLength(1)
    expect(banner[0].position[0]).toBeGreaterThan(0.6) // +x flank
    expect(banner[0].args[0] as number).toBeLessThanOrEqual(0.06) // thin cloth slab
  })

  it('keeps the mid tier of the #23 spread', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    // Mid tier: above the bow caserne cupola, under mine fortress and
    // watchtower — the sails raise the read, not a tower height.
    expect(topOf('mill')).toBeGreaterThan(topOf('bow_caserne'))
    expect(topOf('mill')).toBeLessThanOrEqual(2.6)
    expect(topOf('mill')).toBeLessThan(topOf('mine_fortress'))
    expect(topOf('mill')).toBeLessThan(topOf('watchtower'))
  })
})

describe('house detail recipe (#100)', () => {
  const parts = buildingParts('house')
  const by = (pred: (p: SilhouettePart) => boolean) => parts.filter(pred)
  const WOOD = '#8B4513'
  const WOOD_DARK = '#5C3317'
  const GATE = '#3E2723'
  const STONE = '#A1887F' // STONE_WARM chimney
  const LANTERN = '#E8A33D'

  it('stays within the detailed-recipe mesh budget', () => {
    expect(parts.length).toBeGreaterThanOrEqual(8)
    expect(parts.length).toBeLessThanOrEqual(14)
  })

  it('keeps the familiar #23 low, wide body mass', () => {
    const body = parts.find((p) => p.geometry === 'box' && p.color === WOOD)
    expect(body).toBeDefined()
    expect(body!.args.slice(0, 3)).toEqual([1.1, 0.6, 1.0])
    expect(body!.position).toEqual([0, 0.3, 0])
  })

  it('has a gable roof: two mirrored slope slabs + a ridge beam', () => {
    const slopes = by((p) => p.geometry === 'box' && p.color === WOOD_DARK && isRotated(p))
    expect(slopes, 'roof slopes').toHaveLength(2)
    // Mirrored about the ridge (z ~ 0), leaning against each other.
    const zs = slopes.map((s) => s.position[2]).sort((a, b) => a - b)
    expect(zs[0]).toBeCloseTo(-0.27, 6)
    expect(zs[1]).toBeCloseTo(0.27, 6)
    expect(slopes[0].rotation![0]).toBeCloseTo(-slopes[1].rotation![0], 6) // mirrored pitch
    // Ridge beam capping the slope tops, running along x.
    const ridge = by((p) => p.geometry === 'box' && p.color === WOOD_DARK && !isRotated(p) && p.position[2] === 0)
    expect(ridge, 'ridge beam').toHaveLength(1)
    expect(ridge[0].position[1]).toBeGreaterThan(1.2)
  })

  it('has a stone chimney (Schornstein) through the +z slope — the only varied part', () => {
    const chimney = by((p) => p.color === STONE)
    expect(chimney, 'chimney').toHaveLength(1)
    expect(chimney[0].geometry).toBe('box')
    expect(chimney[0].varies, 'chimney is the seed-varied part').toBe(true)
    // Exactly one varied part across the whole recipe.
    expect(parts.filter((p) => p.varies), 'varied parts').toHaveLength(1)
    // Right of the ridge, on the +z slope; embedded in the roof and
    // poking above the ridge beam (reads as a chimney, not a fin).
    expect(chimney[0].position[0]).toBeGreaterThan(0)
    expect(chimney[0].position[2]).toBeGreaterThan(0)
    expect(chimney[0].position[1] - halfExtentY(chimney[0])).toBeLessThan(1.3)
    expect(chimney[0].position[1] + halfExtentY(chimney[0])).toBeGreaterThan(1.35)
  })

  it('has a front door and two lit windows on the +z face', () => {
    const door = by((p) => p.geometry === 'box' && p.color === GATE)
    expect(door, 'door').toHaveLength(1)
    expect(door[0].position[0]).toBeCloseTo(0, 6) // centred on the facade
    expect(door[0].position[2]).toBeGreaterThan(0.5) // proud of the +z wall face
    // Two amber window panes flanking the door, proud of the wall.
    const panes = by((p) => p.geometry === 'box' && p.color === LANTERN)
    expect(panes, 'window panes').toHaveLength(2)
    for (const w of panes) {
      expect(Math.abs(w.position[0])).toBeCloseTo(0.38, 6) // flanking the door
      expect(w.position[2]).toBeGreaterThan(0.5) // proud of the wall
    }
    // Dark frames behind the panes.
    const frames = by((p) => p.geometry === 'box' && p.color === WOOD_DARK && !isRotated(p) && p.position[2] > 0.5)
    expect(frames, 'window frames').toHaveLength(2)
  })

  it('keeps the faction palette alive (awning with tint)', () => {
    const awning = by((p) => p.tint === 'faction')
    expect(awning, 'faction awning').toHaveLength(1)
    expect(awning[0].position[2]).toBeGreaterThan(0.4) // above the +z door
    expect(awning[0].position[1]).toBeGreaterThan(0.45)
  })

  it('stays in the low dwelling tier of the #23 spread', () => {
    const topOf = (t: BuildingTypeValue) =>
      Math.max(...buildingParts(t).map((p) => p.position[1] + halfExtentY(p)))
    // A dwelling, not a tower: below the tall landmarks.
    expect(topOf('house')).toBeLessThanOrEqual(1.6)
    expect(topOf('house')).toBeLessThan(topOf('towncenter'))
    expect(topOf('house')).toBeLessThan(topOf('watchtower'))
  })

  it('seed variants move only the chimney within the jitter cap (#104 pattern)', () => {
    const canonical = buildingParts('house')
    const canonChimney = canonical.find((p) => p.varies)!
    let moved = 0
    for (let seed = 1; seed <= 40; seed++) {
      const varied = buildingParts('house', seed)
      expect(varied).toHaveLength(canonical.length)
      for (let i = 0; i < canonical.length; i++) {
        if (!canonical[i].varies) {
          expect(varied[i].position, `seed ${seed} part ${i}`).toEqual(canonical[i].position)
          expect(varied[i].color).toBe(canonical[i].color)
        }
      }
      const chimney = varied.find((p) => p.varies)!
      expect(chimney.position[1]).toBeCloseTo(canonChimney.position[1], 6) // no vertical jitter
      const dx = chimney.position[0] - canonChimney.position[0]
      const dz = chimney.position[2] - canonChimney.position[2]
      expect(Math.abs(dx)).toBeLessThanOrEqual(BUILDING_VARIANT_JITTER.lateral + 1e-9)
      expect(Math.abs(dz)).toBeLessThanOrEqual(BUILDING_VARIANT_JITTER.lateral + 1e-9)
      // The #23 footprint/height caps hold at every seed (chimney stays on the roof).
      expect(Math.abs(chimney.position[0]) + halfExtentX(chimney)).toBeLessThanOrEqual(FOOTPRINT_HALF + OVERHANG_TOL)
      expect(Math.abs(chimney.position[2]) + halfExtentZ(chimney)).toBeLessThanOrEqual(FOOTPRINT_HALF + OVERHANG_TOL)
      expect(chimney.position[1] + halfExtentY(chimney)).toBeLessThanOrEqual(TOP_CAP)
      if (Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6) moved++
    }
    // Rows must not clone: nearly every seed actually slides the chimney.
    expect(moved).toBeGreaterThan(30)
  })

  it('is deterministic and cell-dependent, and leaves other types alone', () => {
    const s1 = buildingSeed(10, 20)
    expect(buildingSeed(10, 20)).toBe(s1) // same cell → same seed
    expect(buildingSeed(11, 20)).not.toBe(s1) // neighbouring cells differ
    expect(buildingSeed(10, 21)).not.toBe(s1)
    // The same seed always renders the same house.
    expect(buildingParts('house', s1)).toEqual(buildingParts('house', s1))
    // Types without `varies` parts render canonically at any seed.
    for (const seed of [1, 7, 12345]) {
      expect(buildingParts('barracks', seed)).toEqual(buildingParts('barracks'))
      expect(buildingParts('towncenter', seed)).toEqual(buildingParts('towncenter'))
    }
  })
})
