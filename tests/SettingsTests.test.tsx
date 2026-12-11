import { describe, it, expect } from 'vitest'
import * as React from 'react'
import { render, cleanup } from '@testing-library/react'
import {
  SettingsSystem,
  DEFAULT_SETTINGS,
  QUALITY_PRESETS,
  SETTINGS_STORAGE_KEY,
  UI_SCALE_MIN,
  UI_SCALE_MAX,
  normalizeKey,
  clampVolume,
  clampUiScale,
  normalizePalette,
  effectiveGraphics,
  sanitizeSettings,
  resolveBinding,
  keybindingConflicts,
  type StorageLike,
} from '../src/systems/SettingsSystem'
import { createGameStore, gameStore } from '../src/store/gameStore'
import { SettingsPanel } from '../src/components/SettingsPanel'

/** In-memory mock storage (no real localStorage needed) */
function makeMockStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
}

describe('SettingsSystem pure logic', () => {
  it('normalizeKey lowercases, trims, and maps space to "space"', () => {
    expect(normalizeKey('Ctrl+Shift+P')).toBe('ctrl+shift+p')
    expect(normalizeKey(' ESCAPE ')).toBe('escape')
    expect(normalizeKey(' ')).toBe('space')
  })

  it('clampVolume clamps to [0,1] and falls back on non-finite input', () => {
    expect(clampVolume(0.5)).toBe(0.5)
    expect(clampVolume(-1)).toBe(0)
    expect(clampVolume(2)).toBe(1)
    expect(clampVolume('loud')).toBe(DEFAULT_SETTINGS.sound.volume)
    expect(clampVolume(NaN)).toBe(DEFAULT_SETTINGS.sound.volume)
  })

  it('effectiveGraphics: explicit flags override preset, dpr comes from preset', () => {
    const g = { quality: 'low' as const, antialias: true, shadows: false, showGrid: true, showHPBars: true }
    expect(effectiveGraphics(g)).toEqual({ antialias: true, shadows: false, dpr: QUALITY_PRESETS.low.dpr })
    expect(effectiveGraphics(DEFAULT_SETTINGS.graphics)).toEqual({ antialias: true, shadows: true, dpr: 1.5 })
  })

  it('quality preset drives dpr across tiers — the dropdown is not dead UI (#37)', () => {
    const base = { ...DEFAULT_SETTINGS.graphics }
    expect(effectiveGraphics({ ...base, quality: 'low' }).dpr).toBe(QUALITY_PRESETS.low.dpr)
    expect(effectiveGraphics({ ...base, quality: 'medium' }).dpr).toBe(QUALITY_PRESETS.medium.dpr)
    expect(effectiveGraphics({ ...base, quality: 'high' }).dpr).toBe(QUALITY_PRESETS.high.dpr)
    // dpr must actually differ per tier, otherwise changing Quality has no
    // visible effect on the Canvas (the #37 dead-UI bug).
    expect(QUALITY_PRESETS.low.dpr).toBeLessThan(QUALITY_PRESETS.medium.dpr)
    expect(QUALITY_PRESETS.medium.dpr).toBeLessThan(QUALITY_PRESETS.high.dpr)
  })

  it('sanitizeSettings falls back to defaults for non-object input', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(sanitizeSettings('garbage')).toEqual(DEFAULT_SETTINGS)
  })

  it('sanitizeSettings keeps valid fields, drops invalid ones', () => {
    const raw = {
      graphics: { quality: 'high', antialias: false, showGrid: 'yes' },
      keybindings: { pause: 'Ctrl+K', settings: '', deselect: 42 },
      sound: { muted: true, volume: 1.5 },
    }
    const s = sanitizeSettings(raw)
    expect(s.graphics.quality).toBe('high')
    expect(s.graphics.antialias).toBe(false)
    expect(s.graphics.showGrid).toBe(true) // invalid value → default
    expect(s.keybindings.pause).toBe('ctrl+k')
    expect(s.keybindings.settings).toBe(DEFAULT_SETTINGS.keybindings.settings) // empty → default
    expect(s.keybindings.deselect).toBe(DEFAULT_SETTINGS.keybindings.deselect) // non-string → default
    expect(s.sound.muted).toBe(true)
    expect(s.sound.volume).toBe(1) // clamped
  })

  it('resolveBinding maps pressed keys to actions, case-insensitive', () => {
    expect(resolveBinding(DEFAULT_SETTINGS.keybindings, 'P')).toBe('pause')
    expect(resolveBinding(DEFAULT_SETTINGS.keybindings, 'Escape')).toBe('deselect')
    expect(resolveBinding(DEFAULT_SETTINGS.keybindings, 'k')).toBeNull()
  })

  it('keybindingConflicts reports actions sharing a key', () => {
    expect(keybindingConflicts(DEFAULT_SETTINGS.keybindings)).toEqual([])
    const dup = { ...DEFAULT_SETTINGS.keybindings, save: 'p' }
    expect(keybindingConflicts(dup)).toEqual(['save'])
  })

  it('clampUiScale clamps to [1, 2] and falls back on non-finite input', () => {
    expect(clampUiScale(1.5)).toBe(1.5)
    expect(clampUiScale(0.5)).toBe(UI_SCALE_MIN)
    expect(clampUiScale(3)).toBe(UI_SCALE_MAX)
    expect(clampUiScale(NaN)).toBe(DEFAULT_SETTINGS.accessibility.uiScale)
  })

  it('normalizePalette accepts only "okabe-ito"', () => {
    expect(normalizePalette('okabe-ito')).toBe('okabe-ito')
    expect(normalizePalette('deuteranope')).toBe('default')
    expect(normalizePalette(undefined)).toBe('default')
  })

  it('sanitizeSettings keeps valid accessibility fields, drops invalid ones', () => {
    const s = sanitizeSettings({
      accessibility: { uiScale: 2.5, colorblindPalette: 'okabe-ito', bogus: true },
    })
    expect(s.accessibility.uiScale).toBe(UI_SCALE_MAX) // clamped
    expect(s.accessibility.colorblindPalette).toBe('okabe-ito')
  })

  it('defaults expose accessibility defaults', () => {
    expect(DEFAULT_SETTINGS.accessibility).toEqual({ uiScale: 1, colorblindPalette: 'default' })
  })
})

describe('SettingsSystem persistence via storage seam', () => {
  it('defaults when storage is empty', () => {
    const s = new SettingsSystem(makeMockStorage())
    expect(s.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('defaults when stored JSON is corrupt', () => {
    const s = new SettingsSystem(makeMockStorage({ [SETTINGS_STORAGE_KEY]: '{not json' }))
    expect(s.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('loads settings previously saved through the same seam', () => {
    const storage = makeMockStorage()
    const s = new SettingsSystem(storage)
    s.setGraphics({ quality: 'low', shadows: false })
    s.setKeybinding('pause', 'Ctrl+P')
    s.setSound({ muted: true, volume: 0.8 })
    s.save()

    const reloaded = new SettingsSystem(storage)
    expect(reloaded.settings.graphics.quality).toBe('low')
    expect(reloaded.settings.keybindings.pause).toBe('ctrl+p')
    expect(reloaded.settings.sound).toEqual({ muted: true, volume: 0.8 })
  })

  it('setAccessibility persists uiScale and colorblindPalette through save/reload', () => {
    const storage = makeMockStorage()
    const s = new SettingsSystem(storage)
    s.setAccessibility({ uiScale: 1.5, colorblindPalette: 'okabe-ito' })
    s.save()

    const reloaded = new SettingsSystem(storage)
    expect(reloaded.settings.accessibility.uiScale).toBe(1.5)
    expect(reloaded.settings.accessibility.colorblindPalette).toBe('okabe-ito')
  })

  // #80: the Fog of War toggle is an accessibility option — default on,
  // persisted through the storage seam (issue acceptance criterion).
  it('fogOfWar defaults to on and persists through save/reload (#80)', () => {
    expect(DEFAULT_SETTINGS.graphics.fogOfWar).toBe(true)
    const storage = makeMockStorage()
    const s = new SettingsSystem(storage)
    expect(s.settings.graphics.fogOfWar).toBe(true)
    s.setGraphics({ fogOfWar: false })
    s.save()

    const reloaded = new SettingsSystem(storage)
    expect(reloaded.settings.graphics.fogOfWar).toBe(false)
    // …and a corrupt/missing entry falls back to the default (on).
    const fresh = new SettingsSystem(makeMockStorage({ [SETTINGS_STORAGE_KEY]: '{bad' }))
    expect(fresh.settings.graphics.fogOfWar).toBe(true)
  })

  it('save is a no-op without storage; mutations still work in memory', () => {
    const s = new SettingsSystem(undefined)
    s.setSound({ volume: 2 })
    expect(s.settings.sound.volume).toBe(1)
    expect(() => s.save()).not.toThrow()
  })

  it('resetDefaults restores the default settings', () => {
    const storage = makeMockStorage()
    const s = new SettingsSystem(storage)
    s.setGraphics({ quality: 'high' })
    s.resetDefaults()
    expect(s.settings).toEqual(DEFAULT_SETTINGS)
  })
})

describe('Settings wiring in gameStore', () => {
  it('store loads settings from injected storage seam', () => {
    const storage = makeMockStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({ graphics: { quality: 'low' }, sound: { muted: true } }),
    })
    const store = createGameStore(storage)
    expect(store.getState().settings.settings.graphics.quality).toBe('low')
    expect(store.getState().settings.settings.sound.muted).toBe(true)
  })

  it('setSound syncs the SoundSystem instance', () => {
    const store = createGameStore(makeMockStorage())
    store.getState().setSound({ muted: true, volume: 0.5 })
    expect(store.getState().sound.muted).toBe(true)
    expect(store.getState().sound.volume).toBe(0.5)
  })

  it('handleKey toggles pause and blocks tickTurn while paused', () => {
    const store = createGameStore(makeMockStorage())
    store.setState({ phaseConfig: { phase: 'playing' } })
    const before = store.getState().turnState.turnCount
    expect(store.getState().handleKey('p')).toBe('pause')
    expect(store.getState().phaseConfig.phase).toBe('paused')
    store.getState().tickTurn()
    expect(store.getState().turnState.turnCount).toBe(before) // paused → no tick
    store.getState().handleKey('P') // case-insensitive
    expect(store.getState().phaseConfig.phase).toBe('playing')
    store.getState().tickTurn()
    expect(store.getState().turnState.turnCount).toBe(before + 1)
  })

  it('handleKey deselects on Escape and toggles settings panel', () => {
    const store = createGameStore(makeMockStorage())
    store.getState().selectUnits(['fake-id'])
    store.getState().handleKey('escape')
    expect(store.getState().selection.selectedUnitIds).toEqual([])
    store.getState().handleKey(',')
    expect(store.getState().settingsOpen).toBe(true)
    store.getState().handleKey(',')
    expect(store.getState().settingsOpen).toBe(false)
  })

  it('handleKey save persists through the storage seam', () => {
    const storage = makeMockStorage()
    const store = createGameStore(storage)
    store.getState().setGraphics({ quality: 'high' })
    store.getState().handleKey('s')
    const saved = JSON.parse(storage.getItem(SETTINGS_STORAGE_KEY) ?? 'null')
    expect(saved.graphics.quality).toBe('high')
  })

  it('unbound key returns null and changes nothing', () => {
    const store = createGameStore(makeMockStorage())
    expect(store.getState().handleKey('k')).toBeNull()
    expect(store.getState().settingsOpen).toBe(false)
  })

  it('settings actions notify subscribers so subscribed components re-render (#24)', () => {
    // SettingsSystem mutates its own state internally — without an
    // explicit zustand notification, whole-store subscribers (the 3D
    // world's faction colours, panels) would never re-render while the
    // sim is paused.
    const store = createGameStore(makeMockStorage())
    let notifications = 0
    const unsub = store.subscribe(() => notifications++)
    store.getState().setAccessibility({ colorblindPalette: 'okabe-ito' })
    expect(notifications, 'setAccessibility must notify subscribers').toBeGreaterThan(0)
    expect(store.getState().settings.settings.accessibility.colorblindPalette).toBe('okabe-ito')
    store.getState().setGraphics({ quality: 'high' })
    expect(notifications, 'setGraphics must notify subscribers').toBeGreaterThan(1)
    store.getState().setSound({ muted: true })
    expect(notifications, 'setSound must notify subscribers').toBeGreaterThan(2)
    store.getState().setKeybinding('save', 's')
    expect(notifications, 'setKeybinding must notify subscribers').toBeGreaterThan(3)
    store.getState().resetSettings()
    expect(notifications, 'resetSettings must notify subscribers').toBeGreaterThan(4)
    unsub()
  })
})

describe('SettingsPanel rendering', () => {
  // #59: client-side render instead of renderToString — the panel is now
  // reactive (subscribes to settingsOpen/settings), and zustand's useStore
  // serves the store-creation state under SSR, so a setState before
  // renderToString would be invisible. happy-dom provides the DOM; the
  // queries stay container-scoped to avoid cross-test leakage.
  it('renders nothing when the panel is closed', () => {
    gameStore.setState({ settingsOpen: false })
    const { container } = render(<SettingsPanel />)
    expect(container.innerHTML).toBe('')
    cleanup()
  })

  it('renders graphics, keybinding, and sound sections when open', () => {
    gameStore.setState({ settingsOpen: true })
    const { container } = render(<SettingsPanel />)
    expect(container.querySelector('#rts-settings-panel')).not.toBeNull()
    const text = container.textContent ?? ''
    expect(text).toContain('Graphics')
    expect(text).toContain('Keybindings')
    expect(text).toContain('Sound')
    expect(text).toContain('pause')
    gameStore.setState({ settingsOpen: false })
    cleanup()
  })

  it('renders the Accessibility section with UI scale and colorblind options', () => {
    gameStore.setState({ settingsOpen: true })
    const { container } = render(<SettingsPanel />)
    const text = container.textContent ?? ''
    expect(text).toContain('Accessibility')
    expect(text).toContain('UI Scale')
    expect(text).toContain('Colorblind palette')
    gameStore.setState({ settingsOpen: false })
    cleanup()
  })

  it('setAccessibility in the store updates settings and clamps scale', () => {
    const store = createGameStore(makeMockStorage())
    store.getState().setAccessibility({ uiScale: 99 })
    expect(store.getState().settings.settings.accessibility.uiScale).toBe(2)
    store.getState().setAccessibility({ colorblindPalette: 'okabe-ito' })
    expect(store.getState().settings.settings.accessibility.colorblindPalette).toBe('okabe-ito')
  })

  it('flags duplicate keybindings with the conflict style', () => {
    gameStore.setState({ settingsOpen: true })
    gameStore.getState().setKeybinding('save', 'p') // conflicts with pause
    const { container } = render(<SettingsPanel />)
    const saveInput = container.querySelector('input[aria-label="save keybinding"]')
    // happy-dom serialises the hex colour verbatim (no rgb() rewrite).
    expect(saveInput?.getAttribute('style')).toContain('#b22222')
    gameStore.getState().resetSettings()
    gameStore.setState({ settingsOpen: false })
    cleanup()
  })
})
