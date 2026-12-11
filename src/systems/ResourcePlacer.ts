// ============================================================
// Issue #79 — ResourcePlacer: map-area-proportional resource
// nodes with MIRROR-SYMMETRIC placement.
//
// Before #79 the world seeder placed exactly 2 nodes (100 reserves
// each = 200 resources total) — the economy died after a couple of
// deposit cycles and there was no room for expansion gameplay.
//
// The planner is a PURE function (terrain snapshot + config in, plan
// out — no store, no RNG side effects):
//
//  - node count scales with map area (default: 1 gold+wood PAIR per
//    20×20 cells, clamped to [minPairs, maxPairs]),
//  - every pair is placed as (cell, mirror cell around the map
//    centre) — the mirror twin gets the SAME amount and the OPPOSITE
//    resource type, so both halves of the map carry exactly the same
//    total resources (fairness by construction, not by luck),
//  - candidates are ordered by distance from an anchor (the player
//    town centre), so the pairs nearest a base come first and the
//    plan degrades gracefully when space runs out,
//  - amounts vary per pair inside [amountMin, amountMax] via a
//    deterministic mulberry32 stream seeded from (map seed, pair
//    index) — same seed, same plan.
//
// The placer does NOT check reachability (that is the seeder's /
// tests' job — buildings can still wall things off); it only honours
// passability, the occupancy set and a minimum spacing.
// ============================================================

/** One planned resource node, in CELL coordinates (x = col, z = row). */
export interface ResourceNodePlan {
  x: number
  z: number
  type: 'gold' | 'wood'
  amount: number
}

export interface ResourcePlacerConfig {
  /** Map size in cells — derived from the terrain when omitted. */
  gridSize?: number
  /** Terrain seed — feeds the deterministic amount stream. */
  seed: number
  /** Cells of map area per gold+wood pair (default 400 = one 20×20 pair). */
  cellsPerPair?: number
  minPairs?: number
  maxPairs?: number
  /** Reserves per node (default 300–500). */
  amountMin?: number
  amountMax?: number
  /** Minimum Chebyshev distance between two nodes (default 3). */
  minSpacing?: number
  /** Optional anchor cell (player TC) — candidates nearest the anchor
   *  are placed first. Defaults to the map centre. */
  anchor?: { x: number; z: number }
}

interface SnapshotTerrain {
  snapshot(): { passable: boolean }[][]
}

/** Deterministic 32-bit PRNG (mulberry32) — same input, same stream. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const cellKey = (x: number, z: number): string => `${x},${z}`

/** How many gold+wood pairs fit the map area (clamped). */
export function pairCountFor(gridSize: number, cfg: Pick<ResourcePlacerConfig, 'cellsPerPair' | 'minPairs' | 'maxPairs'>): number {
  const perPair = cfg.cellsPerPair ?? 400
  const min = cfg.minPairs ?? 2
  const max = cfg.maxPairs ?? 64
  return Math.max(min, Math.min(max, Math.round((gridSize * gridSize) / perPair)))
}

/** Plan the resource nodes for one map. Mutates `occupied` (adds every
 *  planned cell) so the caller can keep seeding around the nodes. */
export function planResourceNodes(
  terrain: SnapshotTerrain,
  cfg: ResourcePlacerConfig,
  occupied: Set<string> = new Set(),
): ResourceNodePlan[] {
  const grid = terrain.snapshot()
  const n = cfg.gridSize ?? grid.length
  const minSpacing = cfg.minSpacing ?? 3
  const amountMin = cfg.amountMin ?? 300
  const amountMax = cfg.amountMax ?? 500
  const anchor = cfg.anchor ?? { x: (n - 1) / 2, z: (n - 1) / 2 }
  const pairs = pairCountFor(n, cfg)

  const passable = (x: number, z: number): boolean =>
    z >= 0 && z < grid.length && x >= 0 && x < grid[z]?.length && grid[z][x].passable

  // Candidates: passable, unoccupied, NOT their own mirror (only possible
  // on odd-sized maps), ordered by distance from the anchor.
  const candidates: { x: number; z: number; d: number }[] = []
  for (let z = 0; z < grid.length; z++) {
    for (let x = 0; x < grid[z].length; x++) {
      if (!passable(x, z) || occupied.has(cellKey(x, z))) continue
      if (x === n - 1 - x && z === n - 1 - z) continue // self-mirror cell
      const dx = x - anchor.x
      const dz = z - anchor.z
      candidates.push({ x, z, d: Math.hypot(dx, dz) })
    }
  }
  candidates.sort((a, b) => a.d - b.d || a.z - b.z || a.x - b.x)

  const placed: { x: number; z: number }[] = []
  const tooClose = (x: number, z: number): boolean =>
    placed.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < minSpacing)

  const plans: ResourceNodePlan[] = []
  let pairIndex = 0
  for (const cand of candidates) {
    if (plans.length >= pairs * 2) break
    const mx = n - 1 - cand.x
    const mz = n - 1 - cand.z
    // Mirror pair must be distinct, passable, unoccupied and far enough
    // from the centre axis (and from everything placed so far).
    if (mx === cand.x && mz === cand.z) continue
    if (!passable(mx, mz) || occupied.has(cellKey(mx, mz))) continue
    const cx = Math.abs(cand.x - mx)
    const cz = Math.abs(cand.z - mz)
    if (Math.max(cx, cz) < minSpacing) continue // hugging the mirror axis
    if (tooClose(cand.x, cand.z) || tooClose(mx, mz)) continue

    // Deterministic amount for THIS pair (twins share it — exact fairness).
    const rng = mulberry32((cfg.seed ^ (pairIndex * 0x9e3779b9)) >>> 0)
    const amount = amountMin + Math.floor(rng() * (amountMax - amountMin + 1))
    // Alternate which side gets gold, so resource types spread across the
    // map instead of clustering on one half.
    const playerType: 'gold' | 'wood' = pairIndex % 2 === 0 ? 'gold' : 'wood'
    const aiType: 'gold' | 'wood' = playerType === 'gold' ? 'wood' : 'gold'
    plans.push({ x: cand.x, z: cand.z, type: playerType, amount })
    plans.push({ x: mx, z: mz, type: aiType, amount })
    placed.push({ x: cand.x, z: cand.z }, { x: mx, z: mz })
    occupied.add(cellKey(cand.x, cand.z))
    occupied.add(cellKey(mx, mz))
    pairIndex++
  }
  return plans
}