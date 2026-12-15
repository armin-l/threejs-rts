// ============================================================
// Three.js RTS Game — Procedural terrain texture baking
// Bakes the whole terrain grid into a single CanvasTexture:
// per-cell base colour + per-pixel noise + type-specific
// patterns (waves for water, rock cracks for mountains).
// One mesh + one draw call instead of gridSize² tile meshes,
// and far richer than flat colours.
//
// #101 — the baked ground gains two purely visual layers:
//  1. Per-biome surface variants: a coarse seeded patch grid picks
//     one of three subtle tint/noise profiles per biome, so fields
//     read as gentle patchwork instead of a uniform stamp.
//  2. Biome-edge transition strips: pixels within EDGE_BLEED_PX of a
//     cell edge that faces a different biome blend toward a pair-specific
//     shore/gravel palette with seeded speckle — the hard cell edge
//     becomes a transitional border (Schotter/Wurzeln, sandiger Strand).
// The bake stays one texture on one plane (DEC-019: 1 draw call),
// the sim never reads it, and passability is untouched.
// ============================================================

import * as THREE from 'three';
import type { TerrainGenerator, TerrainType } from './systems/TerrainGenerator';

/** Base RGB per terrain type (matches the old flat palette). */
const BASE: Record<TerrainType, [number, number, number]> = {
  grass: [46, 139, 87], // #2E8B57
  water: [58, 110, 165], // #3A6EA5
  mountain: [138, 138, 138], // #8A8A8A
};

/** Texture resolution: pixels per terrain cell. 50×50 cells → 800×800 px. */
export const TERRAIN_PX_PER_CELL = 16;

/** #101: side length (in cells) of one surface-variant patch. */
export const TERRAIN_VARIANT_PATCH = 4;

/** #101: width (px) of the biome-edge transition strip (of 16 px per cell). */
export const EDGE_BLEED_PX = 5;

/**
 * #101: transition palettes per biome pair — the strip that replaces the
 * hard cell edge: gravel/dirt with roots (grass↔mountain), sandy shore
 * (grass↔water), wet rock (mountain↔water). Keys are sorted pair names.
 */
export const TERRAIN_TRANSITIONS: Record<string, [number, number, number]> = {
  'grass|mountain': [122, 108, 86],
  'grass|water': [168, 154, 110],
  'mountain|water': [96, 100, 94],
};

function pairKey(a: TerrainType, b: TerrainType): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** #101: three subtle surface variants per biome — brightness tint + noise amplitude. */
interface SurfaceVariant {
  tint: number;
  noise: number;
}
const VARIANTS: Record<TerrainType, SurfaceVariant[]> = {
  grass: [
    { tint: 1.0, noise: 26 },
    { tint: 1.055, noise: 31 }, // sun-bleached turf
    { tint: 0.945, noise: 22 }, // shaded turf
  ],
  water: [
    { tint: 1.0, noise: 14 },
    { tint: 1.06, noise: 12 },
    { tint: 0.94, noise: 17 },
  ],
  mountain: [
    { tint: 1.0, noise: 44 },
    { tint: 1.05, noise: 39 },
    { tint: 0.95, noise: 49 },
  ],
};

/** Deterministic LCG — the same map always bakes to the same texture. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * #101: deterministic per-pixel hash for the gravel/root speckle — reads the
 * pixel position, never the rng stream, so the strip is stable per cell.
 */
function pixelHash(x: number, y: number, seedMix: number): number {
  let h = (Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ seedMix) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h >>> 8) & 1023) / 1023;
}

/**
 * #101 (1): coarse variant patches — one seeded pick per 4×4-cell patch, so
 * a biome's surface reads as patchwork, not per-cell noise. The bake consumes
 * the patch grid from the head of its rng stream; `terrainVariantAt` rebuilds
 * the very same grid from a fresh stream for tests.
 */
export function buildVariantGrid(terrain: TerrainGenerator, rng?: () => number): { variants: Uint8Array; patchCols: number } {
  const rand = rng ?? makeRng((terrain.seed ^ 0x5eed) >>> 0);
  const patchCols = Math.ceil(terrain.gridSize / TERRAIN_VARIANT_PATCH);
  const variants = new Uint8Array(patchCols * patchCols);
  for (let i = 0; i < variants.length; i++) variants[i] = Math.floor(rand() * 3);
  return { variants, patchCols };
}

/** #101: the surface variant index (0–2) a cell falls into — test view of the bake. */
export function terrainVariantAt(terrain: TerrainGenerator, row: number, col: number): number {
  const { variants, patchCols } = buildVariantGrid(terrain);
  return variants[Math.floor(row / TERRAIN_VARIANT_PATCH) * patchCols + Math.floor(col / TERRAIN_VARIANT_PATCH)];
}

/**
 * #101: the pure bake core — fills `data` (RGBA, size² pixels) from the
 * terrain. Split out of the texture wrapper so the visual contract is
 * testable without a DOM canvas. Visual-only: the terrain is read, never
 * mutated, and nothing here touches passability.
 */
export function bakeTerrainPixels(terrain: TerrainGenerator, data: Uint8ClampedArray): void {
  const cells = terrain.snapshot();
  const grid = terrain.gridSize;
  const px = TERRAIN_PX_PER_CELL;
  const size = grid * px;
  const rng = makeRng((terrain.seed ^ 0x5eed) >>> 0);
  const seedMix = (terrain.seed ^ 0xa5a5) >>> 0;

  const { variants: variantGrid, patchCols } = buildVariantGrid(terrain, rng);

  // #101 (2): precompute the four biome edges per cell once (sides: top,
  // bottom, left, right). A cell without any boundary keeps `null` — the
  // per-pixel loop skips the strip work entirely for interior cells.
  const cellEdges: (([number, number, number] | null)[] | null)[] = [];
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const t = cells[r][c].type;
      const neighbours: (TerrainType | null)[] = [
        r > 0 ? cells[r - 1][c].type : null,
        r < grid - 1 ? cells[r + 1][c].type : null,
        c > 0 ? cells[r][c - 1].type : null,
        c < grid - 1 ? cells[r][c + 1].type : null,
      ];
      const sides: ([number, number, number] | null)[] = [null, null, null, null];
      let any = false;
      for (let s = 0; s < 4; s++) {
        const nt = neighbours[s];
        if (nt !== null && nt !== t) {
          sides[s] = TERRAIN_TRANSITIONS[pairKey(t, nt)];
          any = true;
        }
      }
      cellEdges.push(any ? sides : null);
    }
  }

  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const type = cells[r][c].type;
      const [br, bg, bb] = BASE[type];
      // #101 (1): the patch variant modulates brightness + noise amplitude;
      // the fine per-cell tint keeps its own seeded roll underneath.
      const variant = VARIANTS[type][variantGrid[Math.floor(r / TERRAIN_VARIANT_PATCH) * patchCols + Math.floor(c / TERRAIN_VARIANT_PATCH)]];
      const tint = variant.tint * (1 + (rng() - 0.5) * 0.16);
      const edges = cellEdges[r * grid + c];
      for (let y = 0; y < px; y++) {
        const rowY = r * px + y;
        for (let x = 0; x < px; x++) {
          const i = (rowY * size + c * px + x) * 4;
          let n = 0;
          let dr = 0;
          let dg = 0;
          let db = 0;
          if (type === 'grass') {
            n = (rng() - 0.5) * variant.noise;
            if (rng() < 0.06) {
              dg += 22; // occasional bright blade
              dr -= 6;
            }
          } else if (type === 'water') {
            // Horizontal wave bands plus fine ripple noise.
            const wave = Math.sin(rowY * 0.55 + Math.sin(c * 0.9) * 2) * (variant.noise - 4);
            n = (rng() - 0.5) * variant.noise + wave;
            db += 6;
          } else {
            // Rock: strong noise, dark cracks, occasional bright peaks.
            n = (rng() - 0.5) * variant.noise;
            if (n < -16) {
              dr -= 26;
              dg -= 26;
              db -= 24;
            } else if (n > 18) {
              dr += 20;
              dg += 20;
              db += 22;
            }
          }
          let cr = br * tint + dr + n;
          let cg = bg * tint + dg + n;
          let cb = bb * tint + db + n;
          // #101 (2): blend the biome-edge transition strips into the pixel.
          if (edges !== null) {
            const dists = [y, px - 1 - y, x, px - 1 - x];
            for (let s = 0; s < 4; s++) {
              const trans = edges[s];
              if (trans === null) continue;
              const d = dists[s];
              if (d >= EDGE_BLEED_PX) continue;
              const f = (1 - d / EDGE_BLEED_PX) * 0.85;
              const speckle = (pixelHash(c * px + x, rowY, seedMix) - 0.5) * 34 * f;
              cr = cr * (1 - f) + trans[0] * f + speckle;
              cg = cg * (1 - f) + trans[1] * f + speckle;
              cb = cb * (1 - f) + trans[2] * f + speckle;
            }
          }
          data[i] = clamp255(cr);
          data[i + 1] = clamp255(cg);
          data[i + 2] = clamp255(cb);
          data[i + 3] = 255;
        }
      }
    }
  }
}

/**
 * Bake the terrain grid into a CanvasTexture.
 *
 * Orientation contract: canvas pixel (x, y) belongs to cell
 * (row = floor(y / px), col = floor(x / px)) and maps to world
 * position (col, row) — the plane in TerrainTiles is rotated so
 * that canvas row 0 lands on world z = 0, matching the logical
 * grid used by pathfinding and placement.
 */
export function bakeTerrainTexture(terrain: TerrainGenerator): THREE.CanvasTexture {
  const size = terrain.gridSize * TERRAIN_PX_PER_CELL;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for terrain texture');

  const img = ctx.createImageData(size, size);
  bakeTerrainPixels(terrain, img.data);
  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/**
 * #81 — Water animation lives in the material, not in the sim.
 * A small seamless wave tile (shared, RepeatWrapping) provides the moving
 * pattern; a per-cell alpha mask keeps it strictly on water cells, so the
 * animation never drifts across biome boundaries. Two textures, one plane,
 * one draw call on top of the baked base plane.
 */
export const WAVE_TILE_PX = 64;

export function bakeWaveTile(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = WAVE_TILE_PX;
  canvas.height = WAVE_TILE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for wave tile');
  const img = ctx.createImageData(WAVE_TILE_PX, WAVE_TILE_PX);
  const data = img.data;
  for (let y = 0; y < WAVE_TILE_PX; y++) {
    for (let x = 0; x < WAVE_TILE_PX; x++) {
      // Integer tile period → seamless under UV offset.
      const wave = Math.sin((y / WAVE_TILE_PX) * Math.PI * 6 + Math.sin((x / WAVE_TILE_PX) * Math.PI * 4) * 1.6);
      const v = 128 + wave * 46;
      const i = (y * WAVE_TILE_PX + x) * 4;
      data[i] = 44;
      data[i + 1] = 92;
      data[i + 2] = 140;
      data[i + 3] = clamp255(v * 2);
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** Grayscale mask: white where water is, black elsewhere (alphaMap uses luminance). */
export function bakeWaterMask(terrain: TerrainGenerator): THREE.CanvasTexture {
  const cells = terrain.snapshot();
  const grid = terrain.gridSize;
  const px = TERRAIN_PX_PER_CELL;
  const size = grid * px;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for water mask');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const on = cells[r][c].type === 'water';
      const v = on ? 235 : 0;
      for (let y = 0; y < px; y++) {
        for (let x = 0; x < px; x++) {
          const i = ((r * px + y) * size + (c * px + x)) * 4;
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = v;
          data[i + 3] = 255;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}