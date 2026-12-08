// #20: central label map — DE + EN for every building and unit type.
// No UI surface may render a raw type key anymore.
import { describe, it, expect } from 'vitest'
import {
  buildingLabel,
  unitLabel,
  BUILDING_LABELS,
  UNIT_LABELS,
  type UiLanguage,
} from '../src/systems/Labels'
import type { Building, Unit } from '../src/types'

const ALL_BUILDING_TYPES: Building['buildingType'][] = [
  'towncenter',
  'barracks',
  'bow_caserne',
  'mine_fortress',
  'watchtower',
  'fortress',
  'mill',
]

const ALL_UNIT_TYPES: Unit['unitType'][] = [
  'worker',
  'lumberjack',
  'warrior',
  'archer',
  'sapper',
]

describe('central label map (#20)', () => {
  it('provides DE + EN labels for every building type — never a raw key', () => {
    for (const t of ALL_BUILDING_TYPES) {
      for (const lang of ['de', 'en'] as UiLanguage[]) {
        const label = buildingLabel(t, lang)
        expect(label, `${t} (${lang})`).toBeTruthy()
        expect(label, `${t} (${lang}) must not be the raw key`).not.toBe(t)
        expect(label, `${t} (${lang}) must not contain underscores`).not.toMatch(/_/)
      }
    }
  })

  it('provides DE + EN labels for every unit type — never a raw key', () => {
    for (const t of ALL_UNIT_TYPES) {
      for (const lang of ['de', 'en'] as UiLanguage[]) {
        const label = unitLabel(t, lang)
        expect(label, `${t} (${lang})`).toBeTruthy()
        expect(label, `${t} (${lang}) must not be the raw key`).not.toBe(t)
        expect(label, `${t} (${lang}) must not contain underscores`).not.toMatch(/_/)
      }
    }
  })

  it('map keys cover the type unions exhaustively', () => {
    expect(Object.keys(BUILDING_LABELS).sort()).toEqual([...ALL_BUILDING_TYPES].sort())
    expect(Object.keys(UNIT_LABELS).sort()).toEqual([...ALL_UNIT_TYPES].sort())
  })

  it('defaults to English — the current UI language', () => {
    expect(buildingLabel('watchtower')).toBe('Watchtower')
    expect(unitLabel('lumberjack')).toBe('Lumberjack')
  })
})