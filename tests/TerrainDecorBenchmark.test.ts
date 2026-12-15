// ============================================================
// #103 acceptance criterion "Benchmark im Budget": a real instancing
// benchmark for the new deco layers, analog to the #70 render benchmark
// (tests/InstancedUnits.test.ts). Headless: the instance writer runs against
// real THREE.InstancedMesh objects — matrices and instance colours need no
// WebGL context, so this measures the layer's actual per-frame work rather
// than only the draw-call count.
//
// Measured on this runner (Node v26, vitest, 200 iterations, worst case =
// 128x128 map at the enforced 1500-instance budget): planner ~1.5 ms,
// full-frame instance write across all layers avg ~0.5 ms / p95 ~0.8 ms.
// The thresholds are generous on purpose — CI runners are noisier, so the
// gate must catch a real regression (e.g. per-instance work moving into a
// per-frame driver) without failing on scheduling noise.
// ============================================================
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { performance } from 'node:perf_hooks'
import { TerrainGenerator } from '../src/systems/TerrainGenerator'
import {
  planDecor,
  DECOR_BUDGET,
  FLOWER_PALETTE,
  groupByVariant,
  planByKind,
  decorTotal,
  countDrawCalls,
  type DecorItem,
  type DecorKind,
} from '../src/systems/TerrainDecor'
import { writeInstances } from '../src/components/TerrainDecor'

const ITERATIONS = 200
const WRITE_BUDGET_MS = 8
const PLAN_BUDGET_MS = 25

/** Layer table mirroring src/components/TerrainDecor.tsx (one mesh per material). */
const LAYERS: { kind: DecorKind; baseY: number; flatTop: boolean; colors?: readonly string[] }[] = [
  { kind: 'relief', baseY: 0.5, flatTop: true },
  { kind: 'foothill', baseY: 0.5, flatTop: true }, // #101: like relief, one mesh
  { kind: 'rock', baseY: 0.25, flatTop: false },
  { kind: 'tuft', baseY: 0.3, flatTop: true },
  { kind: 'bush', baseY: 0.2, flatTop: false },
  { kind: 'flower', baseY: 0.12, flatTop: false, colors: FLOWER_PALETTE },
  { kind: 'stump', baseY: 0.15, flatTop: false },
  { kind: 'fallenTree', baseY: 0.14, flatTop: false },
]

function stats(samples: number[]): { avg: number; p95: number } {
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length
  const p95 = [...samples].sort((a, b) => a - b)[Math.floor(samples.length * 0.95)]
  return { avg, p95 }
}

interface MeshGroup {
  kind: DecorKind
  mesh: THREE.InstancedMesh
  items: DecorItem[]
  baseY: number
  flatTop: boolean
  colors?: readonly string[]
}

/** One InstancedMesh per material — exactly the meshes the React layer opens. */
function buildGroups(plan: ReturnType<typeof planDecor>): MeshGroup[] {
  const buckets = planByKind(plan)
  const groups: MeshGroup[] = []
  for (const layer of LAYERS) {
    // Bushes split by seeded composition variant: one mesh per silhouette.
    const variants = layer.kind === 'bush' ? groupByVariant(buckets.bush) : [{ variant: 0, items: buckets[layer.kind] }]
    for (const group of variants) {
      if (group.items.length === 0) continue
      groups.push({
        kind: layer.kind,
        mesh: new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), group.items.length),
        items: group.items,
        baseY: layer.baseY,
        flatTop: layer.flatTop,
        colors: layer.colors,
      })
    }
  }
  return groups
}

describe('Terrain deco instancing benchmark (#103, DEC-008)', () => {
  const plan = planDecor(new TerrainGenerator(128, 1, 424242))

  it('worst-case plan stays inside the total deco budget and the draw-call cap', () => {
    expect(decorTotal(plan)).toBeLessThanOrEqual(DECOR_BUDGET.maxDecoTotal)
    expect(countDrawCalls(plan)).toBeLessThanOrEqual(DECOR_BUDGET.maxDrawCalls)
  })

  it('plans a full 128x128 map well under the frame budget', () => {
    const t = new TerrainGenerator(128, 1, 424242) // grid built once, outside the measured part
    for (let i = 0; i < 20; i++) planDecor(t)
    const samples: number[] = []
    for (let i = 0; i < ITERATIONS; i++) {
      const t0 = performance.now()
      planDecor(t)
      samples.push(performance.now() - t0)
    }
    const s = stats(samples)
    console.log(`#103 benchmark: planDecor 128x128 (16384 cells) avg ${s.avg.toFixed(3)} ms / p95 ${s.p95.toFixed(3)} ms (budget ${PLAN_BUDGET_MS} ms)`)
    expect(s.avg).toBeLessThan(PLAN_BUDGET_MS)
    expect(s.p95).toBeLessThan(PLAN_BUDGET_MS)
  })

  it('writes a full instanced frame over all new layers under the frame budget', () => {
    const groups = buildGroups(plan)
    // The benchmark must be real, not vacuous: one mesh per material, instances present.
    expect(groups.length).toBe(countDrawCalls(plan))
    expect(groups.length).toBeLessThanOrEqual(DECOR_BUDGET.maxDrawCalls)
    const instances = groups.reduce((s, g) => s + g.items.length, 0)
    expect(instances).toBe(decorTotal(plan) + plan.relief.length + plan.foothills.length)
    expect(instances).toBeGreaterThan(1000)

    // JIT warm-up
    for (let i = 0; i < 50; i++) for (const g of groups) writeInstances(g.mesh, g.items, 1, g.baseY, g.flatTop, g.colors)

    const samples: number[] = []
    for (let i = 0; i < ITERATIONS; i++) {
      const t0 = performance.now()
      for (const g of groups) writeInstances(g.mesh, g.items, 1, g.baseY, g.flatTop, g.colors)
      samples.push(performance.now() - t0)
    }
    const s = stats(samples)
    console.log(
      `#103 benchmark: ${instances} instances over ${groups.length} InstancedMeshes — full-frame write ` +
        `avg ${s.avg.toFixed(3)} ms / p95 ${s.p95.toFixed(3)} ms (budget ${WRITE_BUDGET_MS} ms)`,
    )

    expect(s.avg).toBeLessThan(WRITE_BUDGET_MS)
    expect(s.p95).toBeLessThan(WRITE_BUDGET_MS)
  })

  it('the writer actually carries the seeded variation into the instances', () => {
    const groups = buildGroups(plan)
    const flower = groups.find((g) => g.colors)
    expect(flower).toBeTruthy()
    writeInstances(flower!.mesh, flower!.items, 1, flower!.baseY, flower!.flatTop, flower!.colors)
    expect(flower!.mesh.count).toBe(flower!.items.length)

    const item = flower!.items[5]
    const m = new THREE.Matrix4()
    flower!.mesh.getMatrixAt(5, m)
    const pos = new THREE.Vector3().setFromMatrixPosition(m)
    const scale = new THREE.Vector3().setFromMatrixScale(m)
    expect(pos.x).toBeCloseTo(item.col + 0.5, 6)
    expect(pos.z).toBeCloseTo(item.row + 0.5, 6)
    expect(scale.x).toBeCloseTo(item.scale, 6)

    // Instance colour comes from the seeded palette variant, not a constant.
    const colors = flower!.mesh.instanceColor as THREE.InstancedBufferAttribute
    expect(colors).not.toBeNull()
    const expected = new THREE.Color(FLOWER_PALETTE[item.variant])
    expect(colors.getX(5)).toBeCloseTo(expected.r, 5)
    expect(colors.getY(5)).toBeCloseTo(expected.g, 5)
    expect(colors.getZ(5)).toBeCloseTo(expected.b, 5)

    // Variation is real across instances: distinct scales, distinct headings.
    const scales = new Set<number>()
    for (let i = 0; i < flower!.items.length; i++) {
      flower!.mesh.getMatrixAt(i, m)
      scales.add(Number(scale.setFromMatrixScale(m).x.toFixed(3)))
    }
    expect(scales.size).toBeGreaterThan(20)
  })
})
