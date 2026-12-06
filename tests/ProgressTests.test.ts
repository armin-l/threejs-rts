import { describe, it, expect } from 'vitest'
import { barColor, gatherProgress, productionProgress, statusPalette, CB_BAR_COLOR_HIGH, CB_BAR_COLOR_MID, CB_BAR_COLOR_LOW } from '../src/systems/ProgressLogic'
import type { ProductionItem, Unit } from '../src/types'

const unit = (wood: number, gold: number, capacity: number): Unit => ({
  id: 'u1', type: 'unit', unitType: 'worker', faction: 'player_1',
  position: { x: 0, y: 0, z: 0 }, hp: 100, maxHp: 100,
  inventory: { wood, gold }, maxInventoryCapacity: capacity,
  target: null, path: [], action: 'gathering', moveSpeed: 10,
})

const item = (elapsed: number, buildTime: number): ProductionItem => ({
  buildTimeSeconds: buildTime, elapsedSeconds: elapsed,
})

describe('gatherProgress', () => {
  it('returns the inventory fill fraction', () => {
    expect(gatherProgress(unit(6, 4, 20))).toBeCloseTo(0.5)
    expect(gatherProgress(unit(0, 0, 20))).toBe(0)
  })

  it('clamps an over-capacity inventory to 1', () => {
    expect(gatherProgress(unit(15, 15, 20))).toBe(1)
  })

  it('returns 0 for a non-positive capacity', () => {
    expect(gatherProgress(unit(5, 5, 0))).toBe(0)
    expect(gatherProgress(unit(5, 5, -10))).toBe(0)
  })

  it('clamps negative inventory to 0', () => {
    expect(gatherProgress(unit(-5, -3, 20))).toBe(0)
  })
})

describe('productionProgress', () => {
  it('returns the build fraction', () => {
    expect(productionProgress(item(3, 10))).toBeCloseTo(0.3)
    expect(productionProgress(item(0, 10))).toBe(0)
  })

  it('clamps elapsed beyond build time to 1', () => {
    expect(productionProgress(item(25, 10))).toBe(1)
  })

  it('returns 0 for a non-positive build time', () => {
    expect(productionProgress(item(5, 0))).toBe(0)
    expect(productionProgress(item(5, -8))).toBe(0)
  })

  it('clamps negative elapsed time to 0', () => {
    expect(productionProgress(item(-4, 10))).toBe(0)
  })
})

describe('barColor', () => {
  it('uses the HPBar thresholds', () => {
    expect(barColor(0.75)).toBe('#4CAF50')
    expect(barColor(0.4)).toBe('#FFA500')
    expect(barColor(0.1)).toBe('#E53935')
  })

  it('respects strict boundaries at 0.5 and 0.25', () => {
    expect(barColor(0.5)).toBe('#FFA500')
    expect(barColor(0.25)).toBe('#E53935')
    expect(barColor(0.51)).toBe('#4CAF50')
    expect(barColor(0.26)).toBe('#FFA500')
  })

  it('handles clamped extremes', () => {
    expect(barColor(1)).toBe('#4CAF50')
    expect(barColor(0)).toBe('#E53935')
  })
})

describe('colorblind palette (Okabe-Ito)', () => {
  it('statusPalette maps the settings flag to a palette', () => {
    expect(statusPalette(true)).toBe('colorblind')
    expect(statusPalette(false)).toBe('default')
  })

  it('colorblind palette keeps the same thresholds with CVD-safe colors', () => {
    expect(barColor(0.75, 'colorblind')).toBe(CB_BAR_COLOR_HIGH)
    expect(barColor(0.4, 'colorblind')).toBe(CB_BAR_COLOR_MID)
    expect(barColor(0.1, 'colorblind')).toBe(CB_BAR_COLOR_LOW)
  })

  it('colorblind palette respects strict boundaries at 0.5 and 0.25', () => {
    expect(barColor(0.5, 'colorblind')).toBe(CB_BAR_COLOR_MID)
    expect(barColor(0.25, 'colorblind')).toBe(CB_BAR_COLOR_LOW)
    expect(barColor(0.51, 'colorblind')).toBe(CB_BAR_COLOR_HIGH)
    expect(barColor(0.26, 'colorblind')).toBe(CB_BAR_COLOR_MID)
  })

  it('default palette is unchanged when colorblind is off', () => {
    expect(barColor(0.75, 'default')).toBe('#4CAF50')
    expect(barColor(0.4)).toBe('#FFA500')
  })

  it('Okabe-Ito colors differ from the default palette', () => {
    expect(CB_BAR_COLOR_HIGH).not.toBe('#4CAF50')
    expect(CB_BAR_COLOR_MID).not.toBe('#FFA500')
    expect(CB_BAR_COLOR_LOW).not.toBe('#E53935')
  })
})
