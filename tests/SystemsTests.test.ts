import { describe, it, expect, beforeEach } from 'vitest'
import { AStarPathfinder } from '../src/systems/AStarPathfinder'
import { PlacementSystem } from '../src/systems/PlacementSystem'
import { advanceUnit } from '../src/systems/MovementSystem'
import { GatheringSystem } from '../src/systems/GatheringSystem'
import { TerrainGenerator } from '../src/systems/TerrainGenerator'
import { TechTreeSystem, TECH_TREE, MAX_TIERS } from '../src/systems/TechTreeSystem'
import { BUILDING_HP, BUILD_SECONDS, SITE_HP_FRACTION } from '../src/systems/BuildMenuLogic'
import { createGameStore } from '../src/store/gameStore'
import { seedSimWorld } from './helpers/simClock'
import { UNIT_COSTS } from '../src/systems/ProductionLogic'
import { gameStore } from '../src/store/gameStore'
import type { Building } from '../src/types'
import type { BaseEntity, ResourceNode, Unit } from '../src/types'

const pos = (x: number, z: number) => ({ x, y: 0, z })

describe('TechTreeSystem', () => {
  it('has exactly 3 paths with max 3 tiers each', () => {
    expect(Object.keys(TECH_TREE)).toEqual(['economy', 'military', 'defense'])
    for (const tiers of Object.values(TECH_TREE)) {
      expect(tiers.length).toBe(MAX_TIERS)
    }
  })

  it('research completes a tier after enough time once started', () => {
    const t = new TechTreeSystem()
    expect(t.startResearch('economy')).toBe(true)
    let done: { path: string; tier: number } | null = null
    for (let i = 0; i < 1000 && !done; i++) done = t.tickResearch(1)
    expect(done?.path).toBe('economy')
    expect(t.getState().completed.economy).toBe(1)
    expect(t.bonuses().gatherRateBonus).toBe(1)
  })

  it('does not progress without an active research', () => {
    const t = new TechTreeSystem()
    expect(t.tickResearch(1)).toBeNull()
    expect(t.getState().completed.military).toBe(0)
  })

  it('allows only one active path at a time (#2)', () => {
    const t = new TechTreeSystem()
    expect(t.startResearch('economy')).toBe(true)
    expect(t.startResearch('military')).toBe(false)
    expect(t.getState().activePath).toBe('economy')
  })

  it('caps at max tiers', () => {
    const t = new TechTreeSystem()
    for (let tier = 0; tier < MAX_TIERS; tier++) {
      expect(t.startResearch('defense')).toBe(true)
      for (let i = 0; i < 1000; i++) {
        if (t.tickResearch(1)) break
      }
    }
    expect(t.getState().completed.defense).toBe(MAX_TIERS)
    expect(t.nextTier('defense')).toBeNull()
    expect(t.startResearch('defense')).toBe(false)
    expect(t.bonuses().buildingHpBonus).toBe(MAX_TIERS)
  })
})

describe('Area selection', () => {
  it('selects units within a radius and excludes distant ones', () => {
    const s = gameStore.getState()
    const near1 = s.addUnit({ unitType: 'warrior', position: { x: 10, y: 0, z: 10 } })
    const near2 = s.addUnit({ unitType: 'warrior', position: { x: 12, y: 0, z: 11 } })
    const far = s.addUnit({ unitType: 'warrior', position: { x: 40, y: 0, z: 40 } })

    const ids = gameStore.getState().selectUnitsInArea({ x: 11, z: 10 }, 3)
    expect(ids.sort()).toEqual([near1, near2].sort())
    expect(gameStore.getState().selection.selectedUnitIds.sort()).toEqual([near1, near2].sort())
    expect(ids).not.toContain(far)
  })

  it('area selection clears building selection', () => {
    const s = gameStore.getState()
    const b = s.addBuilding({ buildingType: 'barracks', position: { x: 25, y: 0, z: 25 } })
    expect(b).not.toBeNull()
    s.selectBuilding(b!)
    gameStore.getState().selectUnitsInArea({ x: 25, z: 25 }, 1)
    expect(gameStore.getState().selection.selectedBuildingId).toBeUndefined()
  })
})

describe('Building selection + spawn queue', () => {
  it('selectBuilding sets selection and rejects non-buildings', () => {
    const s = gameStore.getState()
    const b = s.addBuilding({ buildingType: 'barracks', position: { x: 10, y: 0, z: 10 } })
    s.selectBuilding(b)
    expect(gameStore.getState().selection.selectedBuildingId).toBe(b)

    const u = s.addUnit({ unitType: 'warrior', position: { x: 11, y: 0, z: 10 } })
    s.selectBuilding(u) // not a building -> ignored
    expect(gameStore.getState().selection.selectedBuildingId).toBe(b)
  })

  it('queueProduction adds to the building queue (cost charged, #3)', () => {
    const s = gameStore.getState()
    gameStore.setState({ playerResources: { wood: 100, gold: 200 } })
    // #15: placement now rejects map-splitting cells ((20,20) is an
    // articulation point on the default terrain) — use the first cell that
    // accepts a barracks instead of a fixed coordinate.
    let b: string | null = null
    for (let r = 2; r < 48 && !b; r++) {
      for (let c = 2; c < 48 && !b; c++) {
        // #64: instant — this test is about the queue/cost, not construction.
        b = s.addBuilding({ buildingType: 'barracks', position: { x: c + 0.5, y: 0, z: r + 0.5 }, instant: true })
      }
    }
    expect(b).not.toBeNull()
    const ok = gameStore.getState().queueProduction(b, 'warrior')
    expect(ok).toBe(true)
    expect(gameStore.getState().playerResources.gold).toBe(200 - UNIT_COSTS.warrior.gold)
    const building = gameStore.getState().entitiesById.get(b) as Building
    expect(building.productionQueue.length).toBe(1)
    expect(building.productionQueue[0].unitTypeId).toBe('warrior')
  })

  it('deselectAll clears building selection', () => {
    const s = gameStore.getState()
    const b = s.addBuilding({ buildingType: 'towncenter', position: { x: 30, y: 0, z: 30 } })
    s.selectBuilding(b)
    s.deselectAll()
    expect(gameStore.getState().selection.selectedBuildingId).toBeUndefined()
  })
})

describe('TerrainGenerator', () => {
  it('is deterministic for the same seed', () => {
    const a = new TerrainGenerator(20, 1, 42).snapshot()
    const b = new TerrainGenerator(20, 1, 42).snapshot()
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })

  it('produces different terrain for different seeds', () => {
    const a = new TerrainGenerator(20, 1, 42).snapshot()
    const b = new TerrainGenerator(20, 1, 99).snapshot()
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b))
  })

  it('water and mountain cells are impassable, grass passable', () => {
    const snap = new TerrainGenerator(20, 1, 7).snapshot()
    for (const row of snap) for (const c of row) {
      expect(c.passable).toBe(c.type === 'grass')
    }
  })

  it('keeps the spawn center passable', () => {
    const t = new TerrainGenerator(20, 1, 1337)
    expect(t.cellAt(10, 10)!.passable).toBe(true)
  })

  it('marks impassable cells blocked in the pathfinder grid', () => {
    const pf = new AStarPathfinder({ gridSize: 20, cellSize: 1 })
    const t = new TerrainGenerator(20, 1, 7)
    t.applyToPathfinder(pf)
    const snap = t.snapshot()
    for (let r = 0; r < 20; r++) for (let c = 0; c < 20; c++) {
      expect(pf.grid[r][c]).toBe(snap[r][c].passable)
    }
  })
})

describe('AStarPathfinder', () => {
  let pf: AStarPathfinder
  beforeEach(() => { pf = new AStarPathfinder({ gridSize: 10, cellSize: 1 }) })

  it('finds a straight path on an empty grid', () => {
    const path = pf.findPath(pos(0, 0), pos(5, 0))
    expect(path.length).toBe(6) // 6 cells: (0,0)..(5,0)
    // endpoints are cell centers
    expect(path[0]).toEqual({ x: 0.5, y: 0, z: 0.5 })
    expect(path[path.length - 1]).toEqual({ x: 5.5, y: 0, z: 0.5 })
  })

  it('routes around a blocked wall through the gap', () => {
    // Wall on row 2, cols 0-8, leaving a gap at col 9
    pf.blockCells('b1', 2, 2, 0, 8)
    const path = pf.findPath(pos(0, 0), pos(0, 5)) // start (0,0) -> end grid (5,0)
    expect(path.length).toBeGreaterThan(5) // must detour through the gap
    // every path point must be passable (never on a blocked cell)
    for (const pt of path) {
      const [r, c] = pf.toGrid(pt)!
      expect(pf.grid[r][c]).toBe(true)
    }
    // the detour must pass through the gap cell (2,9)
    const cells = path.map((pt) => pf.toGrid(pt)!.join(','))
    expect(cells).toContain('2,9')
  })

  it('returns empty path when target is unreachable', () => {
    pf.blockCells('b1', 0, 9, 0, 9) // everything blocked
    expect(pf.findPath(pos(0, 0), pos(9, 9))).toEqual([])
  })

  it('unblocking cells restores connectivity', () => {
    pf.blockCells('b1', 2, 2, 0, 9)
    pf.unblockCells('b1')
    const path = pf.findPath(pos(0, 0), pos(0, 5))
    expect(path.length).toBeGreaterThan(1)
  })

  it('toPublic exposes a live grid view (regression: getter lost `this`)', () => {
    const pub = pf.toPublic()
    expect(pub.grid.length).toBe(10)
    expect(pub.grid[0][0]).toBe(true)
    expect(pub.gridSize).toBe(10)
    expect(pub.cellSize).toBe(1)
    // Mutations after toPublic() must be visible through the public view.
    pf.blockCells('b1', 3, 3, 3, 3)
    expect(pub.grid[3][3]).toBe(false)
  })
})

describe('PlacementSystem', () => {
  let pf: AStarPathfinder
  let ps: PlacementSystem
  beforeEach(() => {
    pf = new AStarPathfinder({ gridSize: 10, cellSize: 1 })
    ps = new PlacementSystem(pf)
  })

  it('places a building on a free cell', () => {
    expect(ps.place('b1', pos(3, 3))).toBe(true)
    expect(pf.grid[3][3]).toBe(false)
  })

  it('rejects placement on an occupied cell', () => {
    ps.place('b1', pos(3, 3))
    expect(ps.place('b2', pos(3, 3))).toBe(false)
  })

  it('rejects out-of-bounds placement', () => {
    expect(ps.place('b1', pos(99, 99))).toBe(false)
  })

  it('removing a building frees its cell', () => {
    ps.place('b1', pos(3, 3))
    ps.remove('b1')
    expect(pf.grid[3][3]).toBe(true)
  })
})

describe('MovementSystem', () => {
  const unit: Unit = {
    id: 'u1', type: 'unit', unitType: 'worker', faction: 'player_1',
    position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100,
    inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20, target: { x: 5, y: 0, z: 0 }, path: [{ x: 5, y: 0, z: 0 }],
    action: 'moving', moveSpeed: 10,
  }

  it('advances along the path by speed*dt', () => {
    advanceUnit(unit, 0.1) // 1 unit step
    expect(unit.position.x).toBeCloseTo(1)
    expect(unit.path.length).toBe(1)
  })

  it('consumes waypoint on arrival', () => {
    const u = { ...unit, position: { x: 4.95, y: 0, z: 0 }, path: [{ x: 5, y: 0, z: 0 }] }
    advanceUnit(u, 0.1)
    expect(u.path.length).toBe(0)
    expect(u.position.x).toBeCloseTo(5)
  })

  it('does nothing when idle', () => {
    const u = { ...unit, position: { x: 0, y: 0, z: 0 }, action: 'idle' as const, path: [{ x: 5, y: 0, z: 0 }] }
    advanceUnit(u, 1)
    expect(u.position.x).toBe(0)
  })
})

describe('GatheringSystem', () => {
  // #82: the resource comes from the target node, never the unit type.
  function gatherMap(unitType: 'worker' | 'warrior', nodeResource: 'gold' | 'wood'): Map<string, Unit> {
    const nodes = new Map<string, BaseEntity>()
    nodes.set('node', {
      id: 'node', type: 'resource_node', resourceType: nodeResource,
      position: { x: 5, y: 0, z: 5 }, amount: 100, maxAmount: 100, ratePerSecond: 2,
    } as ResourceNode)
    const units = new Map<string, Unit>()
    units.set('u1', {
      id: 'u1', type: 'unit', unitType, faction: 'player_1',
      position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100, moveSpeed: 10,
      inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20, target: null, path: [],
      action: 'gathering', targetNodeId: 'node',
    })
    const m = new Map<string, BaseEntity>(units)
    for (const [k, v] of nodes) m.set(k, v)
    return m as unknown as Map<string, Unit>
  }

  it('#82: a worker on a gold node gathers gold', () => {
    const gathered: Array<[string, number]> = []
    new GatheringSystem().tick(gatherMap('worker', 'gold') as never, { wood: 0, gold: 0 }, (_u, res, amt) => {
      gathered.push([res, amt])
    }, 1)
    expect(gathered).toContainEqual(['gold', 2])
  })

  it('#82: a worker on a wood node gathers wood (the old lumberjack rule)', () => {
    const gathered: Array<[string, number]> = []
    new GatheringSystem().tick(gatherMap('worker', 'wood') as never, { wood: 0, gold: 0 }, (_u, res, amt) => {
      gathered.push([res, amt])
    }, 1)
    expect(gathered).toContainEqual(['wood', 2])
  })

  it('idle units gather nothing', () => {
    const units = new Map<string, Unit>()
    units.set('u1', {
      id: 'u1', type: 'unit', unitType: 'worker', faction: 'player_1',
      position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100,
      inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20, target: null, path: [], action: 'idle',
    })
    const gathered: Array<[string, number]> = []
    new GatheringSystem().tick(units, { wood: 0, gold: 0 }, (_u, res, amt) => {
      gathered.push([res, amt])
    }, 1)
    expect(gathered.length).toBe(0)
  })

  it('gathering fills unit inventory (not the global pool directly)', () => {
    const units = new Map<string, Unit>()
    const u = {
      id: 'u1', type: 'unit' as const, unitType: 'worker', faction: 'player_1',
      position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100,
      inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20, target: null, path: [], action: 'gathering',
    }
    units.set('u1', u)
    new GatheringSystem().tick(units, { wood: 0, gold: 0 }, (unit, res, amt) => {
      if (res === 'gold') unit.inventory.gold += amt
      else unit.inventory.wood += amt
    }, 1)
    expect(u.inventory.gold).toBe(2)
    expect(u.inventory.wood).toBe(0)
  })

  it('full inventory triggers return-to-base transition', () => {
    const units = new Map<string, Unit>()
    const u = {
      id: 'u1', type: 'unit' as const, unitType: 'worker', faction: 'player_1',
      position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100,
      inventory: { wood: 0, gold: 18 }, maxInventoryCapacity: 20, target: null, path: [], action: 'gathering',
    }
    units.set('u1', u)
    let transitioned = false
    new GatheringSystem().tick(units, { wood: 0, gold: 0 }, (unit, res, amt) => {
      const room = unit.maxInventoryCapacity - (unit.inventory.wood + unit.inventory.gold)
      const take = Math.min(amt, room)
      if (take <= 0) return
      unit.inventory.gold += take
      if (unit.inventory.wood + unit.inventory.gold >= unit.maxInventoryCapacity) transitioned = true
    }, 1)
    expect(transitioned).toBe(true)
    expect(u.inventory.gold).toBe(20)
  })

  it('scales yield by dt — half a second yields rate/2, not the flat rate (#4)', () => {
    const units = new Map<string, BaseEntity>()
    units.set('gold', {
      id: 'gold', type: 'resource_node', resourceType: 'gold',
      position: { x: 5, y: 0, z: 5 }, amount: 100, maxAmount: 100, ratePerSecond: 2,
    } as ResourceNode)
    units.set('wood', {
      id: 'wood', type: 'resource_node', resourceType: 'wood',
      position: { x: -5, y: 0, z: 5 }, amount: 100, maxAmount: 100, ratePerSecond: 2,
    } as ResourceNode)
    const mkWorker = (id: string, node: string): Unit => ({
      id, type: 'unit', unitType: 'worker', faction: 'player_1',
      position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100, moveSpeed: 10,
      inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20, target: null, path: [],
      action: 'gathering', targetNodeId: node,
    })
    units.set('u1', mkWorker('u1', 'gold'))
    units.set('u2', mkWorker('u2', 'wood'))

    const gathered: Array<[string, number]> = []
    new GatheringSystem().tick(units as Map<string, Unit>, { wood: 0, gold: 0 }, (_u, res, amt) => {
      gathered.push([res, amt])
    }, 0.5)

    // #82: both workers gather at 2/s × 0.5s = 1 — resource from the node
    expect(gathered).toContainEqual(['gold', 1])
    expect(gathered).toContainEqual(['wood', 1])
  })
})

describe('Building HP per type (#13)', () => {
  it('defines distinct HP for every building type', () => {
    expect(BUILDING_HP).toEqual({
      towncenter: 1500,
      barracks: 800,
      bow_caserne: 700,
      mine_fortress: 900,
      watchtower: 600,
      fortress: 1200,
      mill: 500,
      house: 400, // #69
    })
    const values = Object.values(BUILDING_HP)
    expect(new Set(values).size).toBe(values.length)
  })

  it('addBuilding applies type-specific HP', () => {
    const store = createGameStore()
    seedSimWorld(store)
    const tc = [...store.getState().entitiesById.values()].find(
      (e) => e.type === 'building' && e.faction === 'player_1' && e.buildingType === 'towncenter',
    )!
    expect((tc as Building).maxHp).toBe(BUILDING_HP.towncenter)

    const millId = store.getState().addBuilding({ buildingType: 'mill', position: { x: 24, y: 0, z: 36 } })
    expect(millId).toBeTruthy()
    const mill = store.getState().entitiesById.get(millId!) as Building
    expect(mill.maxHp).toBe(BUILDING_HP.mill)
    // #64: a fresh building is a construction site — it starts at the
    // site HP fraction and rises to full maxHp when construction ends.
    expect(mill.state).toBe('site')
    expect(mill.hp).toBe(Math.max(1, Math.round(BUILDING_HP.mill * SITE_HP_FRACTION)))
    expect(mill.buildRemaining).toBe(BUILD_SECONDS.mill)
  })
})
