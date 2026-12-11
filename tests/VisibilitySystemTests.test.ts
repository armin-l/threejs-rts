// #80 (#27a): Fog of War visibility logic — pure unit tests for the
// incremental VisibilityTracker (spawn / movement / death / demolition)
// and the isEntityRendered consumer gate. No store, no DOM.
// Disk sizes are the exact Gauss-circle counts for the Euclidean footprints
// (radius 5 → 81 cells, radius 7 → 149, radius 2 → 13).

import { describe, it, expect } from 'vitest'
import {
  VisibilityTracker,
  isEntityRendered,
  sightRadius,
  cellKey,
  footprintKeys,
} from '../src/systems/VisibilitySystem'
import type { BaseEntity, FactionValue } from '../src/types'

function unit(id: string, x: number, z: number, faction: FactionValue = 'player_1'): BaseEntity {
  return { id, type: 'unit', faction, position: { x, y: 0, z }, hp: 100, maxHp: 100 }
}

function building(
  id: string,
  x: number,
  z: number,
  buildingType: 'barracks' | 'towncenter',
  faction: FactionValue = 'player_1',
): BaseEntity {
  return {
    id,
    type: 'building',
    faction,
    position: { x, y: 0, z },
    hp: 100,
    maxHp: 100,
    buildingType,
  } as BaseEntity
}

describe('VisibilitySystem (#80)', () => {
  it('cellKey floors — cell centers map to their own cell', () => {
    expect(cellKey(16.5, 16.5)).toBe('16_16')
    expect(cellKey(17.4, 3.2)).toBe('17_3')
    expect(cellKey(16.999, 16.999)).toBe('16_16')
  })

  it('footprintKeys is the exact Euclidean disk, unclamped at borders', () => {
    expect(footprintKeys(5, 5, 2)).toHaveLength(13)
    const corner = footprintKeys(0, 0, 2)
    // No clamping: off-map keys exist (the fog mask simply never reads them).
    // (Euclidean disk: the diagonal corner -2_-2 is OUTSIDE, distance 2√2.)
    expect(corner).toContain('-2_0')
    expect(corner).toContain('0_0')
  })

  it('sightRadius: unit 5, building 7, towncenter 8', () => {
    expect(sightRadius(unit('u', 1, 1))).toBe(5)
    expect(sightRadius(building('b', 1, 1, 'barracks'))).toBe(7)
    expect(sightRadius(building('b', 1, 1, 'towncenter'))).toBe(8)
  })

  it('spawn adds vision cells; unchanged roster syncs to false', () => {
    const t = new VisibilityTracker()
    const e = unit('u1', 10.5, 10.5)
    expect(t.sync([e])).toBe(true)
    const set = t.snapshot().get('player_1')!
    // unit radius 5 → 81-cell disk around cell (10, 10)
    expect(set.size).toBe(81)
    expect(set.has('10_10')).toBe(true)
    expect(set.has('15_10')).toBe(true) // edge, distance 5
    expect(set.has('16_10')).toBe(false)
    // Same roster again → nothing changed → no version bump downstream.
    expect(t.sync([e])).toBe(false)
  })

  it('movement moves the vision footprint incrementally', () => {
    const t = new VisibilityTracker()
    t.sync([unit('u1', 10.5, 10.5)])
    const before = t.snapshot().get('player_1')!
    // Move 2 cells east: the west edge cells leave the footprint…
    expect(t.sync([unit('u1', 12.5, 10.5)])).toBe(true)
    const after = t.snapshot().get('player_1')!
    expect(after.has('12_10')).toBe(true) // new center visible
    expect(after.has('10_10')).toBe(true) // still inside radius 5 of col 12
    expect(after.has('7_10')).toBe(true) // new west edge (distance 5)
    expect(after.has('6_10')).toBe(false) // old west edge left the footprint
    expect(after.size).toBe(before.size) // disk area unchanged (81)
  })

  it('death removes the vision footprint', () => {
    const t = new VisibilityTracker()
    t.sync([unit('u1', 10.5, 10.5), unit('u2', 40.5, 40.5)])
    expect(t.snapshot().get('player_1')!.size).toBe(162)
    t.sync([unit('u2', 40.5, 40.5)]) // u1 died
    const after = t.snapshot().get('player_1')!
    expect(after.size).toBe(81)
    expect(after.has('10_10')).toBe(false)
    expect(after.has('40_40')).toBe(true)
  })

  it('demolition removes the building footprint (shared cells survive)', () => {
    const t = new VisibilityTracker()
    // Two barracks disks (r=7) overlap by 69 cells: demolishing the tower
    // must NOT remove cells the barracks still covers.
    const tower = building('b1', 20.5, 20.5, 'barracks', 'neutral_ai')
    const barracks = building('b2', 26.5, 20.5, 'barracks', 'neutral_ai')
    t.sync([tower, barracks])
    const both = t.snapshot().get('neutral_ai')!
    expect(both.size).toBe(149 + 149 - 69)
    t.sync([barracks]) // tower demolished
    const after = t.snapshot().get('neutral_ai')!
    expect(after.has('26_20')).toBe(true) // barracks center
    expect(after.has('14_20')).toBe(false) // only the tower covered it
    expect(after.size).toBe(149)
  })

  it('faction isolation: sets are per faction', () => {
    const t = new VisibilityTracker()
    t.sync([unit('p', 10.5, 10.5, 'player_1'), unit('e', 60.5, 60.5, 'neutral_ai')])
    const snap = t.snapshot()
    expect(snap.get('player_1')!.has('10_10')).toBe(true)
    expect(snap.get('player_1')!.has('60_60')).toBe(false)
    expect(snap.get('neutral_ai')!.has('60_60')).toBe(true)
    expect(snap.get('neutral_ai')!.has('10_10')).toBe(false)
  })

  it('reset clears everything and re-sync behaves like a first sync', () => {
    const t = new VisibilityTracker()
    t.sync([unit('u', 5.5, 5.5)])
    t.reset()
    expect(t.snapshot().size).toBe(0)
    expect(t.sync([unit('u', 5.5, 5.5)])).toBe(true)
  })

  it('determinism: identical rosters produce identical snapshots', () => {
    const roster = [
      unit('a', 10.5, 10.5),
      unit('b', 12.5, 11.5, 'neutral_ai'),
      building('c', 30.5, 30.5, 'towncenter', 'neutral_ai'),
    ]
    const t1 = new VisibilityTracker()
    const t2 = new VisibilityTracker()
    t1.sync(roster)
    t2.sync(roster)
    const s1 = t1.snapshot()
    const s2 = t2.snapshot()
    expect([...s1.keys()].sort()).toEqual([...s2.keys()].sort())
    for (const [f, set] of s1) {
      expect([...set].sort()).toEqual([...s2.get(f)!].sort())
    }
  })
})

describe('isEntityRendered (#80 consumer gate)', () => {
  const vis = new Set(['10_10', '10_11', '11_10'])

  it('fog off → everything renders', () => {
    expect(isEntityRendered(false, vis, unit('u', 90.5, 90.5, 'neutral_ai'))).toBe(true)
  })

  it('own faction always renders', () => {
    expect(isEntityRendered(true, vis, unit('u', 90.5, 90.5, 'player_1'))).toBe(true)
  })

  it('enemy inside vision renders, outside vision does not', () => {
    expect(isEntityRendered(true, vis, unit('e', 10.5, 10.5, 'neutral_ai'))).toBe(true)
    expect(isEntityRendered(true, vis, unit('e', 90.5, 90.5, 'neutral_ai'))).toBe(false)
  })

  it('enemy building outside vision does not render', () => {
    expect(isEntityRendered(true, vis, building('b', 50.5, 50.5, 'barracks', 'neutral_ai'))).toBe(false)
    expect(isEntityRendered(true, vis, building('b', 10.5, 10.5, 'barracks', 'neutral_ai'))).toBe(true)
  })

  // Note: resource nodes are drawn by StaticLayer (baked), never through
  // UnitsLayer/BuildingsLayer — the minimap opts them out explicitly.
})