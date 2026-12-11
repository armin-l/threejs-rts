// ============================================================
// Three.js RTS Game — Separation System (#68)
//
// Soft unit separation: without it, every order converges on the
// exact same point (group move, rally, auto-gather on one node,
// return-to-base) and the whole group renders as one stack — the
// minimap shows a single dot. This pass nudges overlapping units
// apart with grid buckets so the cost stays O(n · neighbours)
// instead of O(n²).
//
// Determinism rules (the sim is seed-driven and botSim compares
// runs): pair processing order is fixed by the entity id, and an
// exact overlap (dist ≈ 0) resolves along a stable direction
// derived from both ids — never from Map iteration luck.
//
// Exclusions:
//  - `dying` corpses (#28) must not shove the living.
//  - `attacking` units stay put: CombatSystem re-paths them into
//    range every tick, so a push here would oscillate against the
//    chase logic. Committed fighters may cluster on a target —
//    that reads as a melee, not as a stacking bug.
// ============================================================

/** Minimum centre-to-centre distance in world units (cellSize is 1). */
export const MIN_UNIT_SEPARATION = 0.75

/** Max correction per pair per second — a gentle fan-out, never a teleport. */
export const SEPARATION_SPEED = 4

export interface SeparableUnit {
  id: string
  position: { x: number; y: number; z: number }
  action: string
  dying?: boolean
}

/** FNV-1a over both ids → stable pseudo-random angle for exact overlaps. */
function stableAngle(idA: string, idB: string): number {
  let h = 2166136261
  const s = idA + '|' + idB
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (((h >>> 0) % 3600) / 3600) * Math.PI * 2
}

const cellKeyOf = (x: number, z: number, cellSize: number): string =>
  `${Math.floor(x / cellSize)}_${Math.floor(z / cellSize)}`

/**
 * One separation pass: push every pair of living, non-attacking units
 * that is closer than MIN_UNIT_SEPARATION apart by at most
 * SEPARATION_SPEED · dt / 2 per side. Mutates positions in place
 * (fresh position objects, #33 convention). Returns the number of
 * pairs that were pushed — useful for tests and debug.
 */
export function separateUnits(
  units: readonly SeparableUnit[],
  cellSize: number,
  dt: number,
): number {
  const buckets = new Map<string, SeparableUnit[]>()
  for (const u of units) {
    if (u.dying || u.action === 'attacking') continue
    const key = cellKeyOf(u.position.x, u.position.z, cellSize)
    const b = buckets.get(key)
    if (b) b.push(u)
    else buckets.set(key, [u])
  }

  const maxPerSide = (SEPARATION_SPEED * dt) / 2
  let pushed = 0

  for (const [key, list] of buckets) {
    // Parse the bucket coords once; scan the 3×3 neighbourhood so pairs
    // straddling a cell border are caught too (0.75 < 1.0 = cellSize).
    const [cr, cc] = key.split('_').map(Number)
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const others = dr === 0 && dc === 0 ? list : buckets.get(`${cr + dr}_${cc + dc}`)
        if (!others) continue
        for (const a of list) {
          for (const b of others) {
            if (a === b) continue
            // Process each unordered pair exactly once: only act when
            // this unit's id is the smaller of the two.
            if (a.id >= b.id) continue
            const dx = b.position.x - a.position.x
            const dz = b.position.z - a.position.z
            let d = Math.hypot(dx, dz)
            let ux: number
            let uz: number
            if (d < 1e-6) {
              // Exact overlap — stable direction from the id pair.
              const ang = stableAngle(a.id, b.id)
              ux = Math.cos(ang)
              uz = Math.sin(ang)
              d = 0
            } else {
              ux = dx / d
              uz = dz / d
            }
            const overlap = MIN_UNIT_SEPARATION - d
            if (overlap <= 0) continue
            const shift = Math.min(overlap / 2, maxPerSide)
            a.position = { x: a.position.x - ux * shift, y: a.position.y, z: a.position.z - uz * shift }
            b.position = { x: b.position.x + ux * shift, y: b.position.y, z: b.position.z + uz * shift }
            pushed++
          }
        }
      }
    }
  }
  return pushed
}