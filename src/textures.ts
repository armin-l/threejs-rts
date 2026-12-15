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
 * #81/#102 — Water animation lives in the material, not in the sim.
 * A small seamless wave tile (shared, RepeatWrapping) provides the moving
 * pattern; a per-cell alpha mask keeps it strictly on water cells, so the
 * animation never drifts across biome boundaries. Since #102 the tile is a
 * neutral SHADING pattern sampled as the overlay's drifting `lightMap`
 * (map × lightMap); two textures, one plane, one draw call on top of the
 * baked base plane.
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
      // #102: neutral shading band (RGB 0.8..1.0, opaque) — the tile is
      // sampled as the overlay's drifting lightMap, not as its colour.
      const v = clamp255((0.9 + wave * 0.1) * 255);
      const i = (y * WAVE_TILE_PX + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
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
  const n = terrain.gridSize
  const cells = terrain.snapshot()
  const size = n * TERRAIN_PX_PER_CELL
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const data = new Uint8ClampedArray(size * size * 4)

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const on = cells[r][c].type === 'water'
      for (let dy = 0; dy < TERRAIN_PX_PER_CELL; dy++) {
        for (let dx = 0; dx < TERRAIN_PX_PER_CELL; dx++) {
          const o = (((r * TERRAIN_PX_PER_CELL + dy) * size) + (c * TERRAIN_PX_PER_CELL + dx)) * 4
          const v = on ? 235 : 0
          data[o] = v
          data[o + 1] = v
          data[o + 2] = v
          data[o + 3] = 255
        }
      }
    }
  }

  ctx.putImageData(new ImageData(data, size, size), 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

// ---------------------------------------------------------------------------
// #102 — water surface detail: depth, shore foam, glints
//
// Everything below is BAKED into a single world-aligned per-cell texture
// (16px/cell, same grid as the mask) that the water overlay in
// WaterSurface.tsx uses as its `map`: depth shading darkens water away
// from shore, warm foam/sand rims mix into the land-facing sides of shore
// cells, and sparse glint speckles keep the water from reading flat. The
// #81 wave tile keeps the animation — since #102 it is sampled as the
// overlay's drifting `lightMap` shading layer (MeshBasicMaterial multiplies
// map × lightMap; lightMapIntensity = π cancels the shader's
// RECIPROCAL_PI, so the tile reads as neutral 0.8..1.0 luminance bands).
// Still one plane, one draw call — DEC-019's boundary is untouched, and
// none of the sim code reads any of this.
// ---------------------------------------------------------------------------

/** #102: BFS distance (cells) at which water is treated as fully deep. */
export const WATER_DEPTH_MAX = 6
/** #102: brightness multiplier of fully deep water (shore band = 1.0). */
export const WATER_DEPTH_FLOOR = 0.52
/** #102: base water colour of the baked detail texture (RGB, 0-255). */
export const WATER_BASE_RGB: readonly [number, number, number] = [52, 104, 158]
/** #102: warm sand/foam colour mixed into land-facing rims (RGB, 0-255). */
const WATER_FOAM_RGB: readonly [number, number, number] = [236, 219, 172]
/** #102: width of the foam band (px, out of a 16px cell) along land-facing edges. */
export const WATER_FOAM_BLEED_PX = 6
/** #102: foam band strength right at the cell edge (0..1). */
export const WATER_FOAM_STRENGTH = 0.85
/** #102: hash threshold above which water pixels carry a glint speckle (~7%). */
const WATER_GLINT_THRESHOLD = 0.93
/** #102: maximum lift of a glint speckle toward the glint colour (0..1). */
const WATER_GLINT_LIFT = 0.55
/** #102: cool white glint speckles lift toward (RGB, 0-255). */
const WATER_GLINT_RGB: readonly [number, number, number] = [214, 232, 244]
/**
 * #102: 4-connected BFS distance (in cells) from every water cell to the
 * nearest non-water cell. Land cells are 0; water on a fully water-covered
 * map (unreachable) reads as fully deep. Pure — no canvas, no store.
 */
export function waterDistanceField(terrain: TerrainGenerator): Int32Array {
  const n = terrain.gridSize
  const cells = terrain.snapshot()
  const dist = new Int32Array(n * n).fill(-1)
  const queue: number[] = []
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (cells[r][c].type !== 'water') {
        dist[r * n + c] = 0
        queue.push(r * n + c)
      }
    }
  }
  let head = 0
  while (head < queue.length) {
    const i = queue[head++]
    const r = Math.floor(i / n)
    const c = i % n
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nr = r + dr
      const nc = c + dc
      if (nr < 0 || nc < 0 || nr >= n || nc >= n) continue
      const j = nr * n + nc
      if (cells[nr][nc].type === 'water' && dist[j] < 0) {
        dist[j] = dist[i] + 1
        queue.push(j)
      }
    }
  }
  for (let i = 0; i < dist.length; i++) if (dist[i] < 0) dist[i] = WATER_DEPTH_MAX
  return dist
}

/**
 * #102 pure core: per-pixel RGB of the water overlay's detail map — depth
 * shading, warm shore foam and glint speckles in absolute colour. Same
 * buffer contract as bakeTerrainPixels (size² × 4 RGBA, seed-stable). Land
 * cells stay (0,0,0): the overlay's alphaMap already discards them, so the
 * detail is never sampled there — the zeros just keep the texture
 * unambiguous.
 */
export function bakeWaterDetailPixels(
  terrain: TerrainGenerator,
  data: Uint8ClampedArray,
): void {
  const n = terrain.gridSize
  const cells = terrain.snapshot()
  const dist = waterDistanceField(terrain)
  const baseSeed = (terrain.seed ^ 0x2a1) >>> 0
  const foamSeed = (terrain.seed ^ 0x102) >>> 0
  const glintSeed = (terrain.seed ^ 0x7c3) >>> 0
  const size = n * TERRAIN_PX_PER_CELL

  // Per-cell precompute: depth multiplier + which sides face land (foam band).
  const cellMul = new Float32Array(n * n)
  const sideLand = new Int8Array(n * n * 4).fill(-1) // [i*4 + side], 0=N 1=E 2=S 3=W
  const nbrs = [[-1, 0], [0, 1], [1, 0], [0, -1]] as const
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c
      if (cells[r][c].type !== 'water') continue
      const d = Math.min(dist[i], WATER_DEPTH_MAX) / WATER_DEPTH_MAX
      const s = d * d * (3 - 2 * d) // smoothstep: calm shoreline, steady deepening
      cellMul[i] = 1 - s * (1 - WATER_DEPTH_FLOOR)
      for (let sIdx = 0; sIdx < 4; sIdx++) {
        const nr = r + nbrs[sIdx][0]
        const nc = c + nbrs[sIdx][1]
        const outside = nr < 0 || nc < 0 || nr >= n || nc >= n
        sideLand[i * 4 + sIdx] = outside || cells[nr][nc].type !== 'water' ? 0 : -1
      }
    }
  }

  for (let py = 0; py < size; py++) {
    const r = Math.floor(py / TERRAIN_PX_PER_CELL)
    const ly = py % TERRAIN_PX_PER_CELL
    for (let px = 0; px < size; px++) {
      const c = Math.floor(px / TERRAIN_PX_PER_CELL)
      const lx = px % TERRAIN_PX_PER_CELL
      const i = r * n + c
      const o = (py * size + px) * 4
      if (cells[r][c].type !== 'water') {
        data[o] = 0
        data[o + 1] = 0
        data[o + 2] = 0
        data[o + 3] = 255
        continue
      }
      const mul = cellMul[i]
      const jitter = 1 + (pixelHash(px, py, baseSeed) - 0.5) * 0.06
      let cr = WATER_BASE_RGB[0] * mul * jitter
      let cg = WATER_BASE_RGB[1] * mul * jitter
      let cb = WATER_BASE_RGB[2] * mul * jitter
      // Foam: strongest right at the land-facing cell edge, fading inward
      // over the bleed width. One jitter value scales the foam colour, so
      // the warm hue survives the speckle.
      let foam = 0
      const edgePx = [ly, TERRAIN_PX_PER_CELL - 1 - lx, TERRAIN_PX_PER_CELL - 1 - ly, lx]
      for (let sIdx = 0; sIdx < 4; sIdx++) {
        if (sideLand[i * 4 + sIdx] >= 0) {
          const f = 1 - edgePx[sIdx] / WATER_FOAM_BLEED_PX
          if (f > foam) foam = f
        }
      }
      if (foam > 0) {
        const amt = Math.min(1, foam) * WATER_FOAM_STRENGTH
        const fj = 1 + (pixelHash(px, py, foamSeed) - 0.5) * 0.3
        cr += (WATER_FOAM_RGB[0] * fj - cr) * amt
        cg += (WATER_FOAM_RGB[1] * fj - cg) * amt
        cb += (WATER_FOAM_RGB[2] * fj - cb) * amt
      }
      // Glint: sparse cool speckle lifting toward white — reads as sparkle
      // on the darker deep water and vanishes on the bright shore band.
      const h = pixelHash(px, py, glintSeed)
      if (h > WATER_GLINT_THRESHOLD) {
        const lift = ((h - WATER_GLINT_THRESHOLD) / (1 - WATER_GLINT_THRESHOLD)) * WATER_GLINT_LIFT
        cr += (WATER_GLINT_RGB[0] - cr) * lift
        cg += (WATER_GLINT_RGB[1] - cg) * lift
        cb += (WATER_GLINT_RGB[2] - cb) * lift
      }
      data[o] = cr
      data[o + 1] = cg
      data[o + 2] = cb
      data[o + 3] = 255
    }
  }
}

/**
 * #102: CanvasTexture wrapper around bakeWaterDetailPixels — world-aligned
 * (16px per cell, ClampToEdge), used as the water overlay's `map`.
 */
export function bakeWaterDetailTexture(terrain: TerrainGenerator): THREE.CanvasTexture {
  const size = terrain.gridSize * TERRAIN_PX_PER_CELL
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const data = new Uint8ClampedArray(size * size * 4)
  bakeWaterDetailPixels(terrain, data)
  ctx.putImageData(new ImageData(data, size, size), 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}