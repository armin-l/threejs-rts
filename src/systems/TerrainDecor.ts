// ============================================================
// #81 — Terrain decor and mountain relief planner.
// Pure, seedable, testable: the map seed decides which grass cells
// get a blade tuft, which mountain cells get a rock and how high
// each mountain slab stands. Rendering reads this plan; the
// simulation never does (visual-only contract, passability stays
// grid-based).
// Density caps keep the instanced meshes inside the DEC-008
// performance budget (1 draw call per material, capped capacity).
// ============================================================
import { mulberry32, type TerrainGenerator } from './TerrainGenerator'

export interface DecorItem {
  row: number
  col: number
  heading: number
  /** tufts/rocks: size multiplier; relief: slab height in world units */
  scale: number
}

export interface DecorPlan {
  tufts: DecorItem[]
  rocks: DecorItem[]
  relief: DecorItem[]
}

export const DECOR_BUDGET = {
  tuftDensity: 0.08,
  rockDensity: 0.10,
  maxTufts: 600,
  maxRocks: 250,
  reliefMin: 0.30,
  reliefMax: 0.45,
}

export function planDecor(terrain: TerrainGenerator): DecorPlan {
  const cells = terrain.snapshot()
  const rng = mulberry32((terrain.seed ^ 0xD0DE) >>> 0)
  const plan: DecorPlan = { tufts: [], rocks: [], relief: [] }

  for (let r = 0; r < terrain.gridSize; r++) {
    for (let c = 0; c < terrain.gridSize; c++) {
      const t = cells[r][c].type
      if (t === 'grass') {
        if (rng() < DECOR_BUDGET.tuftDensity && plan.tufts.length < DECOR_BUDGET.maxTufts) {
          plan.tufts.push({ row: r, col: c, heading: rng() * Math.PI * 2, scale: 0.7 + rng() * 0.6 })
        }
      } else if (t === 'mountain') {
        // #81 plan point 1: every mountain cell gets a low slab — the map
        // gains height without touching grid passability.
        const h = DECOR_BUDGET.reliefMin + rng() * (DECOR_BUDGET.reliefMax - DECOR_BUDGET.reliefMin)
        plan.relief.push({ row: r, col: c, heading: rng() * Math.PI * 2, scale: h })
        if (rng() < DECOR_BUDGET.rockDensity && plan.rocks.length < DECOR_BUDGET.maxRocks) {
          plan.rocks.push({ row: r, col: c, heading: rng() * Math.PI * 2, scale: 0.6 + rng() * 0.5 })
        }
      }
      // Water stays decor-free; its animation lives in the material.
    }
  }
  return plan
}
