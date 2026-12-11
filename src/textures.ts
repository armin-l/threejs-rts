// ============================================================
// Three.js RTS Game — Procedural terrain texture baking
// Bakes the whole terrain grid into a single CanvasTexture:
// per-cell base colour + per-pixel noise + type-specific
// patterns (waves for water, rock cracks for mountains).
// One mesh + one draw call instead of gridSize² tile meshes,
// and far richer than flat colours.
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
 * Bake the terrain grid into a CanvasTexture.
 *
 * Orientation contract: canvas pixel (x, y) belongs to cell
 * (row = floor(y / px), col = floor(x / px)) and maps to world
 * position (col, row) — the plane in TerrainTiles is rotated so
 * that canvas row 0 lands on world z = 0, matching the logical
 * grid used by pathfinding and placement.
 */
export function bakeTerrainTexture(terrain: TerrainGenerator): THREE.CanvasTexture {
  const cells = terrain.snapshot();
  const grid = terrain.gridSize;
  const px = TERRAIN_PX_PER_CELL;
  const size = grid * px;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for terrain texture');

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rng = makeRng((terrain.seed ^ 0x5eed) >>> 0);

  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const type = cells[r][c].type;
      const [br, bg, bb] = BASE[type];
      // Slight per-cell tint variation so large fields don't look flat.
      const tint = 1 + (rng() - 0.5) * 0.16;
      for (let y = 0; y < px; y++) {
        for (let x = 0; x < px; x++) {
          const i = ((r * px + y) * size + (c * px + x)) * 4;
          let n = 0;
          let dr = 0;
          let dg = 0;
          let db = 0;
          if (type === 'grass') {
            n = (rng() - 0.5) * 26;
            if (rng() < 0.06) {
              dg += 22; // occasional bright blade
              dr -= 6;
            }
          } else if (type === 'water') {
            // Horizontal wave bands plus fine ripple noise.
            const wave = Math.sin((r * px + y) * 0.55 + Math.sin(c * 0.9) * 2) * 10;
            n = (rng() - 0.5) * 14 + wave;
            db += 6;
          } else {
            // Rock: strong noise, dark cracks, occasional bright peaks.
            n = (rng() - 0.5) * 44;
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
          data[i] = clamp255(br * tint + dr + n);
          data[i + 1] = clamp255(bg * tint + dg + n);
          data[i + 2] = clamp255(bb * tint + db + n);
          data[i + 3] = 255;
        }
      }
    }
  }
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