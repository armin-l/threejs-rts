import { describe, it, expect } from 'vitest';
import { panSpeed, panAxes, clampToMap, PAN_SPEED_FACTOR } from '../src/systems/CameraPan';

describe('CameraPan (#30 keyboard panning)', () => {
  it('scales pan speed linearly with camera distance', () => {
    expect(panSpeed(40)).toBeCloseTo(40 * PAN_SPEED_FACTOR);
    expect(panSpeed(80)).toBeCloseTo(2 * panSpeed(40));
  });

  it('returns 0 for degenerate distances', () => {
    expect(panSpeed(0)).toBe(0);
    expect(panSpeed(-5)).toBe(0);
    expect(panSpeed(NaN)).toBe(0);
    expect(panSpeed(Infinity)).toBe(0);
  });

  it('maps arrow keys to pan axes', () => {
    expect(panAxes(new Set())).toEqual({ right: 0, forward: 0 });
    expect(panAxes(new Set(['ArrowRight']))).toEqual({ right: 1, forward: 0 });
    expect(panAxes(new Set(['ArrowLeft']))).toEqual({ right: -1, forward: 0 });
    expect(panAxes(new Set(['ArrowUp']))).toEqual({ right: 0, forward: 1 });
    expect(panAxes(new Set(['ArrowDown']))).toEqual({ right: 0, forward: -1 });
  });

  it('cancels opposing keys and ignores unrelated keys', () => {
    expect(panAxes(new Set(['ArrowRight', 'ArrowLeft']))).toEqual({ right: 0, forward: 0 });
    expect(panAxes(new Set(['ArrowUp', 'ArrowDown']))).toEqual({ right: 0, forward: 0 });
    // WASD etc. are bound to gameplay hotkeys — panning must ignore them
    expect(panAxes(new Set(['a', 'w', 's', 'd', 'p']))).toEqual({ right: 0, forward: 0 });
    expect(panAxes(new Set(['a', 'ArrowRight']))).toEqual({ right: 1, forward: 0 });
  });

  it('clamps world coordinates into the map span', () => {
    expect(clampToMap(25, 25, 50)).toEqual({ x: 25, z: 25 });
    expect(clampToMap(-3, 60, 50)).toEqual({ x: 0, z: 50 });
    expect(clampToMap(0, 50, 50)).toEqual({ x: 0, z: 50 }); // boundaries inclusive
    expect(clampToMap(1e6, -1e6, 50)).toEqual({ x: 50, z: 0 });
  });
});