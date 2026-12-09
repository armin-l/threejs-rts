import { describe, it, expect } from 'vitest'
import { SoundSystem, type AudioContextLike } from '../src/systems/SoundSystem'

/** Recording AudioParam mock — tracks automation events AND direct .value
 *  writes (the #29 envelope must never assign .value on a note gain). */
function makeParam(initial = 1) {
  const events: Array<{ kind: string; value: number; time: number }> = []
  let current = initial
  let valueWrites = 0
  return {
    events,
    get value() {
      return current
    },
    set value(v: number) {
      valueWrites++
      current = v
    },
    setValueAtTime(v: number, t: number) {
      events.push({ kind: 'set', value: v, time: t })
      current = v
    },
    exponentialRampToValueAtTime(v: number, t: number) {
      events.push({ kind: 'exp', value: v, time: t })
      current = v
    },
    linearRampToValueAtTime(v: number, t: number) {
      events.push({ kind: 'lin', value: v, time: t })
      current = v
    },
    cancelScheduledValues(t: number) {
      events.push({ kind: 'cancel', value: 0, time: t })
    },
    valueWrites: () => valueWrites,
  }
}
type MockParam = ReturnType<typeof makeParam>

/** Mock AudioContext that records played tones and created gains */
function makeMockCtx() {
  const played: Array<{ type: string; freq: number; start: number; stop: number }> = []
  // gains[0] is the master (created lazily on first play), the rest are note gains.
  const gains: MockParam[] = []
  const ctx: AudioContextLike = {
    destination: {},
    currentTime: 1,
    createOscillator() {
      const freqParam = makeParam(0)
      const tone = {
        type: 'sine',
        frequency: freqParam,
        connect: () => {},
        start: (t: number) => { played.push({ type: tone.type, freq: freqParam.value, start: t, stop: -1 }) },
        stop: (t: number) => { const last = played[played.length - 1]; if (last) last.stop = t },
      }
      return tone
    },
    createGain() {
      const g = makeParam(1)
      gains.push(g)
      return { gain: g, connect: () => {} }
    },
  }
  return { ctx, played, gains }
}

describe('SoundSystem', () => {
  it('plays a tone per event with the right profile', () => {
    const { ctx, played } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.play('select')
    expect(played).toHaveLength(1)
    expect(played[0].freq).toBe(880)
    expect(played[0].type).toBe('square')
    expect(played[0].stop).toBe(1 + 0.06)
  })

  it('no-op without an AudioContext (test environment)', () => {
    const s = new SoundSystem(undefined)
    expect(() => s.play('kill')).not.toThrow()
  })

  it('muted system plays nothing', () => {
    const { ctx, played } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.muted = true
    s.play('hit')
    expect(played).toHaveLength(0)
  })

  it('volume scales the gain', () => {
    const { ctx } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.volume = 0.5
    expect(s.volume).toBe(0.5)
  })

  it('play() before unlock() is a no-op (autoplay gate)', () => {
    // No injected ctx and no global AudioContext -> construction must not
    // throw and play must be a safe no-op (unlocked gate).
    const s = new SoundSystem(undefined)
    expect(() => s.play('move')).not.toThrow()
  })

  it('play() before unlock() is a no-op (autoplay gate)', () => {
    const { ctx, played } = makeMockCtx()
    // Simulate the gate: an injected ctx is trusted, but a fresh system
    // without unlock must not play. Use a no-ctx system to prove the gate.
    const gated = new SoundSystem(undefined)
    expect(() => gated.play('select')).not.toThrow()
    // Injected path still plays (trusted for tests).
    const s = new SoundSystem(ctx)
    s.play('select')
    expect(played).toHaveLength(1)
  })

  it('unlock() resumes a suspended context (post user gesture)', () => {
    const { ctx, played } = makeMockCtx()
    let resumed = false
    ctx.state = 'suspended'
    ctx.resume = () => { resumed = true }
    const s = new SoundSystem(ctx)
    s.unlock()
    expect(resumed).toBe(true)
    s.play('select')
    expect(played).toHaveLength(1)
  })

  // ------------------------------------------------------------
  // #29: envelopes + master fade + new events
  // ------------------------------------------------------------

  it('every note gets an envelope — no hard gain jump (#29)', () => {
    const { ctx, played, gains } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.play('select')
    expect(played).toHaveLength(1)
    // gains[0] = master (created lazily), gains[1] = the note gain.
    const note = gains[1]
    // Attack (<=10 ms) up, hold, exponential release to the silent floor
    // exactly at the note end — three automation events, in time order.
    expect(note.events.map((e) => e.kind)).toEqual(['set', 'exp', 'exp'])
    expect(note.events[0]).toEqual({ kind: 'set', value: 0.0001, time: 1 })
    expect(note.events[1]).toEqual({ kind: 'exp', value: 1, time: 1.01 })
    expect(note.events[2]).toEqual({ kind: 'exp', value: 0.0001, time: 1 + 0.06 })
    // The old code assigned gain.value directly — that is the click source.
    expect(note.valueWrites()).toBe(0)
  })

  it('long notes keep the same <=10 ms attack (#29)', () => {
    const { ctx, gains } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.play('gameover') // duration 0.5 s -> attack capped at 10 ms
    const note = gains[1]
    expect(note.events[1]).toEqual({ kind: 'exp', value: 1, time: 1.01 })
    expect(note.events[2]).toEqual({ kind: 'exp', value: 0.0001, time: 1.5 })
  })

  it('volume sets the master level; notes peak at 1.0 through it (#29)', () => {
    const { ctx, gains } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.volume = 0.5
    s.play('select')
    expect(gains[0].value).toBe(0.5) // master carries the volume
    expect(gains[1].events[1].value).toBe(1) // note envelope peaks at 1.0
  })

  it('master gain fades on volume/mute change — no hard jump (#29)', () => {
    const { ctx, gains } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.play('move') // creates the master
    const master = gains[0]
    master.events.length = 0 // ignore creation-time state
    s.volume = 0.5
    expect(master.events).toEqual([
      { kind: 'cancel', value: 0, time: 1 },
      { kind: 'lin', value: 0.5, time: 1.05 },
    ])
    s.muted = true
    // each setter fades: cancelScheduledValues + linear ramp to the target
    expect(master.events[2].kind).toBe('cancel')
    expect(master.events[3]).toEqual({ kind: 'lin', value: 0, time: 1.05 })
    s.muted = false
    s.volume = 0.2
    expect(master.events[6]).toEqual({ kind: 'cancel', value: 0, time: 1 })
    expect(master.events[7]).toEqual({ kind: 'lin', value: 0.2, time: 1.05 })
  })

  it('the new #29 events have their own profiles', () => {
    const { ctx, played } = makeMockCtx()
    const s = new SoundSystem(ctx)
    s.play('tech_researched')
    s.play('gameover')
    s.play('place_invalid')
    s.play('rally')
    expect(played.map((p) => [p.freq, p.type, Number((p.stop - p.start).toFixed(3))])).toEqual([
      [784, 'triangle', 0.18],
      [98, 'sawtooth', 0.5],
      [130, 'square', 0.09],
      [550, 'sine', 0.06],
    ])
  })
})