// ============================================================
// #81 — Terrain decor planner. Acceptance criteria: pure planner,
// deterministic per seed, density inside the DEC-008 budget caps,
// cell-type discipline (tufts only on grass, rocks only on
// mountain, relief exactly on mountain cells, nothing on water),
// and no logic coupling — passability stays grid-based.
// #103 adds the new grass-biome kinds (bush, flower, stump, fallen
// tree), per-instance variation and the draw-call budget.
// ============================================================
import { describe, it, expect } from 'vitest'
import { TerrainGenerator } from '../src/systems/TerrainGenerator'
import {
  planDecor,
  DECOR_BUDGET,
  GRASS_RULES,
  ROCK_RULE,
  FLOWER_PALETTE,
  DECOR_GROUPS,
  countDrawCalls,
  planByKind,
  groupByVariant,
  DEFAULT_CAPS,
  decorTotal,
  type DecorKind,
} from '../src/systems/TerrainDecor'

const SEEDS = [7, 42, 1337, 424242, 777777]
const NEW_KINDS: DecorKind[] = ['bush', 'flower', 'stump', 'fallenTree']
const ALL_KINDS: DecorKind[] = ['tuft', 'rock', 'relief', ...NEW_KINDS]

const CAPS: Record<DecorKind, number> = {
  tuft: DECOR_BUDGET.maxTufts,
  rock: DECOR_BUDGET.maxRocks,
  relief: Infinity, // bounded by the grid, not by a density cap (DEC-019)
  foothill: Infinity, // #101: terrain-like like relief — bounded by the grid
  bush: DECOR_BUDGET.maxBushes,
  flower: DECOR_BUDGET.maxFlowers,
  stump: DECOR_BUDGET.maxStumps,
  fallenTree: DECOR_BUDGET.maxFallenTrees,
}

const ruleFor = (kind: DecorKind) => (kind === 'rock' ? ROCK_RULE : GRASS_RULES.find((r) => r.kind === kind))

describe('TerrainDecor planner — seeded deco (#81)', () => {
  it('is deterministic: the same seed always plans the same decoration', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      expect(planDecor(t)).toEqual(planDecor(t))
    }
  })

  it('respects cell-type discipline (tufts on grass, rocks + relief on mountain)', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      const cells = t.snapshot()
      const plan = planDecor(t)
      for (const item of plan.tufts) expect(cells[item.row][item.col].type).toBe('grass')
      for (const item of plan.rocks) expect(cells[item.row][item.col].type).toBe('mountain')
      for (const item of plan.relief) expect(cells[item.row][item.col].type).toBe('mountain')
    }
  })

  it('mountain cells get relief exactly once, water cells get nothing', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      const cells = t.snapshot()
      const plan = planDecor(t)
      let mountains = 0
      for (const row of cells) {
        for (const cell of row) {
          if (cell.type === 'mountain') mountains++
        }
      }
      expect(plan.relief.length).toBe(mountains) // every mountain cell is raised
      const keys = new Set(plan.relief.map((i) => i.row + '_' + i.col))
      expect(keys.size).toBe(plan.relief.length) // exactly once per cell
      const decorated = new Set(ALL_KINDS.flatMap((k) => planByKind(plan)[k].map((i) => i.row + '_' + i.col)))
      for (let r = 0; r < 40; r++) {
        for (let c = 0; c < 40; c++) {
          if (cells[r][c].type === 'water') expect(decorated.has(r + '_' + c)).toBe(false)
        }
      }
    }
  })

  it('stays inside the DEC-008 performance budget but actually decorates', () => {
    for (const seed of SEEDS) {
      const plan = planDecor(new TerrainGenerator(40, 1, seed))
      expect(plan.tufts.length).toBeLessThanOrEqual(DECOR_BUDGET.maxTufts)
      expect(plan.rocks.length).toBeLessThanOrEqual(DECOR_BUDGET.maxRocks)
      expect(plan.tufts.length).toBeGreaterThan(0)
      for (const item of plan.relief) {
        expect(item.scale).toBeGreaterThanOrEqual(DECOR_BUDGET.reliefMin)
        expect(item.scale).toBeLessThanOrEqual(DECOR_BUDGET.reliefMax)
      }
    }
  })

  it('seed-driven: different seeds produce different decoration', () => {
    const a = planDecor(new TerrainGenerator(40, 1, 1337))
    const b = planDecor(new TerrainGenerator(40, 1, 424242))
    expect(a).not.toEqual(b)
  })
})

describe('TerrainDecor planner — new deco kinds and variation (#103)', () => {
  it('the new kinds are deterministic too (same seed, same plan)', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      expect(planByKind(planDecor(t))).toEqual(planByKind(planDecor(t)))
    }
  })

  it('biome discipline: bush/flower/stump/fallen tree only on grass, never on water', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      const cells = t.snapshot()
      const buckets = planByKind(planDecor(t))
      for (const kind of NEW_KINDS) {
        for (const item of buckets[kind]) {
          expect(cells[item.row][item.col].type).toBe('grass')
        }
      }
    }
  })

  it('at most one decoration per grass cell — instances never stack on one tile', () => {
    for (const seed of SEEDS) {
      const buckets = planByKind(planDecor(new TerrainGenerator(40, 1, seed)))
      const grassItems = ['tuft', ...NEW_KINDS].flatMap((k) => buckets[k as DecorKind])
      const keys = new Set(grassItems.map((i) => i.row + '_' + i.col))
      expect(grassItems.length).toBeGreaterThan(0)
      expect(keys.size).toBe(grassItems.length)
    }
  })

  it('every new kind appears, respects its cap and follows the rule weight', () => {
    let grassRolls = 0
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      grassRolls += t.snapshot().flat().filter((cell) => cell.type === 'grass').length
    }
    const total = new Map<DecorKind, number>()
    for (const seed of SEEDS) {
      const buckets = planByKind(planDecor(new TerrainGenerator(40, 1, seed)))
      for (const kind of [...NEW_KINDS, 'tuft']) {
        expect(buckets[kind].length).toBeLessThanOrEqual(CAPS[kind])
        expect(buckets[kind].length).toBeGreaterThan(0)
        total.set(kind, (total.get(kind) ?? 0) + buckets[kind].length)
      }
    }
    for (const kind of [...NEW_KINDS, 'tuft']) {
      const share = (total.get(kind) ?? 0) / (grassRolls * (ruleFor(kind) as { density: number }).density)
      expect(share).toBeGreaterThan(0.7)
      expect(share).toBeLessThan(1.3)
    }
    // The new grass deco is a real share of the grass decoration, not a rounding error.
    const newTotal = NEW_KINDS.reduce((s, k) => s + (total.get(k) ?? 0), 0)
    expect(newTotal).toBeGreaterThan(total.get('tuft') ?? 0)
  })

  it('variation is seeded and non-constant: heading, tilt, scale, variant', () => {
    for (const seed of SEEDS) {
      const buckets = planByKind(planDecor(new TerrainGenerator(40, 1, seed)))
      for (const kind of ALL_KINDS) {
        const rule = ruleFor(kind)
        if (!rule) continue
        for (const item of buckets[kind]) {
          expect(item.heading).toBeGreaterThanOrEqual(0)
          expect(item.heading).toBeLessThan(Math.PI * 2)
          expect(item.scale).toBeGreaterThanOrEqual(rule.scaleMin)
          expect(item.scale).toBeLessThanOrEqual(rule.scaleMax)
          expect(item.tilt).toBeGreaterThanOrEqual(rule.tiltBase)
          expect(item.tilt).toBeLessThanOrEqual(rule.tiltBase + rule.tiltMax)
          expect(Number.isInteger(item.variant)).toBe(true)
          expect(item.variant).toBeLessThan(rule.variants)
        }
      }
      // Rows must not read as one repeated stamp: variation is spread per seed.
      expect(new Set(buckets.bush.map((i) => i.variant)).size).toBeGreaterThan(1)
      expect(new Set(buckets.flower.map((i) => i.variant)).size).toBeGreaterThan(1)
      expect(new Set(buckets.flower.map((i) => Math.round(i.heading * 100))).size).toBeGreaterThan(20)
      expect(new Set(buckets.bush.map((i) => Math.round(i.scale * 1000))).size).toBeGreaterThan(20)
      expect(new Set(buckets.stump.map((i) => Math.round(i.tilt * 1000))).size).toBeGreaterThan(10)
    }
  })

  it('flower variants index the palette, so one mesh paints all of them', () => {
    for (const seed of SEEDS) {
      const buckets = planByKind(planDecor(new TerrainGenerator(40, 1, seed)))
      for (const item of buckets.flower) expect(FLOWER_PALETTE[item.variant]).toBeTruthy()
      expect(DECOR_GROUPS.flower).toBe(1) // instance colours, not one mesh per colour
    }
  })

  it('draw-call budget: one InstancedMesh per material, never above the cap', () => {
    for (const seed of SEEDS) {
      const plan = planDecor(new TerrainGenerator(40, 1, seed))
      expect(countDrawCalls(plan)).toBeLessThanOrEqual(DECOR_BUDGET.maxDrawCalls)
      for (const group of groupByVariant(plan.bushes)) {
        expect(group.items.length).toBeGreaterThan(0)
        expect(group.variant).toBeLessThan(DECOR_GROUPS.bush)
      }
    }
  })

  it('caps really truncate on the largest map preset (DEC-015: 128x128)', () => {
    const plan = planDecor(new TerrainGenerator(128, 1, 424242))
    const buckets = planByKind(plan)
    for (const kind of ALL_KINDS) expect(buckets[kind].length).toBeLessThanOrEqual(CAPS[kind])
    expect(buckets.tuft.length).toBe(DECOR_BUDGET.maxTufts) // the cap binds on a full-size map
    expect(countDrawCalls(plan)).toBeLessThanOrEqual(DECOR_BUDGET.maxDrawCalls)
  })

  it('truncation is prefix-stable: a cap hit never moves the items behind it', () => {
    const t = new TerrainGenerator(128, 1, 424242)
    const full = planByKind(planDecor(t))
    const tight = planByKind(planDecor(t, { ...DEFAULT_CAPS, bush: 4, flower: 6, stump: 3 }))
    expect(tight.bush.length).toBe(4)
    // Because the variation is drawn before the cap check, a capped kind keeps
    // exactly its first items — the same layout, just cut off.
    expect(tight.bush).toEqual(full.bush.slice(0, 4))
    expect(tight.flower).toEqual(full.flower.slice(0, 6))
    expect(tight.stump).toEqual(full.stump.slice(0, 3))
  })

  it('enforces the global deco budget — maxDecoTotal is a hard stop, not a declaration (#103 review)', () => {
    // The per-kind caps together allow more than the declared total (600+250+250+
    // 400+150+80 = 1730 > 1500), so the total only means something if the planner
    // checks it on every push.
    const capsSum = ALL_KINDS.reduce((s, k) => s + (Number.isFinite(CAPS[k]) ? CAPS[k] : 0), 0)
    expect(capsSum).toBeGreaterThan(DECOR_BUDGET.maxDecoTotal)

    for (const seed of SEEDS) {
      const plan = planDecor(new TerrainGenerator(128, 1, seed))
      const buckets = planByKind(plan)
      expect(decorTotal(plan)).toBeLessThanOrEqual(DECOR_BUDGET.maxDecoTotal)
      for (const kind of ALL_KINDS) expect(buckets[kind].length).toBeLessThanOrEqual(CAPS[kind])
    }

    // On the largest map preset the total binds: it is reached, not merely respected.
    const full = planDecor(new TerrainGenerator(128, 1, 424242))
    expect(decorTotal(full)).toBe(DECOR_BUDGET.maxDecoTotal)

    // Same proof without the per-kind caps: lifted caps, the total alone limits the plan.
    const open = Object.fromEntries(ALL_KINDS.map((k) => [k, Infinity])) as Record<DecorKind, number>
    expect(decorTotal(planDecor(new TerrainGenerator(128, 1, 424242), open))).toBe(DECOR_BUDGET.maxDecoTotal)

    // Small maps stay under the total, so enforcement does not change their look.
    expect(decorTotal(planDecor(new TerrainGenerator(40, 1, 424242)))).toBeLessThan(DECOR_BUDGET.maxDecoTotal)
  })

  it('visual-only contract: the planner never mutates the terrain it reads', () => {
    for (const seed of SEEDS) {
      const t = new TerrainGenerator(40, 1, seed)
      const before = JSON.stringify(t.snapshot())
      planDecor(t)
      expect(JSON.stringify(t.snapshot())).toBe(before)
    }
  })
})
