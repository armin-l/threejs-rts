// ============================================================
// Three.js RTS Game — SoundSystem
// WebAudio-synthesized SFX (no asset files). Short tones per
// game event: select, move, hit, kill, deposit, production.
// #29: every note is played through an envelope (attack/release
//   ramps, no hard gain jump -> no clicks/pops); a master gain
//   node fades on mute/volume changes.
// Falls back to no-op when no AudioContext is available
// (e.g. Node test environment).
// ============================================================

export type SoundEvent =
  | 'select' | 'move' | 'hit' | 'kill' | 'deposit' | 'production' | 'error'
  // #29: added events
  | 'tech_researched' | 'gameover' | 'place_invalid' | 'rally'

/** AudioParam surface (mockable in tests) — value + automation methods */
export interface AudioParamLike {
  value: number
  setValueAtTime(v: number, t: number): void
  exponentialRampToValueAtTime(v: number, t: number): void
  linearRampToValueAtTime(v: number, t: number): void
  cancelScheduledValues(t: number): void
}

/** Minimal AudioContext surface used by SoundSystem (mockable in tests) */
export interface AudioContextLike {
  createOscillator(): {
    type: string
    frequency: AudioParamLike
    connect(dest: unknown): void
    start(t: number): void
    stop(t: number): void
  }
  createGain(): {
    gain: AudioParamLike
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
  select:          { freq: 880,  duration: 0.06, type: 'square' },
  move:            { freq: 440,  duration: 0.08, type: 'sine' },
  hit:             { freq: 220,  duration: 0.05, type: 'sawtooth' },
  kill:            { freq: 110,  duration: 0.15, type: 'sawtooth' },
  deposit:         { freq: 660,  duration: 0.07, type: 'triangle' },
  production:      { freq: 520,  duration: 0.10, type: 'triangle' },
  error:           { freq: 160,  duration: 0.12, type: 'square' },
  // #29: research done (bright chime), game over (deep), placement
  // rejection (dull thud, distinct from the ally-reject 'error'), rally (short blip).
  tech_researched: { freq: 784,  duration: 0.18, type: 'triangle' },
  gameover:        { freq: 98,   duration: 0.50, type: 'sawtooth' },
  place_invalid:   { freq: 130,  duration: 0.09, type: 'square' },
  rally:           { freq: 550,  duration: 0.06, type: 'sine' },
}

/** exponentialRampToValueAtTime cannot reach 0 — this is the silent floor. */
const FLOOR = 0.0001
/** #29: master fade time on mute/volume changes (seconds). */
const MASTER_FADE_S = 0.05

export class SoundSystem {
  private ctx: AudioContextLike | null
  private injected: AudioContextLike | null
  /** True once a real user gesture has occurred (or a context was injected). */
  private unlocked = false
  private _muted = false
  private _volume = 0.2
  /** #29: master gain — every note routes through it; fades on mute/volume. */
  private master: { gain: AudioParamLike; connect(dest: unknown): void } | null = null

  constructor(ctx?: AudioContextLike) {
    // Injected contexts (tests) are trusted immediately; real contexts must
    // be created only after a user gesture, otherwise Chrome logs the
    // autoplay warning and the context stays suspended.
    this.injected = ctx ?? null
    this.ctx = ctx ?? null
    if (ctx) this.unlocked = true
  }

  get muted(): boolean {
    return this._muted
  }

  set muted(v: boolean) {
    this._muted = v
    this.fadeMaster()
  }

  get volume(): number {
    return this._volume
  }

  set volume(v: number) {
    this._volume = v
    this.fadeMaster()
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

  /** Lazily create the master gain (only when a context exists). */
  private ensureMaster(): { gain: AudioParamLike; connect(dest: unknown): void } | null {
    if (!this.master && this.ctx) {
      const m = this.ctx.createGain()
      m.gain.value = this._muted ? 0 : this._volume
      m.connect(this.ctx.destination)
      this.master = m
    }
    return this.master
  }

  /** #29: fade the master gain toward the current mute/volume target —
   *  no hard jumps when settings change mid-sound. */
  private fadeMaster(): void {
    const ctx = this.ctx
    if (!ctx || !this.master) return
    const t = ctx.currentTime
    const target = this._muted ? 0 : this._volume
    this.master.gain.cancelScheduledValues(t)
    this.master.gain.linearRampToValueAtTime(target, t + MASTER_FADE_S)
  }

  /** Play one synthesized tone for a game event. No-op when muted or not unlocked. */
  play(event: SoundEvent): void {
    if (this._muted) return
    // Game logic (turn ticks, production, deposit) can call play() before any
    // user gesture; without an unlock we must not create the context here.
    if (!this.unlocked) return
    const ctx = this.ctx
    if (!ctx) return
    const master = this.ensureMaster()
    if (!master) return
    const profile = SOUND_PROFILES[event]
    const t0 = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = profile.type
    osc.frequency.value = profile.freq
    // #29: envelope — attack ramp (<=10 ms) up to full, hold, exponential
    // release to the silent floor. Never assigns gain.value directly, so
    // notes cannot click/pop.
    const attack = Math.min(0.01, profile.duration * 0.3)
    gain.gain.setValueAtTime(FLOOR, t0)
    gain.gain.exponentialRampToValueAtTime(1, t0 + attack)
    gain.gain.exponentialRampToValueAtTime(FLOOR, t0 + profile.duration)
    osc.connect(gain)
    gain.connect(master)
    osc.start(t0)
    osc.stop(t0 + profile.duration)
  }
}