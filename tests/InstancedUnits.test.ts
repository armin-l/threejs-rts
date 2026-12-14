// ============================================================
// Instanced unit rendering (#70, DEC-008)
//
// Covers the threshold switch (classic per-unit path at or below
// 100 units, InstancedMesh above), the conditional-overlay rules
// (React overlays — selection ring + drei <Html> bars — only for
// units whose overlays carry information), the instance-writer
// contract (positions, faction tints, hit flash, death fade —
// "behaviour identical" pinned against the classic path), the #91
// seeded per-unit pose variant (yaw + scale) and the
// 150-unit render benchmark.
//
// Headless: the writer runs against a real THREE.InstancedMesh —
// matrices and instance colours need no WebGL context.
//
// #90: the warrior recipe became a detailed multi-part model, so
// batch counts follow the recipe (not a fixed 2 per kind) and the
// writer applies the seeded per-unit variant pose (yaw + scale over
// the entity id) — pinned here to stay identical to the classic
// path's group transform.
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest'
import * as THREE from 'three'
import { performance } from 'node:perf_hooks'
import { createGameStore } from '../src/store/gameStore'
import type { GameStore } from './helpers/simClock'
import type { Unit } from '../src/types'
import {
  INSTANCED_THRESHOLD,
  shouldUseInstancedUnits,
  unitNeedsHpBar,
  needsBarOverlay,
  barMembershipKey,
  buildInstancedBatches,
  writeInstancedBatch,
  type InstancedBatchSpec,
  type InstancedWriteContext,
} from '../src/systems/InstancedUnits'
import { factionColorSet } from '../src/systems/FactionColors'
import {
  UNIT_ACCENTS,
  ARCHER_LEATHER,
  SAPPER_IRON,
  unitParts,
  unitVariant,
  unitVariantSeed,
} from '../src/systems/UnitVisuals'
import { startFlash, type FlashMap } from '../src/systems/HitFeedback'

const FRAME_BUDGET_MS = 16

function makeMesh(capacity: number): THREE.InstancedMesh {
  return new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial(),
    capacity,
  )
}

function bodyBatch(batches: InstancedBatchSpec[], kind: string): InstancedBatchSpec {
  const b = batches.find((x) => x.id === `${kind}:0`)
  if (!b) throw new Error(`no body batch for ${kind}`)
  return b
}

describe('DEC-008 threshold (#70)', () => {
  it('stays on the classic path at or below the threshold', () => {
    expect(shouldUseInstancedUnits(0)).toBe(false)
    // DEC-008 says ">100 units" — exactly 100 stays classic.
    expect(shouldUseInstancedUnits(INSTANCED_THRESHOLD)).toBe(false)
    expect(shouldUseInstancedUnits(99)).toBe(false)
  })

  it('switches to instanced bodies above the threshold', () => {
    expect(shouldUseInstancedUnits(101)).toBe(true)
    expect(shouldUseInstancedUnits(150)).toBe(true)
  })
})

describe('conditional overlays (#70)', () => {
  it('HP bar only for damaged units (the classic HPBar self-hides at full HP)', () => {
    expect(unitNeedsHpBar(100, 100)).toBe(false)
    expect(unitNeedsHpBar(99, 100)).toBe(true)
  })

  it('overlay membership = selected ∪ damaged ∪ gathering', () => {
    const healthyIdle = { hp: 100, maxHp: 100, action: 'idle' }
    expect(needsBarOverlay(healthyIdle, false)).toBe(false)
    expect(needsBarOverlay(healthyIdle, true)).toBe(true) // selected → ring
    expect(needsBarOverlay({ hp: 50, maxHp: 100, action: 'moving' }, false)).toBe(true) // damaged → HP bar
    expect(needsBarOverlay({ hp: 100, maxHp: 100, action: 'gathering' }, false)).toBe(true) // progress bar
  })

  it('membership key is the sorted, comma-joined id list', () => {
    const units = [
      { id: 'b', faction: 'player_1', position: { x: 0, y: 0, z: 0 }, hp: 50, maxHp: 100, action: 'idle' },
      { id: 'a', faction: 'player_1', position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100, action: 'idle' },
      { id: 'c', faction: 'player_1', position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100, action: 'idle' },
    ]
    // 'a' + 'c' selected, 'b' damaged — all three carry an overlay.
    expect(barMembershipKey(units, ['a', 'c'])).toBe('a,b,c')
    // unselected healthy units drop out entirely.
    expect(barMembershipKey(units, [])).toBe('b')
  })
})

describe('membership follows the live store (#70)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
  })
  const roster = (): Unit[] =>
    Array.from(store.getState().entitiesById.values()).filter((e) => e.type === 'unit') as Unit[]
  const membership = () =>
    barMembershipKey(roster(), store.getState().selection.selectedUnitIds)

  it('healthy idle units carry no overlays', () => {
    store.getState().addUnit({ unitType: 'worker', faction: 'player_1', position: { x: 1, y: 0, z: 1 } })
    expect(membership()).toBe('')
  })

  it('selecting mounts the ring overlay; deselecting drops it', () => {
    const id = store.getState().addUnit({ unitType: 'worker', faction: 'player_1', position: { x: 1, y: 0, z: 1 } })
    store.getState().selectUnits([id])
    expect(membership()).toBe(id)
    store.getState().selectUnits([])
    expect(membership()).toBe('')
  })

  it('damage mounts the HP bar; healing back to full drops it', () => {
    const id = store.getState().addUnit({ unitType: 'warrior', faction: 'player_1', position: { x: 1, y: 0, z: 1 } })
    store.getState().takeDamage(id, 10)
    expect(membership()).toBe(id)
    store.getState().heal(id, 1000)
    expect(membership()).toBe('')
  })
})

describe('batch construction (#70)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
  })

  it('groups the roster by kind × part with live references', () => {
    const ids: string[] = []
    for (let i = 0; i < 2; i++) {
      ids.push(store.getState().addUnit({ unitType: 'worker', faction: 'player_1', position: { x: i, y: 0, z: 0 } }))
    }
    ids.push(store.getState().addUnit({ unitType: 'warrior', faction: 'player_1', position: { x: 5, y: 0, z: 0 } }))
    const units = ids.map((id) => store.getState().entitiesById.get(id) as Unit)

    const batches = buildInstancedBatches(units)
    // #89/#90: worker AND warrior carry detailed recipes — the
    // expected batch ids follow the recipes, not fixed counts.
    const warriorParts = unitParts('warrior').length
    expect(warriorParts).toBeGreaterThanOrEqual(10)
    const expected = [
      ...unitParts('warrior').map((_, i) => `warrior:${i}`),
      ...unitParts('worker').map((_, i) => `worker:${i}`),
    ].sort()
    expect(batches.map((b) => b.id).sort()).toEqual(expected)
    const wb = bodyBatch(batches, 'worker')
    expect(wb.units).toHaveLength(2)
    expect(wb.colorMode).toBe('body')
    // #89: worker detail parts (head/arms/backpack) share the
    // faction tint — colorMode 'body', not 'accent'.
    const wDetail = batches.find((b) => b.id === 'worker:1')!
    expect(wDetail.colorMode).toBe('body')
    // every worker accent part keeps the sandy discriminator colour
    const wAccents = batches.filter((b) => b.kind === 'worker' && b.colorMode === 'accent')
    expect(wAccents.length).toBeGreaterThanOrEqual(1)
    for (const b of wAccents) expect(b.accentColor).toBe(UNIT_ACCENTS.worker)
    // live references: the writer reads current positions from these.
    expect(wb.units[0]).toBe(store.getState().entitiesById.get(ids[0]))
  })

  it('#90 warrior batches mirror every recipe part (instanced ≡ classic)', () => {
    const id = store.getState().addUnit({ unitType: 'warrior', faction: 'player_1', position: { x: 0, y: 0, z: 0 } })
    const units = [store.getState().entitiesById.get(id) as Unit]
    const batches = buildInstancedBatches(units)
    const parts = unitParts('warrior')
    expect(batches).toHaveLength(parts.length)
    expect(batches.every((b) => b.kind === 'warrior')).toBe(true)
    // Batch i draws recipe part i, in recipe order.
    for (let i = 0; i < parts.length; i++) {
      expect(batches[i].part).toEqual(parts[i])
      expect(batches[i].colorMode).toBe(parts[i].tint === 'body' ? 'body' : 'accent')
    }
    // The steel sword batch keeps the E2E discriminator colour.
    const sword = batches[parts.length - 1]
    expect(sword.accentColor).toBe(UNIT_ACCENTS.warrior)
  })

  it('skips kinds with no units', () => {
    const id = store.getState().addUnit({ unitType: 'warrior', faction: 'player_1', position: { x: 0, y: 0, z: 0 } })
    const batches = buildInstancedBatches([store.getState().entitiesById.get(id) as Unit])
    // #90: warrior carries the detailed recipe — one batch per part.
    expect(batches).toHaveLength(unitParts('warrior').length)
    expect(batches.every((b) => b.kind === 'warrior')).toBe(true)
  })

  it('#91: the detailed archer recipe yields one batch per part', () => {
    const id = store.getState().addUnit({ unitType: 'archer', faction: 'player_1', position: { x: 0, y: 0, z: 0 } })
    const batches = buildInstancedBatches([store.getState().entitiesById.get(id) as Unit])
    const parts = unitParts('archer')
    expect(batches).toHaveLength(parts.length)
    expect(batches.every((b) => b.kind === 'archer')).toBe(true)
    // part 0 = faction-tinted body prism; the leather quiver batch
    // carries ARCHER_LEATHER, the bow batch the pink discriminator.
    expect(bodyBatch(batches, 'archer').colorMode).toBe('body')
    const bow = batches.find((b) => b.id === 'archer:8')!
    expect(bow.colorMode).toBe('accent')
    expect(bow.accentColor).toBe(UNIT_ACCENTS.archer)
    const quiver = batches.find((b) => b.id === 'archer:13')!
    expect(quiver.accentColor).toBe(ARCHER_LEATHER)
  })

  it('#92: the detailed sapper recipe yields one batch per part', () => {
    const id = store.getState().addUnit({ unitType: 'sapper', faction: 'player_1', position: { x: 0, y: 0, z: 0 } })
    const batches = buildInstancedBatches([store.getState().entitiesById.get(id) as Unit])
    const parts = unitParts('sapper')
    expect(batches).toHaveLength(parts.length)
    expect(batches.every((b) => b.kind === 'sapper')).toBe(true)
    // part 0 = faction-tinted body prism; the violet barrel batch
    // keeps the E2E discriminator (#8E44AD), the iron details
    // (helmet, hoops, plug, fuse) carry SAPPER_IRON.
    expect(bodyBatch(batches, 'sapper').colorMode).toBe('body')
    const barrel = batches.find((b) => b.id === 'sapper:9')!
    expect(barrel.colorMode).toBe('accent')
    expect(barrel.accentColor).toBe(UNIT_ACCENTS.sapper)
    const fuse = batches.find((b) => b.id === 'sapper:13')!
    expect(fuse.accentColor).toBe(SAPPER_IRON)
  })
})

describe('instance writer contract (#70 — behaviour identical)', () => {
  let store: GameStore
  beforeEach(() => {
    store = createGameStore()
  })

  function makeUnits(n: number, kind: 'worker' | 'warrior'): Unit[] {
    const out: Unit[] = []
    for (let i = 0; i < n; i++) {
      const id = store.getState().addUnit({ unitType: kind, faction: 'player_1', position: { x: i, y: 0, z: 0 } })
      out.push(store.getState().entitiesById.get(id) as Unit)
    }
    return out
  }

  it('writes unit positions + faction tints; ids map instanceId → unit', () => {
    const units = makeUnits(3, 'worker')
    units[0].position = { x: 5, y: 0, z: -7 }
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'worker')
    const mesh = makeMesh(8)
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })

    expect(mesh.count).toBe(3)
    expect(spec.ids).toEqual(units.map((u) => u.id))
    const m = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    mesh.getMatrixAt(0, m)
    m.decompose(pos, new THREE.Quaternion(), new THREE.Vector3())
    expect(pos.x).toBe(5)
    expect(pos.z).toBe(-7)
    // faction tint on the instance colour (player_1, default palette)
    const expected = new THREE.Color(factionColorSet('player_1', 'default').unit)
    const arr = mesh.instanceColor!.array as Float32Array
    expect(arr[0]).toBeCloseTo(expected.r, 5)
    expect(arr[1]).toBeCloseTo(expected.g, 5)
    expect(arr[2]).toBeCloseTo(expected.b, 5)
  })

  it('accent batches keep their recipe tool colour', () => {
    const units = makeUnits(1, 'worker')
    const batches = buildInstancedBatches(units)
    // #89: the worker's first accent part is no longer part 1 (the
    // detail parts sit in between) — find it by colour mode.
    const spec = batches.find((b) => b.kind === 'worker' && b.colorMode === 'accent')!
    const mesh = makeMesh(4)
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
    const expected = new THREE.Color(UNIT_ACCENTS.worker)
    const arr = mesh.instanceColor!.array as Float32Array
    expect(arr[0]).toBeCloseTo(expected.r, 5)
  })

  it('#28 hit flash whitens the instance colour', () => {
    const units = makeUnits(2, 'worker')
    const flashes: FlashMap = startFlash({}, units[0].id, 0)
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'worker')
    const mesh = makeMesh(4)
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes, simTime: 0, palette: 'default' })
    const arr = mesh.instanceColor!.array as Float32Array
    // flash = 1 at the hit instant → fully whitened instance.
    expect(arr[0]).toBeCloseTo(1, 5)
    expect(arr[1]).toBeCloseTo(1, 5)
    expect(arr[2]).toBeCloseTo(1, 5)
  })

  it('#28 death fade shrinks the instance (scale contract)', () => {
    const units = makeUnits(2, 'worker')
    units[1].dying = true
    units[1].dyingAt = 0
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'worker')
    const mesh = makeMesh(4)
    spec.mesh = mesh
    // halfway through DEATH_FADE_MS (300 ms) → fade 0.5, times the
    // per-unit #91 variant scale.
    writeInstancedBatch(spec, { flashes: {}, simTime: 0.15, palette: 'default' })
    const m = new THREE.Matrix4()
    const scale = new THREE.Vector3()
    const vDying = unitVariant(unitVariantSeed(units[1].id))
    const vHealthy = unitVariant(unitVariantSeed(units[0].id))
    mesh.getMatrixAt(1, m)
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale)
    expect(scale.x).toBeCloseTo(0.5 * vDying.scale, 5)
    // the healthy neighbour is untouched (only its variant scale)
    mesh.getMatrixAt(0, m)
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale)
    expect(scale.x).toBeCloseTo(vHealthy.scale, 5)
  })

  it('#91: the writer applies the seeded variant pose (yaw + scale)', () => {
    const units = makeUnits(2, 'worker')
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'worker')
    const mesh = makeMesh(4)
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
    for (let i = 0; i < units.length; i++) {
      const v = unitVariant(unitVariantSeed(units[i].id))
      const m = new THREE.Matrix4()
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scale = new THREE.Vector3()
      mesh.getMatrixAt(i, m)
      m.decompose(pos, quat, scale)
      // pure yaw around +Y → quaternion (0, sin(yaw/2), 0, cos(yaw/2))
      expect(quat.y).toBeCloseTo(Math.sin(v.yaw / 2), 5)
      expect(quat.w).toBeCloseTo(Math.cos(v.yaw / 2), 5)
      expect(scale.x).toBeCloseTo(v.scale, 5)
      expect(pos.x).toBeCloseTo(units[i].position.x, 5)
    }
    // deterministic: a second write reproduces the same matrices.
    const before = new THREE.Matrix4()
    mesh.getMatrixAt(0, before)
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
    const after = new THREE.Matrix4()
    mesh.getMatrixAt(0, after)
    expect(after.equals(before)).toBe(true)
  })

  it('#92 regression: variant cache is WeakMap-keyed — removed units stop mattering, replacements derive their own id-seeded pose', () => {
    // Copilot review on PR #110: the old module-level Map<string, …>
    // keyed on the entity id never evicted entries — every unit that
    // ever rendered through the instanced path kept id + pose for the
    // rest of the session (unbounded growth under spawn/loss churn).
    // The cache is now WeakMap-keyed on the live unit object: a
    // removed unit's entry dies with it, and a replacement unit
    // (uid() mints a new id after a death) derives its pose from ITS
    // id — deterministically, matching the classic path (DEC-008).
    const decompose = (mesh: THREE.InstancedMesh, i: number) => {
      const m = new THREE.Matrix4()
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scale = new THREE.Vector3()
      mesh.getMatrixAt(i, m)
      m.decompose(pos, quat, scale)
      const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ')
      return { yaw: euler.y, scale: scale.x }
    }
    const renderFirst = (u: Unit) => {
      const spec = bodyBatch(buildInstancedBatches([u]), 'worker')
      const mesh = makeMesh(4)
      spec.mesh = mesh
      writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
      return decompose(mesh, 0)
    }

    const first = makeUnits(1, 'worker')[0]
    const firstId = first.id
    const poseFirst = renderFirst(first)
    const expectedFirst = unitVariant(unitVariantSeed(firstId))
    expect(poseFirst.yaw).toBeCloseTo(expectedFirst.yaw, 5)
    expect(poseFirst.scale).toBeCloseTo(expectedFirst.scale, 5)

    // Normal death cleanup: the unit leaves entitiesById — its cache
    // entry dies with the object (WeakMap), so nothing keyed on the
    // removed unit can resurface in later frames.
    store.getState().entitiesById.delete(firstId)

    // Replacement unit (as uid() mints after a death): new object,
    // new id — pose must come from the replacement's own id, not any
    // stale entry of the removed unit.
    const replacement = makeUnits(1, 'worker')[0]
    expect(replacement.id).not.toBe(firstId)
    const poseRepl = renderFirst(replacement)
    const expectedRepl = unitVariant(unitVariantSeed(replacement.id))
    expect(poseRepl.yaw).toBeCloseTo(expectedRepl.yaw, 5)
    expect(poseRepl.scale).toBeCloseTo(expectedRepl.scale, 5)

    // Same id on a fresh object still yields the same pose (cache is
    // keyed per object but seeded per id — deterministic across
    // respawns and frame loops; DEC-008 parity with the classic path).
    const sameIdClone: Unit = { ...replacement, id: firstId }
    const poseClone = renderFirst(sameIdClone)
    expect(poseClone.yaw).toBeCloseTo(expectedFirst.yaw, 5)
    expect(poseClone.scale).toBeCloseTo(expectedFirst.scale, 5)
  })

  it('#90 per-unit variant pose: seeded yaw + scale from the entity id', () => {
    const units = makeUnits(3, 'warrior')
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'warrior')
    const mesh = makeMesh(4)
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
    const m = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (let i = 0; i < units.length; i++) {
      const expected = unitVariant(unitVariantSeed(units[i].id))
      mesh.getMatrixAt(i, m)
      m.decompose(pos, quat, scale)
      // yaw around the unit's vertical axis (body part 0 has no
      // own rotation, so the decomposed Y-yaw IS the variant yaw).
      const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ')
      expect(euler.y, `unit ${i} yaw`).toBeCloseTo(expected.yaw, 5)
      expect(scale.x, `unit ${i} scale`).toBeCloseTo(expected.scale, 5)
      expect(scale.y).toBeCloseTo(expected.scale, 5)
      expect(scale.z).toBeCloseTo(expected.scale, 5)
      // deterministic: same id → same pose, frame after frame.
      writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
      mesh.getMatrixAt(i, m)
      const quat2 = new THREE.Quaternion()
      m.decompose(pos, quat2, scale)
      expect(quat2.y).toBeCloseTo(quat.y, 10)
    }
  })

  it('#90 regression: variant cache is WeakMap-keyed — replacement units get their own id-derived pose (no stale entries)', () => {
    // Copilot review on PR #108: the old module-level Map<string, …>
    // grew with every historical spawn (uid() mints new ids for
    // replacements). The WeakMap must key on the live unit object:
    // a removed unit's entry stops mattering once the object is
    // gone, and a replacement unit derives its pose from ITS id —
    // deterministically, matching the classic path (DEC-008).
    const first = makeUnits(1, 'warrior')[0]
    const firstId = first.id
    const batches1 = buildInstancedBatches([first])
    const spec1 = bodyBatch(batches1, 'warrior')
    const mesh1 = makeMesh(4)
    spec1.mesh = mesh1
    writeInstancedBatch(spec1, { flashes: {}, simTime: 0, palette: 'default' })

    // Replacement unit (as uid() mints after a death): new object,
    // new id — pose must come from the replacement's own id.
    const replacement = makeUnits(1, 'warrior')[0]
    expect(replacement.id).not.toBe(firstId)
    const batches2 = buildInstancedBatches([replacement])
    const spec2 = bodyBatch(batches2, 'warrior')
    const mesh2 = makeMesh(4)
    spec2.mesh = mesh2
    writeInstancedBatch(spec2, { flashes: {}, simTime: 0, palette: 'default' })

    const m = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    const expectedRepl = unitVariant(unitVariantSeed(replacement.id))
    mesh2.getMatrixAt(0, m)
    m.decompose(pos, quat, scale)
    const euler = new THREE.Euler().setFromQuaternion(quat, 'YXZ')
    expect(euler.y).toBeCloseTo(expectedRepl.yaw, 5)
    expect(scale.x).toBeCloseTo(expectedRepl.scale, 5)

    // Same id on a fresh object still yields the same pose (cache is
    // keyed per object but seeded per id — deterministic across
    // respawns and frame loops).
    const sameIdClone: Unit = { ...replacement, id: firstId }
    const batches3 = buildInstancedBatches([sameIdClone])
    const spec3 = bodyBatch(batches3, 'warrior')
    const mesh3 = makeMesh(4)
    spec3.mesh = mesh3
    writeInstancedBatch(spec3, { flashes: {}, simTime: 0, palette: 'default' })
    mesh3.getMatrixAt(0, m)
    m.decompose(pos, quat, scale)
    const expectedFirst = unitVariant(unitVariantSeed(firstId))
    const euler3 = new THREE.Euler().setFromQuaternion(quat, 'YXZ')
    expect(euler3.y).toBeCloseTo(expectedFirst.yaw, 5)
    expect(scale.x).toBeCloseTo(expectedFirst.scale, 5)
  })

  it('clamps to the mesh capacity — a stale (smaller) mesh never overflows', () => {
    const units = makeUnits(3, 'worker')
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'worker')
    const mesh = makeMesh(2) // stale capacity
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
    expect(mesh.count).toBe(2)
    expect(spec.ids).toHaveLength(2)
  })
})

describe('150-unit render benchmark (#70, DEC-008)', () => {
  // DOCUMENTED RESULT (measured 2026-12-14, Node v26, this suite,
  // after the #89 worker + #90 warrior detail recipes): 150 units
  // (75 worker + 75 warrior → 9 + 12 = 21 batches) full-frame
  // instance write avg 2.20 ms / p95 5.07 ms; overlay membership
  // scan avg 0.02 ms — still ~3–7× headroom under the 16 ms frame
  // budget. (History: pre-#89/#90 4 batches avg 0.32 / p95 0.52;
  // #91 variant poses 0.49 / 0.64; #89 alone 11 batches 0.84 /
  // 1.29; #90 alone 14 batches 1.05 / 1.76.)
  // Behaviour is identical to the classic path: the contract tests
  // above pin positions, faction tints, accent colours, hit flash,
  // death fade and the variant pose; selection/commands map
  // instanceId → unit id.

  it('writes a full 150-unit frame under the 16 ms budget', () => {
    const store = createGameStore()
    const units: Unit[] = []
    for (let i = 0; i < 150; i++) {
      const kind = i % 2 === 0 ? 'worker' : 'warrior'
      const id = store.getState().addUnit({
        unitType: kind,
        faction: 'player_1',
        position: { x: 5 + (i % 40), y: 0, z: 5 + Math.floor(i / 40) },
      })
      units.push(store.getState().entitiesById.get(id) as Unit)
    }
    expect(units).toHaveLength(150)
    // DEC-008 threshold reached → instanced mode is active.
    expect(shouldUseInstancedUnits(units.length)).toBe(true)

    const batches = buildInstancedBatches(units)
    for (const b of batches) b.mesh = makeMesh(b.units.length)
    const ctx: InstancedWriteContext = { flashes: {}, simTime: 5, palette: 'default' }

    // JIT warm-up
    for (let i = 0; i < 50; i++) for (const b of batches) writeInstancedBatch(b, ctx)

    const samples: number[] = []
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now()
      for (const b of batches) writeInstancedBatch(b, ctx)
      samples.push(performance.now() - t0)
    }
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length
    const p95 = [...samples].sort((a, b) => a - b)[Math.floor(samples.length * 0.95)]
    console.log(
      `#70 benchmark: 150 units → ${batches.length} batches, full-frame instance write ` +
        `avg ${avg.toFixed(3)} ms / p95 ${p95.toFixed(3)} ms (budget ${FRAME_BUDGET_MS} ms)`,
    )

    // Overlay-membership scan (gates the React overlays; runs per
    // store update above the threshold — #36: never per tick).
    const selected = store.getState().selection.selectedUnitIds
    const memT0 = performance.now()
    for (let i = 0; i < 200; i++) barMembershipKey(units, selected)
    const memAvg = (performance.now() - memT0) / 200
    console.log(`#70 benchmark: overlay membership scan avg ${memAvg.toFixed(3)} ms`)

    expect(avg).toBeLessThan(FRAME_BUDGET_MS)
    expect(p95).toBeLessThan(FRAME_BUDGET_MS)
  })
})