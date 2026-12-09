// ============================================================
// Three.js RTS — Unit silhouette recipes (#26, Epic 5)
//
// Contract: every store unit type ('worker' | 'lumberjack' |
// 'warrior' | 'archer' | 'sapper') gets a distinct prism
// silhouette — one body part (faction-tinted) + one accent tool
// part. The accent colours are the E2E pixel discriminators and
// must stay pairwise far apart.
// ============================================================

import { describe, it, expect } from 'vitest'
import { unitParts, UNIT_ACCENTS, UNIT_KINDS, type UnitKind } from '../src/systems/UnitVisuals'

const ALL: UnitKind[] = ['worker', 'lumberjack', 'warrior', 'archer', 'sapper']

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
  it('covers all five store unit types', () => {
    expect([...UNIT_KINDS].sort()).toEqual([...ALL].sort())
  })

  it('every recipe = one body part + one accent tool part', () => {
    for (const kind of ALL) {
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
    expect(bodyDims('lumberjack')[1]).toBeGreaterThan(bodyDims('worker')[1])
  })

  it('silhouette signatures are pairwise unique', () => {
    const sigs = ALL.map((k) => JSON.stringify(unitParts(k)))
    expect(new Set(sigs).size).toBe(ALL.length)
  })

  it('sapper carries a cylindrical barrel', () => {
    expect(accent('sapper')!.geometry).toBe('cylinder')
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