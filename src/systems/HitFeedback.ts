// ============================================================
// #28: Hit-/Todes-Feedback — Timing- und Lifecycle-Helfer.
//
// Pure module (no store/THREE imports) so flash & fade behaviour is
// unit-testable; the store and the renderer only wire it up.
//
// All timestamps are SIM seconds (matchElapsedSeconds): the hit flash
// and the death fade freeze while paused and resume with the
// simulation — deterministic under the dt clamp (#6) and headless.
// ============================================================

/** Emissive pop duration after a hit (issue #28: ~100 ms). */
export const HIT_FLASH_MS = 100;
/** Corpse fade duration before the tick sweep deletes the entity (#28: ~300 ms). */
export const DEATH_FADE_MS = 300;

export const HIT_FLASH_S = HIT_FLASH_MS / 1000;
export const DEATH_FADE_S = DEATH_FADE_MS / 1000;

/** entityId -> flash expiry in sim seconds. */
export type FlashMap = Record<string, number>;

/** Record a hit flash for `id`; returns a new map (zustand-friendly). */
export function startFlash(flashes: FlashMap, id: string, simTimeS: number): FlashMap {
  return { ...flashes, [id]: simTimeS + HIT_FLASH_S };
}

/** 1 right after the hit, linear decay to 0 at expiry; 0 when unknown/expired. */
export function flashIntensity(flashes: FlashMap, id: string, simTimeS: number): number {
  const expires = flashes[id];
  if (expires === undefined) return 0;
  const remaining = expires - simTimeS;
  if (remaining <= 0) return 0;
  return Math.min(remaining / HIT_FLASH_S, 1);
}

/** Drop expired entries so the map cannot grow over a long match (#28
 *  cleanup). Returns the SAME reference when nothing expired — the sweep
 *  runs every tick and must stay cheap. */
export function pruneFlashes(flashes: FlashMap, simTimeS: number): FlashMap {
  const ids = Object.keys(flashes);
  const expired = ids.filter((id) => flashes[id] <= simTimeS);
  if (expired.length === 0) return flashes;
  const next = { ...flashes };
  for (const id of expired) delete next[id];
  return next;
}

/** 0 at the moment of death, 1 after DEATH_FADE_S of sim time; clamped. */
export function deathFadeProgress(dyingAtS: number | undefined, simTimeS: number): number {
  if (dyingAtS === undefined) return 0;
  const p = (simTimeS - dyingAtS) / DEATH_FADE_S;
  return Math.min(Math.max(p, 0), 1);
}

/** Minimal shape markDying needs — `Unit` satisfies it structurally. */
export interface DyingUnitLike {
  dying?: boolean;
  dyingAt?: number;
  action: string;
  path: unknown[];
  target: unknown;
  targetId?: string;
  noAutoGather?: boolean;
}

/**
 * Mark a unit as dying (idempotent): hp stays 0, combat/gather state is
 * reset so movement, combat, gathering, auto-gather (#5) and the AI all
 * skip the corpse, and the renderer fades it out until the tick sweep
 * deletes it. noAutoGather is set defensively so the #5 pass can never
 * re-assign a corpse to a resource node mid-fade.
 */
export function markDying(u: DyingUnitLike, simTimeS: number): void {
  if (u.dying) return;
  u.dying = true;
  u.dyingAt = simTimeS;
  u.action = 'idle';
  u.path = [];
  u.target = null;
  u.targetId = undefined;
  u.noAutoGather = true;
}

/** Ids of dying units whose fade completed — the tick sweep deletes them. */
export function fadedCorpses(
  entities: Iterable<{ id: string; type: string; dying?: boolean; dyingAt?: number }>,
  simTimeS: number,
): string[] {
  const out: string[] = [];
  for (const e of entities) {
    if (e.type === 'unit' && e.dying && e.dyingAt !== undefined && simTimeS - e.dyingAt >= DEATH_FADE_MS / 1000) {
      out.push(e.id);
    }
  }
  return out;
}