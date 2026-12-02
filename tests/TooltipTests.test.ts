import { describe, it, expect } from 'vitest'
import { tooltipFor } from '../src/systems/TooltipSystem'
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

  it('shows carried resources for gathering units', () => {
    const u: Unit = {
      id: 'u2', type: 'unit', unitType: 'worker', faction: 'player_1',
      position: { x: 1, y: 0, z: 1 }, hp: 100, maxHp: 100, action: 'returning',
      inventory: { wood: 3, gold: 5 }, maxInventoryCapacity: 20,
      target: null, path: [], moveSpeed: 10,
    }
    const t = tooltipFor(u)
    expect(t.lines.some((l) => l.includes('Carrying'))).toBe(true)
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
