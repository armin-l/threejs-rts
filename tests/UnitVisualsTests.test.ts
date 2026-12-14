// ============================================================
// Three.js RTS — Unit silhouette recipes (#26, Epic 5)
//
// Contract: every store unit type ('worker' | 'warrior' | 'archer' |
// 'sapper') gets a distinct prism silhouette. The simple kinds carry
// the minimal #26 recipe (one body part + one accent tool part);
// the detailed kinds (#91 archer) compose a multi-part model around
// the SAME faction-tinted body prism. The accent colours are the
// E2E pixel discriminators and must stay pairwise far apart — and
// the detail colours must not collide with any accent either.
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
  type UnitKind,
} from '../src/systems/UnitVisuals'

const ALL: UnitKind[] = ['worker', 'warrior', 'archer', 'sapper']
/** Kinds that still carry the minimal #26 recipe (one body + one
 *  accent tool). The detailed kinds get their own suites below. */
const SIMPLE_KINDS: UnitKind[] = ['worker', 'sapper']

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

  it('worker/sapper recipes = one body part + one accent tool part', () => {
    for (const kind of SIMPLE_KINDS) {
      const parts = unitParts(kind)
      expect(parts.filter((p) => p.tint === 'body')).toHaveLength(1)
      const a = accent(kind)
      expect(a, `${kind} needs an accent tool`).toBeDefined()
      expect(a!.color).toBe(UNIT_ACCENTS[kind])
    }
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

  it('sapper carries a cylindrical barrel', () => {
    expect(accent('sapper')!.geometry).toBe('cylinder')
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