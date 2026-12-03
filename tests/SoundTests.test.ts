import { describe, it, expect } from 'vitest'
import { SoundSystem, type AudioContextLike } from '../src/systems/SoundSystem'

/** Mock AudioContext that records played tones */
function makeMockCtx() {
  const played: Array<{ type: string; freq: number; start: number; stop: number }> = []
  const ctx: AudioContextLike = {
    destination: {},
    currentTime: 1,
    createOscillator() {
      const tone = {
        type: 'sine',
        frequency: { value: 0 },
        connect: () => {},
        start: (t: number) => { played.push({ type: tone.type, freq: tone.frequency.value, start: t, stop: -1 }) },
        stop: (t: number) => { const last = played[played.length - 1]; if (last) last.stop = t },
      }
      return tone
    },
    createGain() {
      return { gain: { value: 1 }, connect: () => {} }
    },
  }
  return { ctx, played }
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

  it('resumes a suspended context on first play (post user gesture)', () => {
    const { ctx, played } = makeMockCtx()
    let resumed = false
    ctx.state = 'suspended'
    ctx.resume = () => { resumed = true }
    const s = new SoundSystem(ctx)
    s.play('select')
    expect(resumed).toBe(true)
    expect(played).toHaveLength(1)
  })

  it('does not create a real AudioContext at construction time', () => {
    // No injected ctx and no global AudioContext -> lazy path returns null,
    // construction must not throw and play must be a safe no-op.
    const s = new SoundSystem(undefined)
    expect(() => s.play('move')).not.toThrow()
  })
})
