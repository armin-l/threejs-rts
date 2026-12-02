// ============================================================
// Three.js RTS Game — SoundSystem
// WebAudio-synthesized SFX (no asset files). Short tones per
// game event: select, move, hit, kill, deposit, production.
// Falls back to no-op when no AudioContext is available
// (e.g. Node test environment).
// ============================================================

export type SoundEvent = 'select' | 'move' | 'hit' | 'kill' | 'deposit' | 'production'

/** Minimal AudioContext surface used by SoundSystem (mockable in tests) */
export interface AudioContextLike {
  createOscillator(): {
    type: string
    frequency: { value: number }
    connect(dest: unknown): void
    start(t: number): void
    stop(t: number): void
  }
  createGain(): {
    gain: { value: number }
    connect(dest: unknown): void
  }
  destination: unknown
  currentTime: number
}

/** Frequency/duration/shape per event */
const SOUND_PROFILES: Record<SoundEvent, { freq: number; duration: number; type: string }> = {
  select:     { freq: 880,  duration: 0.06, type: 'square' },
  move:       { freq: 440,  duration: 0.08, type: 'sine' },
  hit:        { freq: 220,  duration: 0.05, type: 'sawtooth' },
  kill:       { freq: 110,  duration: 0.15, type: 'sawtooth' },
  deposit:    { freq: 660,  duration: 0.07, type: 'triangle' },
  production: { freq: 520,  duration: 0.10, type: 'triangle' },
}

export class SoundSystem {
  private ctx: AudioContextLike | null
  muted = false
  volume = 0.2

  constructor(ctx?: AudioContextLike) {
    if (ctx) {
      this.ctx = ctx
    } else {
      const g = globalThis as { AudioContext?: new () => AudioContextLike }
      this.ctx = typeof g.AudioContext === 'function' ? new g.AudioContext() : null
    }
  }

  /** Play one synthesized tone for a game event. No-op when muted or no context. */
  play(event: SoundEvent): void {
    if (!this.ctx || this.muted) return
    const profile = SOUND_PROFILES[event]
    const t0 = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = profile.type
    osc.frequency.value = profile.freq
    gain.gain.value = this.volume
    osc.connect(gain)
    gain.connect(this.ctx.destination)
    osc.start(t0)
    osc.stop(t0 + profile.duration)
  }
}
