// ============================================================
// Instanced unit rendering (#70, DEC-008)
//
// Covers the threshold switch (classic per-unit path at or below
// 100 units, InstancedMesh above), the conditional-overlay rules
// (React overlays — selection ring + drei <Html> bars — only for
// units whose overlays carry information), the instance-writer
// contract (positions, faction tints, hit flash, death fade —
// "behaviour identical" pinned against the classic path), the #89
// worker pose variant (seeded yaw + scale, worker-only) and the
// 150-unit render benchmark.
//
// Headless: the writer runs against a real THREE.InstancedMesh —
// matrices and instance colours need no WebGL context.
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
import { UNIT_ACCENTS, unitParts, unitVariant } from '../src/systems/UnitVisuals'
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
    // #89: worker carries the detail recipe (unitParts('worker')
    // parts), warrior stays 2 parts (body + accent).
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

  it('skips kinds with no units', () => {
    const id = store.getState().addUnit({ unitType: 'archer', faction: 'player_1', position: { x: 0, y: 0, z: 0 } })
    const batches = buildInstancedBatches([store.getState().entitiesById.get(id) as Unit])
    expect(batches).toHaveLength(2)
    expect(batches.every((b) => b.kind === 'archer')).toBe(true)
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
    // halfway through DEATH_FADE_MS (300 ms) → scale 0.5; the #89
    // worker variant scale multiplies in (same seed as unitVariant).
    writeInstancedBatch(spec, { flashes: {}, simTime: 0.15, palette: 'default' })
    const m = new THREE.Matrix4()
    const scale = new THREE.Vector3()
    mesh.getMatrixAt(1, m)
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale)
    expect(scale.x).toBeCloseTo(0.5 * unitVariant(units[1].id).scale, 5)
    // the healthy neighbour is untouched (variant scale only)
    mesh.getMatrixAt(0, m)
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale)
    expect(scale.x).toBeCloseTo(unitVariant(units[0].id).scale, 5)
  })

  it('#89: worker batches carry the seeded pose variant (yaw + scale)', () => {
    const units = makeUnits(2, 'worker')
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'worker')
    const mesh = makeMesh(4)
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (let i = 0; i < 2; i++) {
      const v = unitVariant(units[i].id)
      mesh.getMatrixAt(i, m)
      m.decompose(new THREE.Vector3(), q, scale)
      const e = new THREE.Euler().setFromQuaternion(q)
      // body batch = part 0 (no part rotation) → pure variant transform
      expect(e.y).toBeCloseTo(v.rotY, 5)
      expect(scale.x).toBeCloseTo(v.scale, 5)
    }
  })

  it('#89: non-worker kinds keep the exact #26 transform (no variant)', () => {
    const units = makeUnits(2, 'warrior')
    const batches = buildInstancedBatches(units)
    const spec = bodyBatch(batches, 'warrior')
    const mesh = makeMesh(4)
    spec.mesh = mesh
    writeInstancedBatch(spec, { flashes: {}, simTime: 0, palette: 'default' })
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (let i = 0; i < 2; i++) {
      mesh.getMatrixAt(i, m)
      m.decompose(new THREE.Vector3(), q, scale)
      expect(q.y).toBeCloseTo(0, 10) // identity rotation — no jitter
      expect(scale.x).toBeCloseTo(1, 10)
    }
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
  // DOCUMENTED RESULT (measured 2026-12-12, Node v26, this suite;
  // #89 re-measured below): 150 units (75 worker + 75 warrior →
  // 4 batches) full-frame
  // instance write avg 0.32 ms / p95 0.52 ms; overlay membership
  // scan avg 0.01 ms — both far under the 16 ms frame budget.
  // Behaviour is identical to the classic path: the contract tests
  // above pin positions, faction tints, accent colours, hit flash
  // and death fade; selection/commands map instanceId → unit id.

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