// ============================================================
// Three.js RTS — central label map (#20)
// Human-readable names for every building and unit type in
// German and English. The UI renders English today; the German
// entries are ready for a later language switch (DEC-007 scopes
// out a full i18n system).
//
// The maps are exhaustive Records over the type unions: adding a
// new building/unit type without a label here is a compile error,
// so raw type keys can never leak into the UI again.
// ============================================================

import type { Building, Unit } from '../types'

export type UiLanguage = 'de' | 'en'

export interface LabelEntry {
  de: string
  en: string
}

export const BUILDING_LABELS: Record<Building['buildingType'], LabelEntry> = {
  towncenter: { de: 'Zentrum', en: 'Town Center' },
  barracks: { de: 'Kaserne', en: 'Barracks' },
  bow_caserne: { de: 'Bogenkaserne', en: 'Bow Caserne' },
  mine_fortress: { de: 'Mine-Festung', en: 'Mine Fortress' },
  watchtower: { de: 'Wachturm', en: 'Watchtower' },
  fortress: { de: 'Festung', en: 'Fortress' },
  mill: { de: 'Mühle', en: 'Mill' },
}

export const UNIT_LABELS: Record<Unit['unitType'], LabelEntry> = {
  worker: { de: 'Arbeiter', en: 'Worker' },
  lumberjack: { de: 'Holzfäller', en: 'Lumberjack' },
  warrior: { de: 'Krieger', en: 'Warrior' },
  archer: { de: 'Bogenschütze', en: 'Archer' },
  sapper: { de: 'Pionier', en: 'Sapper' },
}

/** Human label for a building type (default: English, the current UI language). */
export function buildingLabel(type: Building['buildingType'], lang: UiLanguage = 'en'): string {
  return BUILDING_LABELS[type][lang]
}

/** Human label for a unit type (default: English, the current UI language). */
export function unitLabel(type: Unit['unitType'], lang: UiLanguage = 'en'): string {
  return UNIT_LABELS[type][lang]
}