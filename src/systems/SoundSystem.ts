// ============================================================
// Three.js RTS Game — SoundSystem
// WebAudio-synthesized SFX (no asset files). Short tones per
// game event: select, move, hit, kill, deposit, production.
// Falls back to no-op when no AudioContext is available
// (e.g. Node test environment).
// ============================================================

export type SoundEvent = 'select' | 'move' | 'hit' | 'kill' | 'deposit' | 'production' | 'error'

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
  /** Optional: real AudioContexts start suspended until a user gesture. */
  state?: string
  resume?(): void
}

/** Frequency/duration/shape per event */
const SOUND_PROFILES: Record<SoundEvent, { freq: number; duration: number; type: string }> = {
  select:     { freq: 880,  duration: 0.06, type: 'square' },
  move:       { freq: 440,  duration: 0.08, type: 'sine' },
  hit:        { freq: 220,  duration: 0.05, type: 'sawtooth' },
  kill:       { freq: 110,  duration: 0.15, type: 'sawtooth' },
  deposit:    { freq: 660,  duration: 0.07, type: 'triangle' },
  production: { freq: 520,  duration: 0.10, type: 'triangle' },
  error:      { freq: 160,  duration: 0.12, type: 'square' },
}

export class SoundSystem {
  private ctx: AudioContextLike | null
  private injected: AudioContextLike | null
  /** True once a real user gesture has occurred (or a context was injected). */
  private unlocked = false
  muted = false
  volume = 0.2

  constructor(ctx?: AudioContextLike) {
    // Injected contexts (tests) are trusted immediately; real contexts must
    // be created only after a user gesture, otherwise Chrome logs the
    // autoplay warning and the context stays suspended.
    this.injected = ctx ?? null
    this.ctx = ctx ?? null
    if (ctx) this.unlocked = true
  }

  /**
   * Unlock audio from a genuine user gesture (first click/keydown). This is
   * the ONLY place a real AudioContext is created, so it is born after the
   * gesture and Chrome does not block it.
   */
  unlock(): void {
    this.unlocked = true
    if (!this.ctx) {
      const g = globalThis as { AudioContext?: new () => AudioContextLike }
      if (typeof g.AudioContext !== 'function') return
      this.ctx = new g.AudioContext()
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.ctx.resume()
    }
  }

  /** Play one synthesized tone for a game event. No-op when muted or not unlocked. */
  play(event: SoundEvent): void {
    if (this.muted) return
    // Game logic (turn ticks, production, deposit) can call play() before any
    // user gesture; without an unlock we must not create the context here.
    if (!this.unlocked) return
    const ctx = this.ctx
    if (!ctx) return
    const profile = SOUND_PROFILES[event]
    const t0 = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = profile.type
    osc.frequency.value = profile.freq
    gain.gain.value = this.volume
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + profile.duration)
  }
}
