// ============================================================
// #81 — Terrain decor planner. Acceptance criteria: pure planner,
// deterministic per seed, density inside the DEC-008 budget caps,
// cell-type discipline (tufts only on grass, rocks only on
// mountain, relief exactly on mountain cells, nothing on water),
// and no logic coupling — passability stays grid-based.
// ============================================================
import { describe, it, expect } from 'vitest'
import { TerrainGenerator } from '../src/systems/TerrainGenerator'
import { planDecor, DECOR_BUDGET } from '../src/systems/TerrainDecor'

const SEEDS = [7, 42, 1337, 424242, 777777]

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
      const decorated = new Set([
        ...plan.tufts.map((i) => i.row + '_' + i.col),
        ...plan.rocks.map((i) => i.row + '_' + i.col),
      ])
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
