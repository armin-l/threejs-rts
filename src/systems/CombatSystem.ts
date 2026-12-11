// ============================================================
// Three.js RTS Game — CombatSystem
// Tick-based combat resolution: attackers move into range,
// deal damage on cooldown, targets die at 0 HP.
// ============================================================

import type { Unit, Building, BaseEntity, Vector3 } from '../types'

interface GridPathfinder {
  findPath(from: Vector3, to: Vector3): Vector3[]
  toGrid(pos: Vector3): [number, number] | null
  grid: boolean[][]
  cellSize: number
}

/** True if `pos` sits on a cell orthogonally adjacent to `target`'s cell */
function isAdjacentToCell(pf: GridPathfinder, pos: Vector3, target: Vector3): boolean {
  const t = pf.toGrid(target)
  const p = pf.toGrid(pos)
  if (!t || !p) return false
  return Math.abs(t[0] - p[0]) + Math.abs(t[1] - p[1]) === 1
}

/** Nearest passable cell adjacent to a blocked target cell */
function approachCell(pf: GridPathfinder, from: Vector3, target: Vector3): Vector3 | null {
  const cell = pf.toGrid(target)
  if (!cell) return null
  const [row, col] = cell
  const neighbors = [[row + 1, col], [row - 1, col], [row, col + 1], [row, col - 1]]
  let best: [number, number] | null = null
  let bestD = Infinity
  for (const [r, c] of neighbors) {
    if (r < 0 || c < 0 || r >= pf.grid.length || c >= pf.grid[0].length) continue
    if (!pf.grid[r][c]) continue
    const d = Math.hypot(r - (from.z / pf.cellSize), c - (from.x / pf.cellSize))
    if (d < bestD) { bestD = d; best = [r, c] }
  }
  if (!best) return null
  return { x: best[1] * pf.cellSize + pf.cellSize / 2, y: 0, z: best[0] * pf.cellSize + pf.cellSize / 2 }
}

/** Default combat stats per unit type (#82: workers don't fight —
 *  the lumberjack type was merged into the worker) */
export const UNIT_COMBAT_STATS: Record<string, { damage: number; range: number; cooldownMs: number; projectile?: boolean }> = {
  warrior:    { damage: 12, range: 1.5, cooldownMs: 1000 },
  archer:     { damage: 8,  range: 4.0, cooldownMs: 1500, projectile: true }, // #47: arrow with travel time
  sapper:     { damage: 20, range: 1.5, cooldownMs: 2500 }, // bonus vs buildings
}

const SAPPER_BUILDING_MULT = 3

/** #60: defensive buildings fight back — the watchtower is the fast,
 *  cheap answer to rushing units; the fortress hits harder but swings
 *  slower. Buildings never move and only shoot the nearest enemy UNIT
 *  in range (defense role — they do not siege). Values checked with
 *  `npm run sim` before publish (issue acceptance). */
export const BUILDING_COMBAT_STATS: Record<string, { damage: number; range: number; cooldownMs: number }> = {
  watchtower: { damage: 10, range: 5.0, cooldownMs: 2000 },
  fortress:   { damage: 16, range: 4.5, cooldownMs: 3000 },
}

/** #47: world units per second for projectiles — at the archer's 4.0 range
 *  that is a ~200 ms flight, the issue's suggested travel time. */
export const PROJECTILE_SPEED = 20

/** #67: minimum time between chase re-paths while the target keeps moving
 *  (ms). A running-out-of-path always re-paths immediately — the cooldown
 *  only throttles re-paths taken WHILE a live path is still being followed,
 *  which is what used to run A* 60×/s per chasing unit. */
export const COMBAT_REPATH_COOLDOWN_MS = 250

/** #47: payload of a ranged shot — the store turns it into a Projectile. */
export interface ProjectileLaunch {
  sourceId: string
  targetId: string
  from: Vector3
  to: Vector3
  damage: number
  durationMs: number
}

export interface CombatEvents {
  onKill?: (entityId: string, attackerId: string) => void
  onHit?: (targetId: string, attackerId: string, damage: number) => void
  /** #47: ranged units launch a projectile instead of dealing instant
   *  damage — the store schedules the impact after `durationMs`. */
  onProjectile?: (launch: ProjectileLaunch) => void
}

export class CombatSystem {
  /** last attack timestamp per attacker (ms) */
  private lastAttackAt = new Map<string, number>()

  /** #67: per-unit chase re-path memo — when the path was last recomputed
   *  and which approach cell it aimed at. See tick()'s out-of-range branch. */
  private combatRepathMemo = new Map<string, { atMs: number; approachKey: string }>()

  /**
   * Resolve one tick of combat.
   * @param entities live entity map
   * @param pathfinder used to walk attackers toward targets
   * @param nowMs current tick timestamp
   * @param events optional callbacks (kills)
   */
  tick(
    entities: Map<string, BaseEntity>,
    pathfinder: GridPathfinder,
    nowMs: number,
    events: CombatEvents = {},
  ): void {
    for (const e of Array.from(entities.values())) {
      if (e.type !== 'unit') continue
      const u = e as Unit
      if (u.action !== 'attacking' || !u.target) continue

      const stats = UNIT_COMBAT_STATS[u.unitType]
      if (!stats) continue

      const target = entities.get(u.targetId ?? '')
      if (!target) {
        // Target died / despawned → go idle
        u.action = 'idle'
        u.target = null
        continue
      }

      if (target.faction === u.faction) {
        // #12: same-faction targets are never damaged — drop the order
        // instead of walking an ally down.
        u.action = 'idle'
        u.target = null
        u.targetId = undefined
        continue
      }

      const dist = Math.hypot(target.position.x - u.position.x, target.position.z - u.position.z)

      // A building occupies a whole grid cell, so its position is not always
      // reachable within a short melee range. Treat standing on a cell adjacent
      // to the target's cell as "in range".
      const adjacent = target.type === 'building' && isAdjacentToCell(pathfinder, u.position, target.position)

      if (dist > stats.range && !adjacent) {
        // Walk toward target. The target's own cell is blocked (buildings
        // block their cell), so path to the nearest passable adjacent cell.
        // #67: re-path throttle — the old code ran findPath EVERY tick per
        // chasing unit (60/s × N × grid scan), the hot path in big fights.
        // Re-path only when the path ran out, or when the target's approach
        // cell changed AND the cooldown elapsed (hysteresis against repath
        // spam). While the unit follows a live path, combat makes zero A*
        // calls; grid changes under a path are repaired by the movement
        // phase's waypoint validation (#67).
        const approach = approachCell(pathfinder, u.position, target.position)
        const approachKey = approach ? `${approach.x},${approach.z}` : ''
        const memo = this.combatRepathMemo.get(u.id)
        const targetMoved = memo === undefined || memo.approachKey !== approachKey
        if (u.path.length === 0 || (targetMoved && nowMs >= (memo?.atMs ?? 0) + COMBAT_REPATH_COOLDOWN_MS)) {
          u.path = approach ? pathfinder.findPath(u.position, approach) : []
          this.combatRepathMemo.set(u.id, { atMs: nowMs, approachKey })
        }
        if (u.path.length === 0) {
          // #15: target unreachable (sealed off / no path). Give up instead of
          // oscillating 'moving'↔'attacking' forever — store step 1 flips an
          // empty-path 'moving' unit with a targetId back to 'attacking', and
          // combat re-pathed every tick without ever moving (sim seed 900113:
          // 58 units frozen at their own base until the 900 s cap).
          u.action = 'idle'
          u.target = null
          u.targetId = undefined
          continue
        }
        u.action = 'moving'
        continue
      }

      // #28: a corpse inside the death-fade window must not be attacked
      // again — no double onKill, no wasted swings; the attacker goes idle.
      if (target.hp <= 0) {
        u.action = 'idle'
        u.target = null
        u.targetId = undefined
        continue
      }

      // In range: attack on cooldown
      const last = this.lastAttackAt.get(u.id)
      if (last !== undefined && nowMs - last < stats.cooldownMs) continue
      this.lastAttackAt.set(u.id, nowMs)

      let dmg = u.attackDamage ?? stats.damage
      if (u.unitType === 'sapper' && target.type === 'building') dmg *= SAPPER_BUILDING_MULT

      if (stats.projectile) {
        // #47: ranged attack — no instant damage. The store spawns the arrow
        // and projectilePhase applies the hit after the flight time
        // (distance / PROJECTILE_SPEED), so the renderer can show it fly.
        events.onProjectile?.({
          sourceId: u.id,
          targetId: target.id,
          from: { ...u.position },
          to: { ...target.position },
          damage: dmg,
          durationMs: Math.max(100, (dist / PROJECTILE_SPEED) * 1000),
        })
        continue
      }

      target.hp = Math.max(target.hp - dmg, 0)
      events.onHit?.(target.id, u.id, dmg)
      if (target.hp <= 0) {
        // #28: units are NOT deleted here — the store's onKill marks them
        // `dying` and the tick sweep deletes the corpse after the fade so
        // the renderer can animate it out. Buildings keep the instant delete.
        if (target.type === 'building') entities.delete(target.id)
        events.onKill?.(target.id, u.id)
        u.action = 'idle'
        u.target = null
        u.targetId = undefined
      }
    }

    // #60: defensive buildings shoot the nearest living enemy unit in
    // range. They never move and never target same-faction entities
    // (#12 boundary). Corpses (hp <= 0) are skipped so a dying unit
    // cannot be double-killed.
    for (const e of Array.from(entities.values())) {
      if (e.type !== 'building') continue
      const b = e as Building
      const stats = BUILDING_COMBAT_STATS[b.buildingType]
      if (!stats) continue
      let best: Unit | null = null
      let bestD = Infinity
      for (const o of entities.values()) {
        if (o.type !== 'unit' || o.faction === b.faction || o.hp <= 0) continue
        const d = Math.hypot(o.position.x - b.position.x, o.position.z - b.position.z)
        if (d <= stats.range && d < bestD) { bestD = d; best = o as Unit }
      }
      if (!best) continue
      const last = this.lastAttackAt.get(b.id)
      if (last !== undefined && nowMs - last < stats.cooldownMs) continue
      this.lastAttackAt.set(b.id, nowMs)
      best.hp = Math.max(best.hp - stats.damage, 0)
      events.onHit?.(best.id, b.id, stats.damage)
      if (best.hp <= 0) {
        // Same kill contract as unit combat: the store's onKill marks the
        // unit dying and fades it out (#28).
        events.onKill?.(best.id, b.id)
      }
    }
  }

  reset(): void {
    this.lastAttackAt.clear()
    this.combatRepathMemo.clear() // #67: chase memos are match-scoped
  }
}