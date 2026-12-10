// ============================================================
// Three.js RTS Game — Progress Logic (pure)
// Fraction helpers for inventory / production bars, plus the
// shared bar color thresholds used by HPBar.tsx.
// ============================================================

import type { ProductionItem, Unit } from '../types'
import { MILL_CAPACITY_BONUS } from './ProductionLogic'

/** Bar colors, identical to HPBar.tsx thresholds. */
export const BAR_COLOR_HIGH = '#4CAF50'
export const BAR_COLOR_MID = '#FFA500'
export const BAR_COLOR_LOW = '#E53935'

/**
 * Colorblind-safe status bar palette (Okabe-Ito): blue/orange/vermillion.
 * Distinguishable for all common CVD types (deuteranopia, protanopia, tritanopia).
 */
export const CB_BAR_COLOR_HIGH = '#0072B2'
export const CB_BAR_COLOR_MID = '#E69F00'
export const CB_BAR_COLOR_LOW = '#D55E00'

export type StatusPalette = 'default' | 'colorblind'

/** Translate the settings colorblind flag into a bar palette. */
export function statusPalette(colorblindEnabled: boolean): StatusPalette {
  return colorblindEnabled ? 'colorblind' : 'default'
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))

/**
 * Inventory fill fraction for a gathering unit:
 * (wood + gold) / effective capacity, clamped to [0, 1].
 * Returns 0 when capacity is not positive.
 * `millCount` (#61) raises the denominator by MILL_CAPACITY_BONUS per
 * owned mill so the bar reflects the mill-boosted capacity; 0 keeps the
 * old behaviour.
 */
export function gatherProgress(unit: Unit, millCount = 0): number {
  const cap = unit.maxInventoryCapacity + MILL_CAPACITY_BONUS * millCount
  if (cap <= 0) return 0
  const carried = unit.inventory.wood + unit.inventory.gold
  return clamp01(carried / cap)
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
export function barColor(fraction: number, palette: StatusPalette = 'default'): string {
  if (palette === 'colorblind') {
    if (fraction > 0.5) return CB_BAR_COLOR_HIGH
    if (fraction > 0.25) return CB_BAR_COLOR_MID
    return CB_BAR_COLOR_LOW
  }
  if (fraction > 0.5) return BAR_COLOR_HIGH
  if (fraction > 0.25) return BAR_COLOR_MID
  return BAR_COLOR_LOW
}
