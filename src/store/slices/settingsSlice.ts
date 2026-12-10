/**
 * #35: settingsSlice slice — settings / match-log / sound systems + UI toggles.
 * Extracted verbatim from the former gameStore god object; behaviour unchanged.
 */
import type { GameState, SliceCreator, SliceDeps } from '../state'

export type SettingsSlice = Pick<GameState, 'settings' | 'matchLog' | 'sound' | 'settingsOpen' | 'matchLogOpen' | 'setGraphics' | 'setAccessibility' | 'setKeybinding' | 'setSound' | 'resetSettings' | 'saveSettings' | 'toggleSettings' | 'toggleMatchLog'>

export const createSettingsSlice = (deps: SliceDeps): SliceCreator<SettingsSlice> =>
  (set, get) => ({
    // ---- State ----
    settings: deps.settingsSystem,
    matchLog: deps.matchLogSystem,
    sound: deps.soundSystem,
    settingsOpen: false,
    matchLogOpen: true,

    // ---- Actions ----
    // #24: SettingsSystem mutates its own state internally without
    // touching zustand — shallow-copy the store state so subscribers
    // (the 3D world's faction colours, panels) re-render, even while
    // the sim is paused and no tick would otherwise force one.
    setGraphics(patch) {
      get().settings.setGraphics(patch)
      set((state) => ({ ...state }))
    },

    setAccessibility(patch) {
      get().settings.setAccessibility(patch)
      set((state) => ({ ...state }))
    },

    setKeybinding(action, key) {
      get().settings.setKeybinding(action, key)
      set((state) => ({ ...state }))
    },

    setSound(patch) {
      get().settings.setSound(patch)
      deps.soundSystem.muted = get().settings.settings.sound.muted
      deps.soundSystem.volume = get().settings.settings.sound.volume
      set((state) => ({ ...state }))
    },

    resetSettings() {
      get().settings.resetDefaults()
      deps.soundSystem.muted = get().settings.settings.sound.muted
      deps.soundSystem.volume = get().settings.settings.sound.volume
      set((state) => ({ ...state }))
    },

    saveSettings() {
      get().settings.save()
    },

    toggleSettings() {
      set((state) => ({ settingsOpen: !state.settingsOpen }))
    },

    toggleMatchLog() {
      set((s) => ({ matchLogOpen: !s.matchLogOpen }))
    },
  })
