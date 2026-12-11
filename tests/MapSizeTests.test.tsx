// ============================================================
// Issue #79 — map-size presets + ResourcePlacer
//
// Covers the store-level map resize (terrain AND pathfinder must stay
// in lockstep), the placer's invariants (mirror symmetry → both sides
// of the map carry equal resources, amount range, spacing, occupancy,
// determinism), the seeded world on the large presets (node count
// scales with area, every node reachable from a base — the issue's
// fairness + connectivity acceptance criteria) and the main-menu
// preset selection.
// ============================================================

import { describe, expect, it } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { createGameStore } from '../src/store/gameStore'
import { gameStore } from '../src/store/gameStore'
import { MainMenu } from '../src/components/MainMenu'
import { TerrainGenerator } from '../src/systems/TerrainGenerator'
import { planResourceNodes, pairCountFor } from '../src/systems/ResourcePlacer'
import { seedWorld } from '../src/store/seedWorld'
import type { Building, ResourceNode } from '../src/types'

type Store = ReturnType<typeof createGameStore>

const nodesOf = (s: ReturnType<Store['getState']>): ResourceNode[] =>
  [...s.entitiesById.values()].filter((e) => e.type === 'resource_node') as ResourceNode[]

const townCentersOf = (s: ReturnType<Store['getState']>): Building[] =>
  ([...s.entitiesById.values()].filter((e) => e.type === 'building') as Building[])
    .filter((b) => b.buildingType === 'towncenter')

/** 4-connected flood fill over passable terrain from (tcX, tcZ). */
function reachableFrom(terrain: TerrainGenerator, tcX: number, tcZ: number): Set<string> {
  const grid = terrain.snapshot()
  const rows = grid.length
  const cols = grid[0]?.length ?? 0
  const seen = new Set<string>()
  if (tcX < 0 || tcZ < 0 || tcZ >= rows || tcX >= cols || !grid[tcZ][tcX].passable) return seen
  const stack: [number, number][] = [[tcX, tcZ]]
  seen.add(`${tcX},${tcZ}`)
  while (stack.length) {
    const [x, z] = stack.pop()!
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx
      const nz = z + dz
      if (nx < 0 || nz < 0 || nz >= rows || nx >= cols) continue
      if (!grid[nz][nx].passable || seen.has(`${nx},${nz}`)) continue
      seen.add(`${nx},${nz}`)
      stack.push([nx, nz])
    }
  }
  return seen
}

describe('ResourcePlacer — pure invariants (#79)', () => {
  it('pair count scales with map area (1 pair per 20×20, clamped)', () => {
    expect(pairCountFor(50, {})).toBe(6) // 2500/400 = 6.25 → 6
    expect(pairCountFor(64, {})).toBe(10) // 4096/400 ≈ 10
    expect(pairCountFor(96, {})).toBe(23) // 9216/400 ≈ 23
    expect(pairCountFor(128, {})).toBe(41) // 16384/400 ≈ 41
    // Clamps: tiny maps keep the minimum, huge ones the maximum.
    expect(pairCountFor(16, {})).toBe(2)
    expect(pairCountFor(512, {})).toBe(64)
    expect(pairCountFor(4096, { cellsPerPair: 10_000_000, minPairs: 3, maxPairs: 5 })).toBe(3)
  })

  it('mirror symmetry: every node has a twin with equal amount and opposite type', () => {
    const terrain = new TerrainGenerator(64, 1, 42)
    const plans = planResourceNodes(terrain, { seed: 42 })
    expect(plans.length).toBeGreaterThan(0)
    expect(plans.length % 2).toBe(0) // pairs are atomic
    const n = 64
    for (const p of plans) {
      const twin = plans.find((q) => q.x === n - 1 - p.x && q.z === n - 1 - p.z && q !== p)
      expect(twin, `node (${p.x},${p.z}) has a mirror twin`).toBeDefined()
      expect(twin!.amount).toBe(p.amount) // same reserves — exact fairness
      expect(twin!.type).not.toBe(p.type) // opposite type — both sides get gold AND wood
    }
  })

  it('amounts stay inside [300, 500] and the plan is deterministic per seed', () => {
    const terrain = new TerrainGenerator(96, 1, 7)
    const a = planResourceNodes(terrain, { seed: 7 })
    const b = planResourceNodes(terrain, { seed: 7 })
    expect(a).toEqual(b) // same seed → same plan
    expect(a.length).toBeGreaterThan(0)
    for (const p of a) {
      expect(p.amount).toBeGreaterThanOrEqual(300)
      expect(p.amount).toBeLessThanOrEqual(500)
    }
  })

  it('honours spacing, occupancy and gives up gracefully when space runs out', () => {
    const terrain = new TerrainGenerator(64, 1, 5)
    const occupied = new Set<string>()
    const plans = planResourceNodes(terrain, { seed: 5, minSpacing: 3 }, occupied)
    // No two nodes closer than the spacing (Chebyshev).
    for (let i = 0; i < plans.length; i++) {
      for (let j = i + 1; j < plans.length; j++) {
        const gap = Math.max(Math.abs(plans[i].x - plans[j].x), Math.abs(plans[i].z - plans[j].z))
        expect(gap, `nodes (${plans[i].x},${plans[i].z}) / (${plans[j].x},${plans[j].z}) spaced`).toBeGreaterThanOrEqual(3)
      }
    }
    // Every planned cell is registered in the occupancy set.
    for (const p of plans) expect(occupied.has(`${p.x},${p.z}`)).toBe(true)
    // A fully occupied map yields no nodes at all.
    const all = new Set<string>()
    const grid = terrain.snapshot()
    for (let z = 0; z < grid.length; z++) for (let x = 0; x < grid[z].length; x++) all.add(`${x},${z}`)
    expect(planResourceNodes(terrain, { seed: 5 }, all)).toEqual([])
  })

  it('places nodes on a map smaller than one full pair-area', () => {
    // Fake 8×8 all-passable terrain — below the 400-cell pair area, so
    // the minPairs clamp (2) decides.
    const grid = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => ({ passable: true })))
    const fake = { snapshot: () => grid }
    const plans = planResourceNodes(fake, { seed: 1, gridSize: 8 })
    expect(plans.length).toBe(4) // 2 pairs × 2 nodes
  })
})

describe('store — map size resize (#79)', () => {
  it('default store keeps the historical 50×50 map', () => {
    const store = createGameStore()
    const s = store.getState()
    expect(s.terrain.gridSize).toBe(50)
    expect(s.pathfinder.grid.length).toBe(50)
    expect(s.pathfinder.grid[0].length).toBe(50)
  })

  it('startMatch resizes terrain AND pathfinder together', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ seed: 7, mapSize: 96 })
    const s = store.getState()
    expect(s.terrain.gridSize).toBe(96)
    expect(s.pathfinder.grid.length).toBe(96)
    expect(s.pathfinder.grid[0].length).toBe(96)
    expect(s.terrain.seed).toBe(7)
    expect(townCentersOf(s).length).toBeGreaterThanOrEqual(2)
    // resetMatch keeps the new size (map is part of the match state).
    store.getState().resetMatch()
    expect(store.getState().terrain.gridSize).toBe(96)
    expect(store.getState().pathfinder.grid.length).toBe(96)
  })

  it('seed-only startMatch preserves the current map size', () => {
    const store = createGameStore(undefined, { startInMenu: true })
    store.getState().startMatch({ mapSize: 64 })
    store.getState().startMatch({ seed: 99 })
    const s = store.getState()
    expect(s.terrain.gridSize).toBe(64)
    expect(s.terrain.seed).toBe(99)
    expect(s.pathfinder.grid.length).toBe(64)
  })

  it('mapSize as a store option seeds that size from the start', () => {
    const store = createGameStore(undefined, { mapSize: 64, aiSystems: [] })
    seedWorld(store.getState())
    const s = store.getState()
    expect(s.terrain.gridSize).toBe(64)
    expect(s.pathfinder.grid.length).toBe(64)
    expect(nodesOf(s).length).toBeGreaterThan(0)
  })
})

describe('seeded world on large maps — #79 acceptance criteria', () => {
  const largeStore = (seed: number, mapSize: number): Store => {
    const store = createGameStore(undefined, { startInMenu: true, aiSystems: [] })
    store.getState().startMatch({ seed, mapSize })
    return store
  }

  it('node count scales with area and every node is reachable from a base', () => {
    for (const seed of [1337, 42, 900113]) {
      const s = largeStore(seed, 96).getState()
      const nodes = nodesOf(s)
      // 96×96 → 23 pairs planned; mirror/validation failures may drop
      // some, but the economy must clearly exceed the old 2-node seed.
      expect(nodes.length, `seed ${seed}: nodes scale with area`).toBeGreaterThanOrEqual(10)
      expect(nodes.length % 2, `seed ${seed}: pairs are atomic`).toBe(0)

      const tcs = townCentersOf(s)
      const playerTc = tcs.find((b) => b.faction === 'player_1')!
      const aiTc = tcs.find((b) => b.faction === 'neutral_ai')
      const playerReach = reachableFrom(s.terrain, playerTc.position.x, playerTc.position.z)
      const aiReach = aiTc ? reachableFrom(s.terrain, aiTc.position.x, aiTc.position.z) : new Set<string>()
      for (const n of nodes) {
        const key = `${n.position.x},${n.position.z}`
        expect(
          playerReach.has(key) || aiReach.has(key),
          `seed ${seed}: node (${n.position.x},${n.position.z}) reachable from a base`,
        ).toBe(true)
      }
    }
  })

  it('fairness: both sides of the map carry (near-)equal total resources', () => {
    for (const seed of [1337, 42, 900113, 777777]) {
      const s = largeStore(seed, 96).getState()
      const nodes = nodesOf(s)
      const tcs = townCentersOf(s)
      const playerTc = tcs.find((b) => b.faction === 'player_1')!
      const aiTc = tcs.find((b) => b.faction === 'neutral_ai')!
      let playerTotal = 0
      let aiTotal = 0
      for (const n of nodes) {
        const dPlayer = Math.hypot(n.position.x - playerTc.position.x, n.position.z - playerTc.position.z)
        const dAi = Math.hypot(n.position.x - aiTc.position.x, n.position.z - aiTc.position.z)
        if (dPlayer <= dAi) playerTotal += n.amount
        else aiTotal += n.amount
      }
      const total = playerTotal + aiTotal
      const spread = Math.abs(playerTotal - aiTotal) / total
      expect(spread, `seed ${seed}: resources per side within 20% (player ${playerTotal} vs ai ${aiTotal})`).toBeLessThanOrEqual(0.2)
      // Gold and wood totals are exactly equal by mirror construction.
      const gold = nodes.filter((n) => n.resourceType === 'gold').reduce((a, n) => a + n.amount, 0)
      const wood = nodes.filter((n) => n.resourceType === 'wood').reduce((a, n) => a + n.amount, 0)
      expect(gold, `seed ${seed}: gold == wood`).toBe(wood)
    }
  })

  it('the old 2×100 starvation seed is gone on the default map', () => {
    const store = createGameStore(undefined, { startInMenu: true, aiSystems: [] })
    store.getState().startMatch({ seed: 1337 })
    const nodes = nodesOf(store.getState())
    const total = nodes.reduce((a, n) => a + n.amount, 0)
    expect(nodes.length).toBeGreaterThanOrEqual(10) // 50×50 → 6 pairs
    expect(total).toBeGreaterThanOrEqual(3000) // vs. 200 before #79
  })
})

describe('main menu — map size presets (#79)', () => {
  it('offers Klein/Mittel/Groß, defaults to Mittel, and the choice reaches startMatch', () => {
    render(<MainMenu />)
    // getByTestId throws when missing — presence is asserted implicitly.
    screen.getByTestId('menu-mapsize-64')
    screen.getByTestId('menu-mapsize-96')
    screen.getByTestId('menu-mapsize-128')
    // Default: Mittel (96) — the issue's complaint was the tiny 50 map.
    expect(screen.getByTestId('menu-mapsize-96').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('menu-mapsize-64').getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByTestId('menu-mapsize-128'))
    expect(screen.getByTestId('menu-mapsize-128').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByTestId('menu-start'))
    // The singleton store (what MainMenu drives) picked up the preset.
    expect(gameStore.getState().terrain.gridSize).toBe(128)
    expect(gameStore.getState().pathfinder.grid.length).toBe(128)
    expect(gameStore.getState().phaseConfig.phase).toBe('playing')
  })
})