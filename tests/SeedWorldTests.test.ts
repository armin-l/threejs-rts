// ============================================================
// Seed-world regression tests (#77)
//
// The old seeder hardcoded player TC (16,16), barracks (32,24),
// nodes (12,28)/(28,12) and workers (8,8)/(24,16) — while the seeded
// terrain puts water/mountain on ~15 % of every cell. On unlucky
// seeds the player base simply failed to place (addBuilding → null,
// silently ignored), nodes could land on water (unreachable economy)
// and workers inside mountains.
//
// These tests seed the world across ADVERSARIAL terrain seeds — the
// ones where the preferred spots are impassable — and assert the
// match is always viable: base placed, economy reachable through the
// real pathfinder, workers ordered, win condition calm at t=0.
// ============================================================

import { describe, expect, it } from 'vitest'
import { createGameStore } from '../src/store/gameStore'
import { seedWorld } from '../src/store/seedWorld'
import { TerrainGenerator } from '../src/systems/TerrainGenerator'
import type { Building, ResourceNode, Unit } from '../src/types'

type Store = ReturnType<typeof createGameStore>

/** Seeds where terrain cell (row, col) is impassable — the exact case
 *  the old hardcoded seeder failed on. Scanned deterministically. */
function seedsWithBlockedSpot(row: number, col: number, count = 3): number[] {
  const out: number[] = []
  for (let seed = 1; seed <= 400 && out.length < count; seed++) {
    const t = new TerrainGenerator(50, 1, seed)
    if (!t.cellAt(row, col)?.passable) out.push(seed)
  }
  return out
}

function seededStore(seed: number): Store {
  const store = createGameStore(undefined, { terrainSeed: seed, aiSystems: [] })
  seedWorld(store.getState())
  return store
}

/** The viability contract every seeded world must satisfy, on any seed. */
function expectViableWorld(seed: number): void {
  const s = seededStore(seed).getState()
  const buildings = [...s.entitiesById.values()].filter((e) => e.type === 'building') as Building[]
  const nodes = [...s.entitiesById.values()].filter((e) => e.type === 'resource_node') as ResourceNode[]
  const workers = [...s.entitiesById.values()].filter((e) => e.type === 'unit') as Unit[]

  // 1) Player base exists and is pre-built (#64 interplay: instant sites).
  const tc = buildings.find((b) => b.faction === 'player_1' && b.buildingType === 'towncenter')
  expect(tc, `seed ${seed}: player town center placed`).toBeDefined()
  expect(tc!.state ?? 'done', `seed ${seed}: town center pre-built`).toBe('done')
  const barracks = buildings.find((b) => b.faction === 'player_1' && b.buildingType === 'barracks')
  expect(barracks, `seed ${seed}: player barracks placed`).toBeDefined()

  // 2) AI base exists — otherwise the win condition ends the match at t=0.
  expect(
    buildings.some((b) => b.faction === 'neutral_ai' && b.buildingType === 'towncenter'),
    `seed ${seed}: AI town center placed`,
  ).toBe(true)

  // 3) Every building sits on passable ground.
  for (const b of buildings) {
    const cell = s.terrain.cellAt(b.position.z, b.position.x)
    expect(cell?.passable, `seed ${seed}: building at (${b.position.x},${b.position.z}) on passable cell`).toBe(true)
  }

  // 4) Both resource types exist, on passable, distinct cells.
  const gold = nodes.find((n) => n.resourceType === 'gold')
  const wood = nodes.find((n) => n.resourceType === 'wood')
  expect(gold, `seed ${seed}: gold node`).toBeDefined()
  expect(wood, `seed ${seed}: wood node`).toBeDefined()
  expect(
    gold!.position.x === wood!.position.x && gold!.position.z === wood!.position.z,
    `seed ${seed}: nodes on distinct cells`,
  ).toBe(false)
  for (const n of nodes) {
    expect(s.terrain.cellAt(n.position.z, n.position.x)?.passable, `seed ${seed}: node on passable cell`).toBe(true)
  }

  // 5) Two workers, ordered one to each node, with a REAL path between
  //    them (pathfinder includes building blocks — not just terrain).
  expect(workers, `seed ${seed}: two starting workers`).toHaveLength(2)
  const ordered = new Set(workers.map((w) => w.targetNodeId))
  expect(ordered.has(gold!.id) && ordered.has(wood!.id), `seed ${seed}: workers ordered to both nodes`).toBe(true)
  for (const w of workers) {
    expect(s.terrain.cellAt(w.position.z, w.position.x)?.passable, `seed ${seed}: worker on passable cell`).toBe(true)
    const node = s.entitiesById.get(w.targetNodeId!)!
    const path = s.pathfinder.findPath(w.position, node.position)
    expect(path.length, `seed ${seed}: worker ${w.id} can reach its node`).toBeGreaterThan(0)
  }

  // 6) Nobody wins at match start.
  expect(s.evaluateWin().winner, `seed ${seed}: no winner at t=0`).toBeNull()
}

describe('seedWorld terrain adaptation (#77)', () => {
  it('sanity: preferred spots DO get blocked on some seeds', () => {
    // With ~15 % impassable noise these scans always find hits; if they
    // ever stop doing so, the regression tests below would be vacuous.
    expect(seedsWithBlockedSpot(16, 16).length).toBeGreaterThan(0) // TC spot
    expect(seedsWithBlockedSpot(24, 32).length).toBeGreaterThan(0) // barracks spot
    expect(seedsWithBlockedSpot(28, 12).length).toBeGreaterThan(0) // gold node spot
    expect(seedsWithBlockedSpot(12, 28).length).toBeGreaterThan(0) // wood node spot
  })

  it('seeds a viable world on the default seed', () => {
    expectViableWorld(1337)
  })

  it('seeds a viable world on arbitrary seeds', () => {
    for (const seed of [42, 900113, 777777, 123456789]) expectViableWorld(seed)
  })

  it('seeds a viable world when the TC spot (16,16) is blocked', () => {
    const seeds = seedsWithBlockedSpot(16, 16)
    expect(seeds.length).toBeGreaterThan(0)
    for (const seed of seeds) expectViableWorld(seed)
  })

  it('seeds a viable world when the barracks spot (32,24) is blocked', () => {
    for (const seed of seedsWithBlockedSpot(24, 32)) expectViableWorld(seed)
  })

  it('seeds a viable world when node spots are blocked', () => {
    for (const seed of [...seedsWithBlockedSpot(28, 12), ...seedsWithBlockedSpot(12, 28)]) {
      expectViableWorld(seed)
    }
  })

  it('keeps the classic layout when the ground allows it', () => {
    // #78 changed which seeds allow the classic layout: seed 1337's barracks
    // spot (32,24) is mountain under patch-based generation. Seed 3 is the
    // first seed where every classic spot is grass (verified for seeds 1-400),
    // so the seeder keeps the classic positions there.
    const s = seededStore(3).getState()
    const buildings = [...s.entitiesById.values()].filter((e) => e.type === 'building') as Building[]
    const tc = buildings.find((b) => b.faction === 'player_1' && b.buildingType === 'towncenter')!
    const barracks = buildings.find((b) => b.faction === 'player_1' && b.buildingType === 'barracks')!
    expect({ x: tc.position.x, z: tc.position.z }).toEqual({ x: 16, z: 16 })
    expect({ x: barracks.position.x, z: barracks.position.z }).toEqual({ x: 32, z: 24 })
  })

  it('is deterministic per seed', () => {
    const signature = (seed: number): string => {
      const s = seededStore(seed).getState()
      return [...s.entitiesById.values()]
        .map((e) => `${e.type}:${e.position.x},${e.position.z}`)
        .sort()
        .join('|')
    }
    expect(signature(4242)).toBe(signature(4242))
  })
})