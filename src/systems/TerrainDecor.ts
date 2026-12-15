// ============================================================
// #81 — Terrain decor and mountain relief planner.
// Pure, seedable, testable: the map seed decides which grass cells
// get a blade tuft, which mountain cells get a rock and how high
// each mountain slab stands. Rendering reads this plan; the
// simulation never does (visual-only contract, passability stays
// grid-based).
//
// #103 — three more deco kinds (bush, flower, tree stump, fallen tree)
// plus per-instance variation: heading, lean (tilt), scale and a seeded
// composition variant (flower colour, bush silhouette). Two rules keep the
// visual layer cheap and stable: at most one decoration per cell (instances
// never stack on the same tile), and the rng stream is consumed before the
// cap check, so hitting a density cap truncates a kind without moving its
// neighbours. Density caps keep the instanced meshes inside the DEC-008
// performance budget (1 draw call per material, capped capacity).
//
// #101 — mountain foothills: grass cells that touch a mountain get a low
// transition slab (foothill) instead of decoration, so the range ends in a
// stepped ramp (plain → foothill → relief) instead of a full-height cliff.
// Foothills are terrain-like (bounded by the grid, like relief, DEC-019):
// they never count against the deco budget and never stack on deco.
// ============================================================
import { mulberry32, type TerrainGenerator } from './TerrainGenerator'

export type DecorKind = 'tuft' | 'rock' | 'relief' | 'foothill' | 'bush' | 'flower' | 'stump' | 'fallenTree'

export interface DecorItem {
  row: number
  col: number
  heading: number
  /** tufts/rocks/deco: size multiplier; relief: slab height in world units */
  scale: number
  /** seeded lean in radians (0 for upright tufts and flat slabs) */
  tilt: number
  /** seeded composition variant index (flower colour, bush silhouette) */
  variant: number
}

export interface DecorPlan {
  tufts: DecorItem[]
  rocks: DecorItem[]
  relief: DecorItem[]
  /** #101: low transition slabs on grass cells touching a mountain. */
  foothills: DecorItem[]
  bushes: DecorItem[]
  flowers: DecorItem[]
  stumps: DecorItem[]
  fallenTrees: DecorItem[]
}

/** Flower colours — one material, painted as per-instance colours (#103). */
export const FLOWER_PALETTE = ['#d9556b', '#e6b43c', '#dfe4e8', '#6f7dd6'] as const

/** Materials the layer opens per kind (DEC-008: one InstancedMesh per material). */
export const DECOR_GROUPS: Record<DecorKind, number> = {
  tuft: 1,
  rock: 1,
  relief: 1,
  foothill: 1, // #101: one mesh, like relief
  bush: 3, // three seeded silhouettes
  flower: 1, // single mesh, per-instance palette colour
  stump: 1,
  fallenTree: 1,
}

export const DECOR_BUDGET = {
  tuftDensity: 0.08,
  rockDensity: 0.10,
  maxTufts: 600,
  maxRocks: 250,
  reliefMin: 0.30,
  reliefMax: 0.45,
  // #101 — foothill slabs stay clearly below the full relief range, so the
  // mountain edge reads as a stepped transition instead of a cliff.
  foothillMin: 0.10,
  foothillMax: 0.20,
  // #103 — grass-biome deco; the mountain biome keeps rocks + relief only.
  bushDensity: 0.035,
  flowerDensity: 0.06,
  stumpDensity: 0.015,
  fallenTreeDensity: 0.012,
  maxBushes: 250,
  maxFlowers: 400,
  maxStumps: 150,
  maxFallenTrees: 80,
  /**
   * Hard global ceiling over all decoration instances, enforced in planDecor.
   * Relief is excluded: a slab is terrain height bounded by the grid, not
   * decoration (DEC-019). The per-kind caps sum to 1730 > maxDecoTotal, so on a
   * full-size map this total — not the individual caps — is the constraint that
   * actually binds (#103 review: the declared budget is now enforced, not only
   * declared; see the enforcement test).
   */
  maxDecoTotal: 1500,
  /** InstancedMeshes the decor layer may open at most. */
  maxDrawCalls: 12,
}

export interface GrassRule {
  kind: DecorKind
  density: number
  variants: number
  scaleMin: number
  scaleMax: number
  /** lean is tiltBase + rng() * tiltMax (radians); 0 keeps the instance upright */
  tiltBase: number
  tiltMax: number
}

/** Grass biome rules — the densities sum to the per-cell decoration chance. */
export const GRASS_RULES: GrassRule[] = [
  { kind: 'tuft', density: DECOR_BUDGET.tuftDensity, variants: DECOR_GROUPS.tuft, scaleMin: 0.7, scaleMax: 1.3, tiltBase: 0, tiltMax: 0 },
  { kind: 'bush', density: DECOR_BUDGET.bushDensity, variants: DECOR_GROUPS.bush, scaleMin: 0.55, scaleMax: 1.15, tiltBase: 0, tiltMax: 0.18 },
  { kind: 'flower', density: DECOR_BUDGET.flowerDensity, variants: FLOWER_PALETTE.length, scaleMin: 0.35, scaleMax: 0.7, tiltBase: 0, tiltMax: 0.45 },
  { kind: 'stump', density: DECOR_BUDGET.stumpDensity, variants: DECOR_GROUPS.stump, scaleMin: 0.45, scaleMax: 0.95, tiltBase: 0, tiltMax: 0.12 },
  { kind: 'fallenTree', density: DECOR_BUDGET.fallenTreeDensity, variants: DECOR_GROUPS.fallenTree, scaleMin: 0.6, scaleMax: 1.2, tiltBase: 1.1, tiltMax: 0.45 },
]

export const ROCK_RULE: GrassRule = { kind: 'rock', density: DECOR_BUDGET.rockDensity, variants: DECOR_GROUPS.rock, scaleMin: 0.6, scaleMax: 1.1, tiltBase: 0, tiltMax: 0.25 }

const GRASS_TOTAL = GRASS_RULES.reduce((s, r) => s + r.density, 0)

export type DecorPlanByKind = Record<DecorKind, DecorItem[]>

/** Plan buckets keyed by kind — the renderer and the tests read the same view. */
export function planByKind(plan: DecorPlan): DecorPlanByKind {
  return {
    tuft: plan.tufts,
    rock: plan.rocks,
    relief: plan.relief,
    foothill: plan.foothills,
    bush: plan.bushes,
    flower: plan.flowers,
    stump: plan.stumps,
    fallenTree: plan.fallenTrees,
  }
}

/** Deco instances the plan emits, relief + foothills excluded — the maxDecoTotal budget view. */
export function decorTotal(plan: DecorPlan): number {
  const buckets = planByKind(plan)
  return (Object.keys(buckets) as DecorKind[])
    .filter((kind) => kind !== 'relief' && kind !== 'foothill')
    .reduce((sum, kind) => sum + buckets[kind].length, 0)
}

/** InstancedMeshes the plan actually needs (a material opens only if it has items). */
export function countDrawCalls(plan: DecorPlan): number {
  const buckets = planByKind(plan)
  let calls = 0
  for (const kind of Object.keys(DECOR_GROUPS) as DecorKind[]) {
    if (buckets[kind].length > 0) calls += DECOR_GROUPS[kind]
  }
  return calls
}

/** Group items by seeded composition variant (one InstancedMesh per group). */
export function groupByVariant(items: DecorItem[]): { variant: number; items: DecorItem[] }[] {
  const groups = new Map<number, DecorItem[]>()
  for (const item of items) {
    const g = groups.get(item.variant)
    if (g) g.push(item)
    else groups.set(item.variant, [item])
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([variant, list]) => ({ variant, items: list }))
}

/** Density caps (DEC-008). Relief is bounded by the grid itself, not by a cap. */
export const DEFAULT_CAPS: Record<DecorKind, number> = {
  tuft: DECOR_BUDGET.maxTufts,
  rock: DECOR_BUDGET.maxRocks,
  relief: Infinity,
  foothill: Infinity, // #101: terrain-like like relief — bounded by the grid, not by a cap
  bush: DECOR_BUDGET.maxBushes,
  flower: DECOR_BUDGET.maxFlowers,
  stump: DECOR_BUDGET.maxStumps,
  fallenTree: DECOR_BUDGET.maxFallenTrees,
}

export function planDecor(terrain: TerrainGenerator, caps: Record<DecorKind, number> = DEFAULT_CAPS): DecorPlan {
  const cells = terrain.snapshot()
  const rng = mulberry32((terrain.seed ^ 0xD0DE) >>> 0)
  const plan: DecorPlan = {
    tufts: [],
    rocks: [],
    relief: [],
    foothills: [],
    bushes: [],
    flowers: [],
    stumps: [],
    fallenTrees: [],
  }
  const buckets = planByKind(plan)

  // #101: mountain-adjacency mask in one pass — every mountain cell marks its
  // 8 neighbours, so the main loop reads a flat byte instead of probing cells
  // per grass tile (keeps the planner inside its benchmark budget).
  const g = terrain.gridSize
  const nearMountain = new Uint8Array(g * g)
  for (let r = 0; r < g; r++) {
    for (let c = 0; c < g; c++) {
      if (cells[r][c].type !== 'mountain') continue
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue
          const rr = r + dr
          const cc = c + dc
          if (rr >= 0 && rr < g && cc >= 0 && cc < g) nearMountain[rr * g + cc] = 1
        }
      }
    }
  }

  // #103 review: maxDecoTotal is a hard stop, not a declared number. The per-kind
  // caps together allow more than the total budget, so the global budget has to
  // be checked on every push; relief does not count against it (DEC-019).
  let totalDeco = 0

  const push = (kind: DecorKind, r: number, c: number, rule: GrassRule): void => {
    // Variation is drawn before the cap check: a cap hit truncates the kind,
    // it never shifts the layout of the cells behind it.
    const item: DecorItem = {
      row: r,
      col: c,
      heading: rng() * Math.PI * 2,
      scale: rule.scaleMin + rng() * (rule.scaleMax - rule.scaleMin),
      tilt: rule.tiltBase + rng() * rule.tiltMax,
      variant: rule.variants > 1 ? Math.floor(rng() * rule.variants) : 0,
    }
    if (totalDeco >= DECOR_BUDGET.maxDecoTotal) return
    if (buckets[kind].length < caps[kind]) {
      buckets[kind].push(item)
      totalDeco++
    }
  }

  for (let r = 0; r < terrain.gridSize; r++) {
    for (let c = 0; c < terrain.gridSize; c++) {
      const t = cells[r][c].type
      if (t === 'grass') {
        // #101: a grass cell touching a mountain gets a low foothill slab
        // instead of decoration — the stepped ramp replaces the cliff edge,
        // and the slab top stays clear so no deco instance sinks into it.
        if (nearMountain[r * g + c]) {
          const h = DECOR_BUDGET.foothillMin + rng() * (DECOR_BUDGET.foothillMax - DECOR_BUDGET.foothillMin)
          plan.foothills.push({ row: r, col: c, heading: rng() * Math.PI * 2, scale: h, tilt: 0, variant: 0 })
          continue
        }
        // At most one decoration per cell — one seeded pick over the biome rules.
        const roll = rng()
        if (roll < GRASS_TOTAL) {
          let acc = 0
          for (const rule of GRASS_RULES) {
            acc += rule.density
            if (roll < acc) {
              push(rule.kind, r, c, rule)
              break
            }
          }
        }
      } else if (t === 'mountain') {
        // #81 plan point 1: every mountain cell gets a low slab — the map
        // gains height without touching grid passability.
        const h = DECOR_BUDGET.reliefMin + rng() * (DECOR_BUDGET.reliefMax - DECOR_BUDGET.reliefMin)
        const heading = rng() * Math.PI * 2
        const rockRoll = rng()
        plan.relief.push({ row: r, col: c, heading, scale: h, tilt: 0, variant: 0 })
        // Rock sits on top of its slab: relief is the terrain height, the rock
        // is decoration — the mountain biome never gets grass-biome deco.
        if (rockRoll < DECOR_BUDGET.rockDensity) push('rock', r, c, ROCK_RULE)
      }
      // Water stays decor-free; its animation lives in the material.
    }
  }
  return plan
}
