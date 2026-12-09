// ============================================================
// #28: Hit-/Todes-Feedback — pure-module tests (HitFeedback.ts)
// plus the combat-side corpse handling and the store wiring
// (dying mark, flash drop, tick sweep, reset hygiene).
// ============================================================
import { describe, it, expect, beforeEach } from 'vitest';
import {
  HIT_FLASH_S,
  DEATH_FADE_S,
  startFlash,
  flashIntensity,
  pruneFlashes,
  deathFadeProgress,
  markDying,
  fadedCorpses,
  type FlashMap,
  type DyingUnitLike,
} from '../src/systems/HitFeedback';
import { CombatSystem } from '../src/systems/CombatSystem';
import { createGameStore } from '../src/store/gameStore';
import { seedSimWorld, simulate } from './helpers/simClock';
import type { Unit, BaseEntity, Vector3 } from '../src/types';

describe('HitFeedback module (#28)', () => {
  describe('startFlash / flashIntensity', () => {
    it('records an expiry HIT_FLASH_S ahead and does not mutate the input', () => {
      const before: FlashMap = { other: 5 };
      const after = startFlash(before, 'u1', 10);
      expect(after.u1).toBe(10 + HIT_FLASH_S);
      expect(before.u1).toBeUndefined(); // pure — new map
      expect(after.other).toBe(5);
    });

    it('re-hits overwrite the expiry (latest hit wins)', () => {
      const m = startFlash({}, 'u1', 10);
      const m2 = startFlash(m, 'u1', 10.5);
      expect(m2.u1).toBe(10.5 + HIT_FLASH_S);
    });

    it('intensity is 1 at the hit, decays linearly, 0 at/after expiry', () => {
      const m = startFlash({}, 'u1', 10);
      expect(flashIntensity(m, 'u1', 10)).toBeCloseTo(1, 10); // float: 10.1-10 != 0.1 exakt
      expect(flashIntensity(m, 'u1', 10 + HIT_FLASH_S / 2)).toBeCloseTo(0.5);
      expect(flashIntensity(m, 'u1', 10 + HIT_FLASH_S)).toBe(0);
      expect(flashIntensity(m, 'u1', 10 + HIT_FLASH_S + 1)).toBe(0);
    });

    it('unknown id -> 0', () => {
      expect(flashIntensity({}, 'nope', 0)).toBe(0);
    });
  });

  describe('pruneFlashes (no-leak acceptance)', () => {
    it('drops expired entries, keeps live ones', () => {
      const m: FlashMap = { dead: 1, live: 5 };
      const p = pruneFlashes(m, 2);
      expect(p.dead).toBeUndefined();
      expect(p.live).toBe(5);
    });

    it('returns the SAME reference when nothing expired (cheap per tick)', () => {
      const m: FlashMap = { live: 5 };
      expect(pruneFlashes(m, 2)).toBe(m);
    });

    it('1000 hits pruned every tick leave an empty map', () => {
      let m: FlashMap = {};
      for (let t = 0; t < 100; t++) {
        for (let k = 0; k < 10; k++) m = startFlash(m, `u${k}`, t);
        m = pruneFlashes(m, t + HIT_FLASH_S + 0.001);
      }
      expect(Object.keys(m)).toHaveLength(0);
    });
  });

  describe('deathFadeProgress', () => {
    it('undefined dyingAt -> 0', () => {
      expect(deathFadeProgress(undefined, 5)).toBe(0);
    });

    it('0 at death, 0.5 halfway, 1 after DEATH_FADE_S, clamped both ends', () => {
      expect(deathFadeProgress(10, 10)).toBe(0);
      expect(deathFadeProgress(10, 10 + DEATH_FADE_S / 2)).toBeCloseTo(0.5);
      expect(deathFadeProgress(10, 10 + DEATH_FADE_S)).toBe(1);
      expect(deathFadeProgress(10, 99)).toBe(1);
      expect(deathFadeProgress(10, 5)).toBe(0); // clock before death (defensive)
    });
  });

  describe('markDying', () => {
    const makeUnit = (): DyingUnitLike => ({
      action: 'attacking',
      path: [{ x: 1, y: 0, z: 1 }],
      target: { x: 2, y: 0, z: 2 },
      targetId: 't1',
      noAutoGather: false,
    });

    it('sets dying + dyingAt and resets combat/gather state', () => {
      const u = makeUnit();
      markDying(u, 7.5);
      expect(u.dying).toBe(true);
      expect(u.dyingAt).toBe(7.5);
      expect(u.action).toBe('idle');
      expect(u.path).toEqual([]);
      expect(u.target).toBeNull();
      expect(u.targetId).toBeUndefined();
      expect(u.noAutoGather).toBe(true); // the #5 pass must skip corpses
    });

    it('is idempotent (second mark keeps the first dyingAt)', () => {
      const u = makeUnit();
      markDying(u, 7.5);
      markDying(u, 99);
      expect(u.dyingAt).toBe(7.5);
    });
  });

  describe('fadedCorpses (sweep input)', () => {
    it('only dying units past DEATH_FADE_S', () => {
      const ents = [
        { id: 'a', type: 'unit', dying: true, dyingAt: 0 },
        { id: 'b', type: 'unit', dying: false },
        { id: 'c', type: 'building', dying: true, dyingAt: 0 },
        { id: 'd', type: 'unit' },
      ];
      expect(fadedCorpses(ents, DEATH_FADE_S - 0.001)).toEqual([]);
      expect(fadedCorpses(ents, DEATH_FADE_S)).toEqual(['a']);
    });

    it('empty iterable -> []', () => {
      expect(fadedCorpses([], 5)).toEqual([]);
    });
  });
});

// ------------------------------------------------------------
// Combat side: units are no longer deleted on kill (the store's
// tick sweep does it after the fade); buildings keep the instant
// delete; corpses must not be attacked again.
// ------------------------------------------------------------
const pathfinder = {
  findPath: (from: Vector3, to: Vector3): Vector3[] => [{ ...from }, { ...to }],
  toGrid: (pos: Vector3): [number, number] => [Math.round(pos.z), Math.round(pos.x)],
  grid: Array.from({ length: 10 }, () => Array(10).fill(true)),
  cellSize: 1,
};

function makeWarrior(id: string, pos: Vector3): Unit {
  return {
    id, type: 'unit', unitType: 'warrior', faction: 'player_1',
    action: 'attacking', inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 1, hp: 100, maxHp: 100,
    position: { ...pos },
  };
}

function makeEnemyBuilding(id: string, pos: Vector3, hp = 100): BaseEntity {
  return {
    id, type: 'building', buildingType: 'towncenter', faction: 'neutral_ai',
    hp, maxHp: 100, productionQueue: [], researchProgress: {},
    position: { ...pos },
  } as unknown as BaseEntity;
}

describe('#28 combat side — corpse handling', () => {
  let combat: CombatSystem;
  let entities: Map<string, BaseEntity>;

  beforeEach(() => {
    combat = new CombatSystem();
    entities = new Map();
  });

  it('unit kill fires onKill but keeps the entity for the fade', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 });
    const e = makeWarrior('e1', { x: 1, y: 0, z: 0 });
    e.faction = 'neutral_ai'; // makeWarrior defaults to player_1 — the #12
    e.hp = 5; // ally guard would drop the order; this is an enemy duel
    w.target = { ...e.position };
    w.targetId = e.id;
    entities.set(w.id, w);
    entities.set(e.id, e);

    const kills: string[] = [];
    combat.tick(entities, pathfinder, 1000, { onKill: (id) => kills.push(id) });
    expect(e.hp).toBe(0);
    expect(kills).toEqual(['e1']);
    // #28: the corpse stays in the map until the store's tick sweep.
    expect(entities.has('e1')).toBe(true);
    expect(w.action).toBe('idle');
  });

  it('building kill still deletes instantly', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 });
    const b = makeEnemyBuilding('b1', { x: 1, y: 0, z: 0 }, 5);
    w.target = { ...b.position };
    w.targetId = b.id;
    entities.set(w.id, w);
    entities.set(b.id, b);

    const kills: string[] = [];
    combat.tick(entities, pathfinder, 1000, { onKill: (id) => kills.push(id) });
    expect(kills).toEqual(['b1']);
    expect(entities.has('b1')).toBe(false);
  });

  it('a corpse (hp <= 0) is not attacked again', () => {
    const w = makeWarrior('w1', { x: 0, y: 0, z: 0 });
    const corpse = makeWarrior('c1', { x: 1, y: 0, z: 0 });
    corpse.faction = 'neutral_ai'; // enemy — otherwise the #12 guard fires first
    corpse.hp = 0;
    w.target = { ...corpse.position };
    w.targetId = corpse.id;
    entities.set(w.id, w);
    entities.set(corpse.id, corpse);

    let hits = 0;
    combat.tick(entities, pathfinder, 1000, { onHit: () => hits++ });
    expect(hits).toBe(0);
    expect(w.action).toBe('idle');
    expect(corpse.hp).toBe(0);
  });
});

// ------------------------------------------------------------
// Store wiring: onKill marks dying (flash dropped), the tick
// sweep deletes the corpse after DEATH_FADE_S of sim time, and
// resetMatch clears the flash map.
// ------------------------------------------------------------
describe('#28 store wiring — dying mark, flash drop, sweep', () => {
  it('marks the killed unit dying, keeps it briefly, then sweeps it', () => {
    const store = createGameStore();
    seedSimWorld(store);
    const s = () => store.getState();

    const dummy = s().addUnit({ unitType: 'lumberjack', faction: 'neutral_ai', position: { x: 20, y: 0, z: 20 } });
    (s().entitiesById.get(dummy) as { noAutoGather?: boolean }).noAutoGather = true;
    const killer = s().addUnit({ unitType: 'warrior', faction: 'player_1', position: { x: 20, y: 0, z: 21 } });
    expect(s().attackUnit(killer, dummy)).toBe(true);
    (s().entitiesById.get(killer) as Unit).attackDamage = 999; // one-shot for determinism

    simulate(store, 0.2); // 2 ticks @ 100 ms — the first hit is lethal
    const mid = s().entitiesById.get(dummy);
    expect(mid).toBeDefined(); // corpse still inside the fade window
    expect((mid as Unit).dying).toBe(true);
    expect(mid!.hp).toBe(0);
    expect(s().unitFlashes[dummy]).toBeUndefined(); // flash dropped on kill

    simulate(store, 0.5); // >= DEATH_FADE_S of sim time -> tick sweep
    expect(s().entitiesById.has(dummy)).toBe(false);
    expect(s().selection.selectedUnitIds).not.toContain(dummy);
  });

  it('resetMatch clears the flash map (#28 no leak across matches)', () => {
    const store = createGameStore();
    seedSimWorld(store);
    store.setState({ unitFlashes: { leftover: 99 } });
    store.getState().resetMatch();
    expect(store.getState().unitFlashes).toEqual({});
  });
});