// ============================================================
// Three.js RTS — Unit silhouette recipes (#26, Epic 5, #89)
//
// Contract: every store unit type ('worker' | 'warrior' | 'archer' |
// 'sapper') gets a distinct prism silhouette — one body part
// (faction-tinted) + accent tool part(s). The accent colours are
// the E2E pixel discriminators and must stay pairwise far apart.
// #89: the worker recipe gained detail parts (head, hat, backpack,
// arms, hoe) around the same body prism; every worker accent part
// keeps UNIT_ACCENTS.worker so the E2E discriminator stays valid.
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  unitParts,
  unitVariant,
  UNIT_ACCENTS,
  UNIT_KINDS,
  VARIANT_MAX_ROT_Y,
  VARIANT_SCALE_RANGE,
  type UnitKind,
} from '../src/systems/UnitVisuals'

const ALL: UnitKind[] = ['worker', 'warrior', 'archer', 'sapper']

/** Body dimensions as [w, h, d]. */
function bodyDims(kind: UnitKind): [number, number, number] {
  const body = unitParts(kind).find((p) => p.tint === 'body')
  expect(body, `${kind} needs a body part`).toBeDefined()
  return body!.args as [number, number, number]
}

function accent(kind: UnitKind) {
  return unitParts(kind).find((p) => p.tint === 'accent')
}

describe('unit silhouette recipes (#26)', () => {
  it('covers all four store unit types', () => {
    expect([...UNIT_KINDS].sort()).toEqual([...ALL].sort())
  })

  it('every recipe = one body part + accent part(s) in the kind colour', () => {
    for (const kind of ALL) {
      const parts = unitParts(kind)
      expect(parts.filter((p) => p.tint === 'body')).toHaveLength(1)
      const accents = parts.filter((p) => p.tint === 'accent')
      expect(accents.length, `${kind} needs an accent part`).toBeGreaterThanOrEqual(1)
      // #89: EVERY accent part of a kind keeps the kind's E2E
      // discriminator colour (worker: hat + hoe share #E8C170).
      for (const a of accents) {
        expect(a.color).toBe(UNIT_ACCENTS[kind])
      }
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
    // accent parts: hat brim, hat crown, hoe handle, hoe blade
    const accents = worker.filter((p) => p.tint === 'accent')
    expect(accents.length).toBeGreaterThanOrEqual(4)
    // hat brim + crown are cylinders (straw hat), hoe is boxes
    expect(accents[0].geometry).toBe('cylinder')
    expect(accents[1].geometry).toBe('cylinder')
    // still box/cylinder primitives only — no GLTF pipeline (#89)
    for (const p of worker) {
      expect(['box', 'cylinder']).toContain(p.geometry)
    }
  })

  it('#89: non-worker kinds keep the minimal #26 recipe (no detail parts)', () => {
    for (const kind of ['warrior', 'archer', 'sapper'] as UnitKind[]) {
      const parts = unitParts(kind)
      expect(parts, `${kind} stays 2 parts until its detail pass`).toHaveLength(2)
      expect(parts.filter((p) => p.tint === 'detail')).toHaveLength(0)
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

  it('#89: unitVariant is deterministic, seeded and bounded', () => {
    const ids = ['unit_a', 'unit_b', 'unit_c', 'unit-1234', 'x']
    for (const id of ids) {
      const v1 = unitVariant(id)
      const v2 = unitVariant(id)
      expect(v1).toEqual(v2) // same id -> same pose (both render paths)
      expect(Math.abs(v1.rotY)).toBeLessThanOrEqual(VARIANT_MAX_ROT_Y + 1e-9)
      expect(v1.scale).toBeGreaterThanOrEqual(1 - VARIANT_SCALE_RANGE - 1e-9)
      expect(v1.scale).toBeLessThanOrEqual(1 + VARIANT_SCALE_RANGE + 1e-9)
    }
    // ids actually vary — not every unit gets the identical clone pose
    const poses = new Set(ids.map((id) => JSON.stringify(unitVariant(id))))
    expect(poses.size).toBeGreaterThan(1)
  })

  it('accent colours are pairwise far apart (E2E discriminator safety, TOL 40)', () => {
    const rgb = (hex: string): [number, number, number] => [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ]
    for (let i = 0; i < ALL.length; i++) {
      for (let j = i + 1; j < ALL.length; j++) {
        const a = rgb(UNIT_ACCENTS[ALL[i]])
        const b = rgb(UNIT_ACCENTS[ALL[j]])
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
        expect(
          dist,
          `accents ${ALL[i]}/${ALL[j]} too close (${dist.toFixed(0)})`,
        ).toBeGreaterThanOrEqual(70)
      }
    }
  })
})