// ============================================================
// Three.js RTS Game — Minimap pure logic (#22)
// Pixel<->cell mapping, viewport-rect math, dot colors and frame
// drawing. No DOM/three dependencies — unit-testable against a
// recording stub context (see tests/MinimapLogicTests.test.ts).
// ============================================================

import type { TerrainCell, TerrainType } from './TerrainGenerator'
import type { BaseEntity, FactionValue } from '../types'
import { FACTION_COLORS } from './FactionColors'

/** Minimap terrain palette — keep in sync with bakeTerrainTexture (textures.ts). */
export const MINIMAP_TERRAIN_COLORS: Record<TerrainType, string> = {
  grass: '#2E8B57',
  water: '#3A6EA5',
  mountain: '#8A8A8A',
}

/**
 * Faction dot colors for the minimap — derived from the global
 * FACTION_COLORS (#24) so minimap dots match the world's unit/
 * building colours. The colourblind toggle recolours the 3D world;
 * the 2px dots stay hue-distinct (blue/green/red) in both palettes.
 */
export const MINIMAP_FACTION_COLORS: Record<FactionValue, string> = {
  player_1: FACTION_COLORS.default.player_1.unit,
  player_2: FACTION_COLORS.default.player_2.unit,
  neutral_ai: FACTION_COLORS.default.neutral_ai.unit,
}

export const MINIMAP_RESOURCE_COLOR = '#FFD700'

export const MINIMAP_VIEWPORT_RECT_COLOR = 'rgba(255, 255, 255, 0.9)'

export interface MinimapCellPos {
  row: number
  col: number
}

/** Minimap pixel coords (0..mapPx) → grid cell, clamped to the map edges. */
export function minimapPixelToCell(
  px: number,
  py: number,
  mapPx: number,
  gridSize: number,
): MinimapCellPos {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  return {
    row: clamp(Math.floor((py / mapPx) * gridSize), 0, gridSize - 1),
    col: clamp(Math.floor((px / mapPx) * gridSize), 0, gridSize - 1),
  }
}

/** World position of a cell center. */
export function cellToWorld(row: number, col: number, cellSize: number): { x: number; z: number } {
  return { x: col * cellSize + cellSize / 2, z: row * cellSize + cellSize / 2 }
}

/** World position → minimap pixel (unclamped; callers decide bounds). */
export function worldToMinimapPixel(
  x: number,
  z: number,
  gridSize: number,
  cellSize: number,
  mapPx: number,
): { px: number; py: number } {
  const scale = mapPx / (gridSize * cellSize)
  return { px: x * scale, py: z * scale }
}

/** Live camera state the viewport rectangle is derived from. */
export interface MinimapView {
  targetX: number
  targetZ: number
  /** Camera-to-target distance in world units. */
  distance: number
  fovDeg: number
  aspect: number
}

/**
 * Camera ground footprint as a minimap-pixel rect. Axis-aligned
 * approximation of the view frustum at the target plane (a tilted view
 * is really a trapezoid — good enough for an orientation rect).
 */
export function viewportRectPx(
  view: MinimapView,
  gridSize: number,
  cellSize: number,
  mapPx: number,
): { x: number; y: number; w: number; h: number } {
  const scale = mapPx / (gridSize * cellSize)
  const halfV = view.distance * Math.tan(((view.fovDeg / 2) * Math.PI) / 180)
  const halfH = halfV * view.aspect
  return {
    x: (view.targetX - halfH) * scale,
    y: (view.targetZ - halfV) * scale,
    w: 2 * halfH * scale,
    h: 2 * halfV * scale,
  }
}

/** Dot color: resource nodes are gold, units/buildings take the faction color. */
export function entityDotColor(e: BaseEntity): string {
  if (e.type === 'resource_node') return MINIMAP_RESOURCE_COLOR
  return MINIMAP_FACTION_COLORS[e.faction] ?? MINIMAP_RESOURCE_COLOR
}

/**
 * Minimal 2D context surface — a real CanvasRenderingContext2D satisfies
 * this structurally; unit tests pass a recording stub.
 */
export interface MinimapDrawContext {
  fillStyle: string
  fillRect(x: number, y: number, w: number, h: number): void
  strokeStyle: string
  strokeRect(x: number, y: number, w: number, h: number): void
}

/**
 * Draw one minimap frame: terrain cells, then entity dots (resources and
 * units 1px, buildings 2px, floored to integer pixels so colors stay
 * crisp), then the viewport rectangle on top.
 */
export function drawMinimapFrame(
  ctx: MinimapDrawContext,
  opts: {
    getCell: (row: number, col: number) => TerrainCell | null
    entities: readonly BaseEntity[]
    view: MinimapView
    gridSize: number
    cellSize: number
    mapPx: number
    /** #80: fog-of-war dot filter — entities the caller deems invisible are
     *  skipped (terrain and resource nodes stay drawn; see Minimap.tsx). */
    isVisibleEntity?: (e: BaseEntity) => boolean
  },
): void {
  const { getCell, entities, view, gridSize, cellSize, mapPx, isVisibleEntity } = opts
  const scale = mapPx / (gridSize * cellSize)
  const cellPx = cellSize * scale

  // 1. Terrain — one rect per cell.
  for (let row = 0; row < gridSize; row++) {
    for (let col = 0; col < gridSize; col++) {
      const c = getCell(row, col)
      if (!c) continue
      ctx.fillStyle = MINIMAP_TERRAIN_COLORS[c.type]
      ctx.fillRect(col * cellPx, row * cellPx, cellPx, cellPx)
    }
  }

  // 2. Entity dots (#80: enemies outside player vision are filtered out).
  for (const e of entities) {
    if (isVisibleEntity && !isVisibleEntity(e)) continue
    const { px, py } = worldToMinimapPixel(e.position.x, e.position.z, gridSize, cellSize, mapPx)
    ctx.fillStyle = entityDotColor(e)
    if (e.type === 'building') ctx.fillRect(Math.floor(px), Math.floor(py), 2, 2)
    else ctx.fillRect(Math.floor(px), Math.floor(py), 1, 1)
  }

  // 3. Viewport rectangle on top.
  const rect = viewportRectPx(view, gridSize, cellSize, mapPx)
  ctx.strokeStyle = MINIMAP_VIEWPORT_RECT_COLOR
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h)
}