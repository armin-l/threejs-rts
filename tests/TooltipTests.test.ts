import { describe, it, expect } from 'vitest'
import { tooltipFor } from '../src/systems/TooltipSystem'
import { BUILD_COST } from '../src/systems/BuildMenuLogic'
import { UNIT_COSTS } from '../src/systems/ProductionLogic'
import type { Unit, Building, ResourceNode } from '../src/types'

describe('TooltipSystem', () => {
  it('builds unit tooltip with hp/action', () => {
    const u: Unit = {
      id: 'u1', type: 'unit', unitType: 'warrior', faction: 'player_1',
      position: { x: 1, y: 0, z: 1 }, hp: 50, maxHp: 100, action: 'attacking',
      inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
      target: null, path: [], moveSpeed: 10,
    }
    const t = tooltipFor(u)
    expect(t.title).toBe('Warrior')
    expect(t.lines).toContain('HP: 50/100')
    expect(t.lines).toContain('Action: attacking')
  })

  it('shows carried resources for gathering units (#61: Carry line)', () => {
    const u: Unit = {
      id: 'u2', type: 'unit', unitType: 'worker', faction: 'player_1',
      position: { x: 1, y: 0, z: 1 }, hp: 100, maxHp: 100, action: 'returning',
      inventory: { wood: 3, gold: 5 }, maxInventoryCapacity: 20,
      target: null, path: [], moveSpeed: 10,
    }
    const t = tooltipFor(u)
    // #61: workers show carried/effective capacity instead of the old
    // "Carrying" breakdown.
    expect(t.lines).toContain('Carry: 8/20')
  })

  it('builds building tooltip with queue count', () => {
    const b: Building = {
      id: 'b1', type: 'building', buildingType: 'barracks', faction: 'player_1',
      position: { x: 2, y: 0, z: 2 }, hp: 80, maxHp: 100,
      productionQueue: [{ unitTypeId: 'warrior', buildTimeSeconds: 10, elapsedSeconds: 4 }],
      researchProgress: {},
    }
    const t = tooltipFor(b)
    expect(t.title).toBe('Barracks')
    expect(t.lines).toContain('HP: 80/100')
    expect(t.lines.some((l) => l.includes('Queue: 1'))).toBe(true)
  })

  it('builds resource node tooltip with remaining amount', () => {
    const r: ResourceNode = {
      id: 'r1', type: 'resource_node', resourceType: 'gold', faction: 'player_1',
      position: { x: 3, y: 0, z: 3 }, hp: 1, maxHp: 1, amount: 120, ratePerSecond: 2,
    }
    const t = tooltipFor(r)
    expect(t.title).toContain('Gold')
    expect(t.lines).toContain('Remaining: 120')
    expect(t.lines).toContain('Rate: 2/s')
  })
})

// ------------------------------------------------------------
// #20: label coverage + cost lines — no raw type keys anywhere
// ------------------------------------------------------------

const ALL_BUILDING_TYPES: Building['buildingType'][] = [
  'towncenter', 'barracks', 'bow_caserne', 'mine_fortress', 'watchtower', 'fortress', 'mill',
]
const ALL_UNIT_TYPES: Unit['unitType'][] = [
  'worker', 'warrior', 'archer', 'sapper',
]

function mkBuilding(buildingType: Building['buildingType']): Building {
  return {
    id: `b-${buildingType}`, type: 'building', buildingType, faction: 'player_1',
    position: { x: 2, y: 0, z: 2 }, hp: 80, maxHp: 100,
    productionQueue: [], researchProgress: {},
  }
}

function mkUnit(unitType: Unit['unitType']): Unit {
  return {
    id: `u-${unitType}`, type: 'unit', unitType, faction: 'player_1',
    position: { x: 1, y: 0, z: 1 }, hp: 50, maxHp: 100, action: 'idle',
    inventory: { wood: 0, gold: 0 }, maxInventoryCapacity: 20,
    target: null, path: [], moveSpeed: 10,
  }
}

describe('TooltipSystem — label coverage (#20)', () => {
  it('building tooltips never fall back to raw keys (all 7 types)', () => {
    for (const buildingType of ALL_BUILDING_TYPES) {
      const t = tooltipFor(mkBuilding(buildingType))
      expect(t.title, buildingType).not.toBe(buildingType)
      expect(t.title.length, buildingType).toBeGreaterThan(0)
      expect(t.title, buildingType).not.toMatch(/_/)
    }
  })

  it('unit tooltips never fall back to raw keys (all 5 types)', () => {
    for (const unitType of ALL_UNIT_TYPES) {
      const t = tooltipFor(mkUnit(unitType))
      expect(t.title, unitType).not.toBe(unitType)
      expect(t.title.length, unitType).toBeGreaterThan(0)
      expect(t.title, unitType).not.toMatch(/_/)
    }
  })

  it('building tooltips show the build cost', () => {
    const t = tooltipFor(mkBuilding('barracks'))
    const cost = BUILD_COST.barracks
    expect(t.lines.some((l) => l.includes('Cost') && l.includes(`${cost.wood}`) && l.includes(`${cost.gold}`))).toBe(true)
  })

  it('unit tooltips show the unit cost', () => {
    const t = tooltipFor(mkUnit('archer'))
    const cost = UNIT_COSTS.archer
    expect(t.lines.some((l) => l.includes('Cost') && l.includes(`${cost.wood}`) && l.includes(`${cost.gold}`))).toBe(true)
  })
})

// ------------------------------------------------------------
// #61: the mill's carry bonus is visible in the tooltips
// ------------------------------------------------------------

describe('TooltipSystem — mill carry bonus (#61)', () => {
  it('worker tooltip capacity grows with owned mills', () => {
    const w = mkUnit('worker')
    w.inventory = { wood: 0, gold: 8 }
    expect(tooltipFor(w, 0).lines).toContain('Carry: 8/20')
    expect(tooltipFor(w, 1).lines).toContain('Carry: 8/25')
    expect(tooltipFor(w, 2).lines).toContain('Carry: 8/30')
  })

  it('mill tooltip states the bonus', () => {
    const t = tooltipFor(mkBuilding('mill'))
    expect(t.lines.some((l) => l.includes('Bonus') && l.includes('+5'))).toBe(true)
  })

  it('non-mill buildings do not state a bonus', () => {
    const t = tooltipFor(mkBuilding('barracks'))
    expect(t.lines.some((l) => l.includes('Bonus'))).toBe(false)
  })
})
