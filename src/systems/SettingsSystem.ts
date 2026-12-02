// ============================================================
// Three.js RTS Game — SettingsSystem
// Pure-logic settings layer: graphics options + keybindings.
// Persistence goes through a StorageLike seam so tests can
// inject a mock storage without touching real localStorage.
// Rendering/wiring lives in components/SettingsPanel.tsx.
// ============================================================

export type QualityValue = 'low' | 'medium' | 'high'

export interface GraphicsSettings {
  quality: QualityValue
  antialias: boolean
  shadows: boolean
  showGrid: boolean
  showHPBars: boolean
}

/** Actions that can be bound to a key */
export type BindableAction = 'pause' | 'deselect' | 'settings' | 'save'

export type Keybindings = Record<BindableAction, string>

export interface Settings {
  graphics: GraphicsSettings
  keybindings: Keybindings
  sound: { muted: boolean; volume: number }
}

/** Minimal storage surface used by SettingsSystem (mockable in tests) */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const SETTINGS_STORAGE_KEY = 'rts-settings'

export const DEFAULT_SETTINGS: Settings = {
  graphics: {
    quality: 'medium',
    antialias: true,
    shadows: true,
    showGrid: true,
    showHPBars: true,
  },
  keybindings: {
    pause: 'p',
    deselect: 'escape',
    settings: ',',
    save: 's',
  },
  sound: { muted: false, volume: 0.2 },
}

/** Quality presets: base flags that explicit overrides can change */
export const QUALITY_PRESETS: Record<QualityValue, { antialias: boolean; shadows: boolean; dpr: number }> = {
  low:    { antialias: false, shadows: false, dpr: 1 },
  medium: { antialias: true,  shadows: true,  dpr: 1.5 },
  high:   { antialias: true,  shadows: true,  dpr: 2 },
}

/** Normalize a key string to canonical form: lowercase, '+' separators. */
export function normalizeKey(raw: string): string {
  // Map a literal space part to "space" BEFORE trimming, otherwise it disappears.
  const parts = raw.toLowerCase().split('+').map((p) => (p === ' ' ? 'space' : p.trim())).filter(Boolean)
  return parts.join('+')
}

/** Clamp volume into [0, 1]; non-finite values fall back to the default. */
export function clampVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SETTINGS.sound.volume
  return Math.min(1, Math.max(0, value))
}

/** Merge explicit graphics flags over the quality preset (effective flags). */
export function effectiveGraphics(g: GraphicsSettings): { antialias: boolean; shadows: boolean; dpr: number } {
  const preset = QUALITY_PRESETS[g.quality] ?? QUALITY_PRESETS.medium
  return { antialias: g.antialias, shadows: g.shadows, dpr: preset.dpr }
}

/**
 * Sanitize an unknown blob (e.g. parsed JSON from storage) into a valid
 * Settings object. Unknown/invalid values fall back to defaults.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = {
    graphics: { ...DEFAULT_SETTINGS.graphics },
    keybindings: { ...DEFAULT_SETTINGS.keybindings },
    sound: { ...DEFAULT_SETTINGS.sound },
  }
  if (!raw || typeof raw !== 'object') return out

  const r = raw as Record<string, unknown>

  if (r.graphics && typeof r.graphics === 'object') {
    const g = r.graphics as Record<string, unknown>
    if (g.quality === 'low' || g.quality === 'medium' || g.quality === 'high') {
      out.graphics.quality = g.quality
    }
    for (const flag of ['antialias', 'shadows', 'showGrid', 'showHPBars'] as const) {
      const value = g[flag]
      if (typeof value === 'boolean') out.graphics[flag] = value
    }
  }

  if (r.keybindings && typeof r.keybindings === 'object') {
    const kb = r.keybindings as Record<string, unknown>
    for (const action of Object.keys(DEFAULT_SETTINGS.keybindings) as BindableAction[]) {
      const key = kb[action]
      if (typeof key === 'string' && key.trim()) out.keybindings[action] = normalizeKey(key)
    }
  }

  if (r.sound && typeof r.sound === 'object') {
    const s = r.sound as Record<string, unknown>
    if (typeof s.muted === 'boolean') out.sound.muted = s.muted
    out.sound.volume = clampVolume(s.volume)
  }

  return out
}

/** Resolve which action a pressed key maps to (null when unbound). */
export function resolveBinding(keybindings: Keybindings, pressedKey: string): BindableAction | null {
  const key = normalizeKey(pressedKey)
  for (const [action, bound] of Object.entries(keybindings) as Array<[BindableAction, string]>) {
    if (normalizeKey(bound) === key) return action
  }
  return null
}

/** Duplicate-key conflicts: action names sharing the same normalized key. */
export function keybindingConflicts(keybindings: Keybindings): BindableAction[] {
  const seen = new Map<string, BindableAction>()
  const conflicts: BindableAction[] = []
  for (const [action, bound] of Object.entries(keybindings) as Array<[BindableAction, string]>) {
    const key = normalizeKey(bound)
    if (seen.has(key)) conflicts.push(action)
    else seen.set(key, action)
  }
  return conflicts
}

export class SettingsSystem {
  private storage: StorageLike | null
  settings: Settings

  constructor(storage?: StorageLike) {
    if (storage) {
      this.storage = storage
    } else {
      const g = globalThis as { localStorage?: StorageLike }
      this.storage = g.localStorage ?? null
    }
    this.settings = this.load()
  }

  /** Load settings from storage; defaults when absent, empty, or corrupt. */
  load(): Settings {
    if (!this.storage) return { ...DEFAULT_SETTINGS }
    let parsed: unknown = null
    try {
      const raw = this.storage.getItem(SETTINGS_STORAGE_KEY)
      parsed = raw === null ? null : JSON.parse(raw)
    } catch {
      parsed = null
    }
    return sanitizeSettings(parsed)
  }

  /** Persist current settings through the storage seam. */
  save(): void {
    if (!this.storage) return
    this.storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings))
  }

  setGraphics(patch: Partial<GraphicsSettings>): void {
    this.settings = { ...this.settings, graphics: { ...this.settings.graphics, ...patch } }
  }

  setKeybinding(action: BindableAction, key: string): void {
    this.settings = {
      ...this.settings,
      keybindings: { ...this.settings.keybindings, [action]: normalizeKey(key) },
    }
  }

  setSound(patch: Partial<Settings['sound']>): void {
    const next = { ...this.settings.sound, ...patch }
    this.settings = { ...this.settings, sound: { muted: next.muted, volume: clampVolume(next.volume) } }
  }

  resetDefaults(): void {
    this.settings = {
      graphics: { ...DEFAULT_SETTINGS.graphics },
      keybindings: { ...DEFAULT_SETTINGS.keybindings },
      sound: { ...DEFAULT_SETTINGS.sound },
    }
  }
}
