// ============================================================
// Three.js RTS Game — Faction Colours (#24, Epic 5)
//
// Single source of truth for the player-vs-AI colour coding in the
// 3D world: building base plate (faction rim under the #23
// silhouettes), unit body and selection ring. The 'okabe-ito'
// palette mirrors the existing colourblind option (SettingsPanel →
// Accessibility → Colorblind palette, same hues as the HPBar/
// ProgressBar status palette) so one toggle recolours everything.
// ============================================================

import type { FactionValue } from '../types'
import type { ColorblindPalette } from './SettingsSystem'

/** Palette variant — mirrors SettingsSystem's ColorblindPalette. */
export type FactionPalette = ColorblindPalette

export interface FactionColorSet {
  /** Building base plate — the coloured rim under the silhouette. */
  building: string
  /** Unit body colour. */
  unit: string
  /** Selection ring accent (lighter tint of the faction hue). */
  ring: string
}

/** Default palette — player blue, player_2 green, AI red. Same hues
 *  the minimap has used since #22, lifted from the old hardcoded
 *  UNIT_COLOR (#4A90D9) for the player so units keep their look. */
const DEFAULT: Record<FactionValue, FactionColorSet> = {
  player_1: { building: '#4A90D9', unit: '#4A90D9', ring: '#7EC8FF' },
  player_2: { building: '#22C55E', unit: '#22C55E', ring: '#86EFAC' },
  neutral_ai: { building: '#EF4444', unit: '#EF4444', ring: '#FCA5A5' },
}

/** Okabe-Ito CVD-safe palette: blue / bluish green / vermillion —
 *  distinguishable across all colour-vision-deficiency types. */
const OKABE_ITO: Record<FactionValue, FactionColorSet> = {
  player_1: { building: '#0072B2', unit: '#0072B2', ring: '#56B4E9' },
  player_2: { building: '#009E73', unit: '#009E73', ring: '#66CDAA' },
  neutral_ai: { building: '#D55E00', unit: '#D55E00', ring: '#E69F00' },
}

export const FACTION_COLORS: Record<FactionPalette, Record<FactionValue, FactionColorSet>> = {
  default: DEFAULT,
  'okabe-ito': OKABE_ITO,
}

/** Resolve one faction's colour set for a palette. */
export function factionColorSet(faction: FactionValue, palette: FactionPalette): FactionColorSet {
  return FACTION_COLORS[palette][faction]
}

/** Map the accessibility setting onto a palette (garbage → default). */
export function paletteFromColorblind(colorblindPalette: string): FactionPalette {
  return colorblindPalette === 'okabe-ito' ? 'okabe-ito' : 'default'
}

/** Faction base plate under every building (#24): wide and flat so the
 *  coloured rim stays visible from the RTS camera. Visual only — the
 *  gameplay footprint stays 1.5×1.5 and the #23 silhouette recipes are
 *  untouched (the plate is a separate mesh rendered by BuildingEntity). */
export const PLINTH = {
  /** boxGeometry args [width, height, depth]. */
  args: [2.4, 0.12, 2.4] as const,
  /** Slab centre height — top at 0.11, just above the terrain. */
  y: 0.05,
}