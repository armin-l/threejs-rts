// ============================================================
// Three.js RTS — Unit silhouette recipes (#26, Epic 5, #89/#91/#92)
//
// Contract: every store unit type ('worker' | 'warrior' | 'archer' |
// 'sapper') gets a distinct prism silhouette. The minimal #26 recipe
// (one body part + one accent tool part) was the starting point —
// the detailed kinds (#89 worker, #90 warrior, #91 archer, #92
// sapper) compose a multi-part model around the SAME faction-tinted
// body prism. The accent colours are the E2E pixel discriminators
// and must stay pairwise far apart — and the detail colours must
// not collide with any accent either. #89: every worker accent part
// (hat + hoe) keeps UNIT_ACCENTS.worker so the E2E discriminator
// stays valid.
//
// The seeded per-unit variation API (unitVariantSeed / unitVariant,
// #91) yields a deterministic yaw + scale over the entity id so
// rows never look cloned — pinned here against the caps.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  unitParts,
  unitVariant,
  unitVariantSeed,
  UNIT_ACCENTS,
  UNIT_KINDS,
  UNIT_VARIANT,
  ARCHER_LEATHER,
  SAPPER_IRON,
  WARRIOR_CREST,
  WARRIOR_SHIELD,
  type UnitKind,
} from '../src/systems/UnitVisuals'

const ALL: UnitKind[] = ['worker', 'warrior', 'archer', 'sapper']
/** Kinds that still carry the minimal #26 recipe (one body + one
 *  accent tool). After #89/#90/#91/#92 every store kind carries a
 *  detailed recipe — the list is empty; the loop below is kept as a
 *  safety net for any future minimal kind. */
const SIMPLE_KINDS: UnitKind[] = []

/** Body dimensions as [w, h, d]. */
function bodyDims(kind: UnitKind): [number, number, number] {
  const body = unitParts(kind).find((p) => p.tint === 'body')
  expect(body, `${kind} needs a body part`).toBeDefined()
  return body!.args as [number, number, number]
}

function accent(kind: UnitKind) {
  return unitParts(kind).find((p) => p.tint === 'accent')
}

const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]
const dist = (a: [number, number, number], b: [number, number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

describe('unit silhouette recipes (#26)', () => {
  it('covers all four store unit types', () => {
    expect([...UNIT_KINDS].sort()).toEqual([...ALL].sort())
  })

  it('minimal #26 recipe = one body part + one accent tool part (safety net)', () => {
    for (const kind of SIMPLE_KINDS) {
      const parts = unitParts(kind)
      expect(parts.filter((p) => p.tint === 'body')).toHaveLength(1)
      const a = accent(kind)
      expect(a, `${kind} needs an accent tool`).toBeDefined()
      expect(a!.color).toBe(UNIT_ACCENTS[kind])
    }
  })

  it('#89: worker carries the detail recipe (head, hat, backpack, arms, hoe)', () => {
    const worker = unitParts('worker')
    // body prism stays part 0 with the #26 dims
    expect(worker[0].tint).toBe('body')
    expect(worker[0].args).toEqual([0.45, 0.6, 0.45])
    // detail parts: head, backpack, two arms
    const details = worker.filter((p) => p.tint === 'detail')
    expect(details.length).toBeGreaterThanOrEqual(4)
    // accent parts: hat brim, hat crown, hoe handle, hoe blade —
    // #89: ALL of them keep the sandy kind colour so the E2E pixel
    // discriminator stays valid (hat + hoe share #E8C170).
    const accents = worker.filter((p) => p.tint === 'accent')
    expect(accents.length).toBeGreaterThanOrEqual(4)
    for (const a of accents) {
      expect(a.color).toBe(UNIT_ACCENTS.worker)
    }
    // hat brim + crown are cylinders (straw hat), hoe is boxes
    expect(accents[0].geometry).toBe('cylinder')
    expect(accents[1].geometry).toBe('cylinder')
    // still box/cylinder primitives only — no GLTF pipeline (#89)
    for (const p of worker) {
      expect(['box', 'cylinder']).toContain(p.geometry)
    }
  })

  it('#90 warrior recipe = detailed multi-part model', () => {
    const parts = unitParts('warrior')
    // Detailed model: torso, head, helmet, crest, 2 shoulder plates,
    // 2 legs, 2 boots, shield, sword — well beyond body + tool.
    expect(parts.length).toBeGreaterThanOrEqual(10)
    // Part 0 stays the faction-tinted torso prism (E2E projection
    // anchor + body-size contract, unchanged from #26).
    expect(parts[0].tint).toBe('body')
    expect(parts[0].args).toEqual([0.6, 0.85, 0.6])
    // The steel accent stays on the model (sword + helmet) — it is
    // the E2E discriminator for the warrior.
    const steel = parts.filter((p) => p.color === UNIT_ACCENTS.warrior)
    expect(steel.length).toBeGreaterThanOrEqual(1)
    // Detail parts: crest ridge + shield carry their own colours.
    expect(parts.some((p) => p.color === WARRIOR_CREST)).toBe(true)
    expect(parts.some((p) => p.color === WARRIOR_SHIELD)).toBe(true)
    // Only box primitives — no GLTF pipeline (#26 constraint).
    expect(parts.every((p) => p.geometry === 'box')).toBe(true)
  })

  it('unitParts returns fresh copies (callers may hold on safely)', () => {
    const a = unitParts('warrior')
    const b = unitParts('warrior')
    expect(a).not.toBe(b)
    expect(a[0]).not.toBe(b[0])
    a[0].position = [99, 99, 99]
    expect(unitParts('warrior')[0].position).not.toEqual([99, 99, 99])
  })

  it('sizes encode the type (worker small, sapper low, archer slim-tall, warrior biggest body)', () => {
    expect(bodyDims('worker')[1]).toBeLessThan(bodyDims('warrior')[1]) // worker shorter
    expect(bodyDims('sapper')[1]).toBeLessThan(bodyDims('worker')[1]) // sapper lowest
    expect(bodyDims('archer')[0]).toBeLessThan(bodyDims('warrior')[0]) // archer slimmest
    expect(bodyDims('archer')[1]).toBeGreaterThan(bodyDims('warrior')[1]) // archer tallest
  })

  it('silhouette signatures are pairwise unique', () => {
    const sigs = ALL.map((k) => JSON.stringify(unitParts(k)))
    expect(new Set(sigs).size).toBe(ALL.length)
  })

  it('sapper carries its cylindrical powder barrel (#92: the violet discriminator part)', () => {
    const barrel = unitParts('sapper').find(
      (p) => p.tint === 'accent' && p.color === UNIT_ACCENTS.sapper,
    )
    expect(barrel, 'sapper needs a violet barrel part').toBeDefined()
    expect(barrel!.geometry).toBe('cylinder')
  })

  it('accent colours are pairwise far apart (E2E discriminator safety, TOL 40)', () => {
    for (let i = 0; i < ALL.length; i++) {
      for (let j = i + 1; j < ALL.length; j++) {
        const d = dist(rgb(UNIT_ACCENTS[ALL[i]]), rgb(UNIT_ACCENTS[ALL[j]]))
        expect(
          d,
          `accents ${ALL[i]}/${ALL[j]} too close (${d.toFixed(0)})`,
        ).toBeGreaterThanOrEqual(70)
      }
    }
  })

  it('#90 warrior detail colours stay far from every accent ref (E2E safety)', () => {
    // Crest red + shield brown must never read as another kind's
    // discriminator tool inside the E2E sampling box.
    for (const detail of [WARRIOR_CREST, WARRIOR_SHIELD]) {
      for (const kind of ALL) {
        const d = dist(rgb(detail), rgb(UNIT_ACCENTS[kind]))
        expect(
          d,
          `warrior detail ${detail} too close to ${kind} accent (${d.toFixed(0)})`,
        ).toBeGreaterThanOrEqual(70)
      }
    }
  })
})

describe('#91 archer recipe = detailed multi-part model', () => {
  it('composes a detailed model (>= 15 primitives) around the body prism', () => {
    const parts = unitParts('archer')
    expect(parts.length).toBeGreaterThanOrEqual(15)
    // Part 0 stays the faction-tinted body prism — the #26 size-
    // encoding contract and the E2E projection anchor are unchanged.
    expect(parts[0].tint).toBe('body')
    expect(parts[0].args).toEqual([0.35, 0.9, 0.35])
  })

  it('keeps the #FF2D95 bow accent as E2E discriminator (bow + fletchings)', () => {
    const pink = unitParts('archer').filter(
      (p) => p.tint === 'accent' && p.color === UNIT_ACCENTS.archer,
    )
    // five bow segments + two arrow fletchings
    expect(pink.length).toBeGreaterThanOrEqual(5)
    // every accent part keeps an explicit colour
    for (const p of unitParts('archer')) {
      if (p.tint === 'accent') expect(p.color).toBeDefined()
    }
  })

  it('leather detail colour is far from every accent (never reads as a tool)', () => {
    const leather = rgb(ARCHER_LEATHER)
    for (const kind of ALL) {
      const d = dist(leather, rgb(UNIT_ACCENTS[kind]))
      expect(
        d,
        `leather vs ${kind} accent too close (${d.toFixed(0)})`,
      ).toBeGreaterThanOrEqual(70)
    }
  })

  it('uses only box/cylinder primitives (no GLTF pipeline)', () => {
    for (const p of unitParts('archer')) {
      expect(['box', 'cylinder']).toContain(p.geometry)
    }
  })

  it('unitParts returns fresh copies — callers cannot corrupt the recipe', () => {
    const a = unitParts('archer')
    a[0].args = [99, 99, 99]
    a.push({ geometry: 'box', args: [1, 1, 1], position: [0, 0, 0], tint: 'body' })
    const b = unitParts('archer')
    expect(b[0].args).toEqual([0.35, 0.9, 0.35])
    expect(b.length).toBe(a.length - 1)
  })
})

describe('#92 sapper recipe = detailed multi-part model', () => {
  it('composes a detailed model (>= 12 primitives) around the body prism', () => {
    const parts = unitParts('sapper')
    expect(parts.length).toBeGreaterThanOrEqual(12)
    // Part 0 stays the faction-tinted body prism — the #26 size-
    // encoding contract and the E2E projection anchor are unchanged.
    expect(parts[0].tint).toBe('body')
    expect(parts[0].args).toEqual([0.65, 0.5, 0.65])
  })

  it('keeps the #8E44AD barrel accent as E2E discriminator', () => {
    const violet = unitParts('sapper').filter(
      (p) => p.tint === 'accent' && p.color === UNIT_ACCENTS.sapper,
    )
    // the powder barrel itself
    expect(violet.length).toBeGreaterThanOrEqual(1)
    // every accent part keeps an explicit colour
    for (const p of unitParts('sapper')) {
      if (p.tint === 'accent') expect(p.color).toBeDefined()
    }
  })

  it('the powder barrel keeps its #26 pose envelope (E2E crop calibration)', () => {
    const barrel = unitParts('sapper').find(
      (p) => p.tint === 'accent' && p.color === UNIT_ACCENTS.sapper,
    )!
    expect(barrel.geometry).toBe('cylinder')
    expect(barrel.args).toEqual([0.24, 0.24, 0.45, 8])
    expect(barrel.position).toEqual([0, 0.26, 0.48])
    expect(barrel.rotation).toEqual([0, 0, Math.PI / 2])
  })

  it('carries the crouch-carry furniture: helmet, plug and fuse parts', () => {
    const parts = unitParts('sapper')
    const iron = parts.filter(
      (p) => p.tint === 'accent' && p.color === SAPPER_IRON,
    )
    // helmet brim + cap, two barrel hoops, plug, fuse
    expect(iron.length).toBeGreaterThanOrEqual(5)
    // the fuse is a thin cylinder standing out of the plug
    const fuse = parts.find(
      (p) => p.tint === 'accent' && p.color === SAPPER_IRON && p.geometry === 'cylinder'
        && (p.args[0] as number) <= 0.03,
    )
    expect(fuse, 'sapper needs a thin fuse cylinder').toBeDefined()
  })

  it('iron detail colour is far from every accent (never reads as a tool)', () => {
    const iron = rgb(SAPPER_IRON)
    for (const kind of ALL) {
      const d = dist(iron, rgb(UNIT_ACCENTS[kind]))
      expect(
        d,
        `iron vs ${kind} accent too close (${d.toFixed(0)})`,
      ).toBeGreaterThanOrEqual(70)
    }
  })

  it('uses only box/cylinder primitives (no GLTF pipeline)', () => {
    for (const p of unitParts('sapper')) {
      expect(['box', 'cylinder']).toContain(p.geometry)
    }
  })

  it('unitParts returns fresh copies — callers cannot corrupt the recipe', () => {
    const a = unitParts('sapper')
    a[0].args = [99, 99, 99]
    a.push({ geometry: 'box', args: [1, 1, 1], position: [0, 0, 0], tint: 'body' })
    const b = unitParts('sapper')
    expect(b[0].args).toEqual([0.65, 0.5, 0.65])
    expect(b.length).toBe(a.length - 1)
  })

  it('#92 regression: in-place mutation of returned arrays never touches the shared recipe', () => {
    // Copilot review on PR #110: `{ ...p }` cloned only the part
    // object — args/position/rotation still aliased the module-level
    // recipes, so mutating `a[0].args[0]` in place corrupted every
    // future unitParts() call (e.g. the next sapper barrel rendering
    // as [99, 99, 99]). Every returned array must be an independent
    // copy — for the detailed recipes AND the TOOLS path.
    for (const kind of ALL) {
      const pristine = JSON.stringify(unitParts(kind))
      const parts = unitParts(kind)
      for (const p of parts) {
        p.args[0] = 99
        p.position[0] = 99
        p.position[1] = 99
        if (p.rotation) p.rotation[0] = 99
      }
      expect(JSON.stringify(unitParts(kind)), `${kind} recipe corrupted`).toBe(pristine)
    }
    // Consecutive calls are fully independent objects AND arrays.
    const x = unitParts('sapper')
    const y = unitParts('sapper')
    expect(x[0]).not.toBe(y[0])
    expect(x[0].args).not.toBe(y[0].args)
    expect(x[0].position).not.toBe(y[0].position)
    // warrior parts come from WARRIOR_PARTS and the worker's hoe
    // from WORKER_PARTS — their arrays must be copies, not aliases
    // of the module-level recipes.
    const w1 = unitParts('warrior')[1]
    const w2 = unitParts('warrior')[1]
    expect(w1.args).not.toBe(w2.args)
    expect(w1.position).not.toBe(w2.position)
    const h1 = unitParts('worker').find((p) => p.rotation)!
    const h2 = unitParts('worker').find((p) => p.rotation)!
    expect(h1.rotation).not.toBe(h2.rotation)
  })
})

describe('#91 seeded per-unit variation', () => {
  it('unitVariantSeed is deterministic, id-stable and a uint32', () => {
    const s1 = unitVariantSeed('unit_42')
    const s2 = unitVariantSeed('unit_42')
    expect(s1).toBe(s2)
    expect(Number.isInteger(s1)).toBe(true)
    expect(s1).toBeGreaterThanOrEqual(0)
    expect(s1).toBeLessThanOrEqual(0xffffffff)
    // distinct ids -> distinct seeds (over a sample, no collisions)
    const seeds = new Set<number>()
    for (let i = 0; i < 200; i++) seeds.add(unitVariantSeed(`unit_${i}`))
    expect(seeds.size).toBe(200)
  })

  it('seed 0 = canonical pose (showcase renderers without entity ids)', () => {
    expect(unitVariant(0)).toEqual({ yaw: 0, scale: 1 })
  })

  it('variants stay within the caps and vary across seeds', () => {
    const poses = new Set<string>()
    for (let seed = 1; seed <= 50; seed++) {
      const v = unitVariant(seed * 2654435761)
      expect(Math.abs(v.yaw)).toBeLessThanOrEqual(UNIT_VARIANT.maxYaw)
      expect(v.scale).toBeGreaterThanOrEqual(UNIT_VARIANT.minScale)
      expect(v.scale).toBeLessThanOrEqual(UNIT_VARIANT.maxScale)
      poses.add(`${v.yaw.toFixed(4)}|${v.scale.toFixed(4)}`)
    }
    // "leicht" but not cloned: the sample must show real variation
    expect(poses.size).toBeGreaterThan(40)
  })

  it('same seed always yields the same pose (stable across frames)', () => {
    const seed = unitVariantSeed('unit_7')
    const a = unitVariant(seed)
    const b = unitVariant(seed)
    expect(a).toEqual(b)
  })
})

describe('#90 seeded per-unit variation (seed over entity id)', () => {
  it('unitVariantSeed is deterministic and id-stable', () => {
    const s = unitVariantSeed('unit_42')
    expect(unitVariantSeed('unit_42')).toBe(s)
    expect(unitVariantSeed('unit_43')).not.toBe(s)
    expect(Number.isInteger(s)).toBe(true)
    expect(s).toBeGreaterThanOrEqual(0)
    expect(s).toBeLessThanOrEqual(0xffffffff)
  })

  it('seed 0 = canonical pose (no variation)', () => {
    expect(unitVariant(0)).toEqual({ yaw: 0, scale: 1 })
  })

  it('unitVariant is deterministic per seed and within the caps', () => {
    for (const id of ['unit_1', 'unit_2', 'unit_3', 'u_abc']) {
      const seed = unitVariantSeed(id)
      const v = unitVariant(seed)
      expect(unitVariant(seed)).toEqual(v) // same seed → same pose
      expect(Math.abs(v.yaw)).toBeLessThanOrEqual(UNIT_VARIANT.maxYaw)
      expect(v.scale).toBeGreaterThanOrEqual(UNIT_VARIANT.minScale)
      expect(v.scale).toBeLessThanOrEqual(UNIT_VARIANT.maxScale)
    }
  })

  it('distinct seeds yield distinct poses (rows never look cloned)', () => {
    const poses = new Set<string>()
    for (let i = 0; i < 50; i++) {
      const v = unitVariant(unitVariantSeed(`u_${i}`))
      poses.add(`${v.yaw.toFixed(6)}|${v.scale.toFixed(6)}`)
    }
    // Deterministic (mulberry32) — the count is a stable assertion.
    expect(poses.size).toBeGreaterThan(40)
  })
})