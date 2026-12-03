// ============================================================
// Three.js RTS Game — Progress Logic (pure)
// Fraction helpers for inventory / production bars, plus the
// shared bar color thresholds used by HPBar.tsx.
// ============================================================

import type { ProductionItem, Unit } from '../types'

/** Bar colors, identical to HPBar.tsx thresholds. */
export const BAR_COLOR_HIGH = '#4CAF50'
export const BAR_COLOR_MID = '#FFA500'
export const BAR_COLOR_LOW = '#E53935'

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))

/**
 * Inventory fill fraction for a gathering unit:
 * (wood + gold) / maxInventoryCapacity, clamped to [0, 1].
 * Returns 0 when capacity is not positive.
 */
export function gatherProgress(unit: Unit): number {
  if (unit.maxInventoryCapacity <= 0) return 0
  const carried = unit.inventory.wood + unit.inventory.gold
  return clamp01(carried / unit.maxInventoryCapacity)
}

/**
 * Production fraction for a queued item:
 * elapsedSeconds / buildTimeSeconds, clamped to [0, 1].
 * Returns 0 when buildTimeSeconds is not positive.
 */
export function productionProgress(item: ProductionItem): number {
  if (item.buildTimeSeconds <= 0) return 0
  return clamp01(item.elapsedSeconds / item.buildTimeSeconds)
}

/** Color for a progress bar given a 0..1 fraction. */
export function barColor(fraction: number): string {
  if (fraction > 0.5) return BAR_COLOR_HIGH
  if (fraction > 0.25) return BAR_COLOR_MID
  return BAR_COLOR_LOW
}
