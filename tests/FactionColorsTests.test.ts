// ============================================================
// Three.js RTS Game — Unit tests: faction colours (#24, Epic 5)
//
// FACTION_COLORS is the single source of truth for player-vs-AI
// colour coding in the 3D world (building base plate, unit body,
// selection ring). These tests pin the data contract:
//   - every faction × palette exposes valid building/unit/ring hex,
//   - default palette: player_1 blue-dominant, player_2 green,
//     neutral_ai red-dominant (matches the minimap hues from #22),
//   - 'okabe-ito' palette uses the documented CVD-safe Okabe-Ito
//     hues (same option the HPBar/ProgressBar colourblind toggle),
//   - rings are lighter tints than the body colour,
//   - the palette toggle actually changes every faction colour,
//   - PLINTH is a wide flat slab (visible faction rim under the
//     #23 silhouettes without changing the 1.5×1.5 footprint).
// ============================================================

import { describe, it, expect } from 'vitest';
import {
  FACTION_COLORS,
  factionColorSet,
  paletteFromColorblind,
  PLINTH,
  type FactionPalette,
} from '../src/systems/FactionColors';
import type { FactionValue } from '../src/types';

const FACTIONS: FactionValue[] = ['player_1', 'player_2', 'neutral_ai'];
const PALETTES: FactionPalette[] = ['default', 'okabe-ito'];
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Channel accessor for '#RRGGBB'. */
const chan = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
const red = (hex: string) => chan(hex, 0);
const green = (hex: string) => chan(hex, 1);
const blue = (hex: string) => chan(hex, 2);
const luminance = (hex: string) => 0.299 * red(hex) + 0.587 * green(hex) + 0.114 * blue(hex);

describe('FACTION_COLORS (#24)', () => {
  it('every faction × palette exposes valid building/unit/ring hex colours', () => {
    for (const p of PALETTES) {
      for (const f of FACTIONS) {
        const c = FACTION_COLORS[p][f];
        expect(HEX.test(c.building), `${p}/${f} building`).toBe(true);
        expect(HEX.test(c.unit), `${p}/${f} unit`).toBe(true);
        expect(HEX.test(c.ring), `${p}/${f} ring`).toBe(true);
      }
    }
  });

  it('default palette: player_1 blue-dominant, player_2 green-dominant, neutral_ai red-dominant', () => {
    const d = FACTION_COLORS.default;
    for (const key of ['building', 'unit', 'ring'] as const) {
      expect(blue(d.player_1[key]), `player_1 ${key} blue-dominant`).toBeGreaterThan(red(d.player_1[key]));
      expect(blue(d.player_1[key]), `player_1 ${key} blue-dominant`).toBeGreaterThan(green(d.player_1[key]));
      expect(green(d.player_2[key]), `player_2 ${key} green-dominant`).toBeGreaterThan(red(d.player_2[key]));
      expect(green(d.player_2[key]), `player_2 ${key} green-dominant`).toBeGreaterThan(blue(d.player_2[key]));
      expect(red(d.neutral_ai[key]), `neutral_ai ${key} red-dominant`).toBeGreaterThan(green(d.neutral_ai[key]));
      expect(red(d.neutral_ai[key]), `neutral_ai ${key} red-dominant`).toBeGreaterThan(blue(d.neutral_ai[key]));
    }
  });

  it('okabe-ito palette uses the documented CVD-safe Okabe-Ito hues', () => {
    const o = FACTION_COLORS['okabe-ito'];
    expect(o.player_1.building).toBe('#0072B2'); // Okabe-Ito blue
    expect(o.player_2.building).toBe('#009E73'); // Okabe-Ito bluish green
    expect(o.neutral_ai.building).toBe('#D55E00'); // Okabe-Ito vermillion
  });

  it('okabe-ito palette keeps the same hue families (blue / green / red)', () => {
    const o = FACTION_COLORS['okabe-ito'];
    for (const key of ['building', 'unit', 'ring'] as const) {
      expect(blue(o.player_1[key])).toBeGreaterThan(red(o.player_1[key]));
      expect(green(o.player_2[key])).toBeGreaterThan(blue(o.player_2[key]));
      expect(red(o.neutral_ai[key])).toBeGreaterThan(green(o.neutral_ai[key]));
    }
  });

  it('factionColorSet resolves the same values as the table', () => {
    for (const p of PALETTES) {
      for (const f of FACTIONS) {
        expect(factionColorSet(f, p)).toEqual(FACTION_COLORS[p][f]);
      }
    }
  });

  it('rings are lighter tints than the body colour (visible on grass)', () => {
    for (const p of PALETTES) {
      for (const f of FACTIONS) {
        const c = FACTION_COLORS[p][f];
        expect(luminance(c.ring), `${p}/${f} ring lighter than building`).toBeGreaterThan(luminance(c.building));
        expect(luminance(c.ring), `${p}/${f} ring lighter than unit`).toBeGreaterThan(luminance(c.unit));
      }
    }
  });

  it('the colourblind toggle actually changes every faction colour', () => {
    for (const f of FACTIONS) {
      expect(FACTION_COLORS.default[f].building).not.toBe(FACTION_COLORS['okabe-ito'][f].building);
      expect(FACTION_COLORS.default[f].unit).not.toBe(FACTION_COLORS['okabe-ito'][f].unit);
      expect(FACTION_COLORS.default[f].ring).not.toBe(FACTION_COLORS['okabe-ito'][f].ring);
    }
  });

  it('PLINTH is a wide flat slab so the faction rim stays visible', () => {
    // Wider than the 1.5×1.5 gameplay footprint → visible coloured rim.
    expect(PLINTH.args[0]).toBeGreaterThan(2.0);
    expect(PLINTH.args[2]).toBeGreaterThan(2.0);
    // Flat — a base plate, not a second storey.
    expect(PLINTH.args[1]).toBeLessThanOrEqual(0.15);
    // Slab top above ground so the rim is not buried by the terrain.
    expect(PLINTH.y + PLINTH.args[1] / 2).toBeGreaterThan(0.05);
  });

  it('paletteFromColorblind maps the accessibility setting (garbage → default)', () => {
    expect(paletteFromColorblind('okabe-ito')).toBe('okabe-ito');
    expect(paletteFromColorblind('default')).toBe('default');
    expect(paletteFromColorblind('nonsense')).toBe('default');
  });
});