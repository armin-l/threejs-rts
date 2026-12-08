// ============================================================
// Three.js RTS Game — Minimap logic tests (#22)
// Pure functions only: pixel<->cell mapping, viewport rect math,
// dot colors, and frame drawing against a recording stub context
// (happy-dom provides no real 2D canvas).
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  MINIMAP_TERRAIN_COLORS,
  MINIMAP_FACTION_COLORS,
  MINIMAP_RESOURCE_COLOR,
  minimapPixelToCell,
  cellToWorld,
  worldToMinimapPixel,
  viewportRectPx,
  entityDotColor,
  drawMinimapFrame,
  type MinimapDrawContext,
  type MinimapView,
} from '../src/systems/MinimapLogic'
import type { TerrainCell } from '../src/systems/TerrainGenerator'
import type { BaseEntity, Unit, Building, ResourceNode } from '../src/types'

interface Fill { style: string; x: number; y: number; w: number; h: number }
interface Stroke { style: string; x: number; y: number; w: number; h: number }

/** Recording stub for the minimal 2D context surface drawMinimapFrame uses. */
function makeRecCtx() {
  const fills: Fill[] = []
  const strokes: Stroke[] = []
  let fillStyle = ''
  let strokeStyle = ''
  const ctx: MinimapDrawContext = {
    get fillStyle() { return fillStyle },
    set fillStyle(v: string) { fillStyle = v },
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ style: fillStyle, x, y, w, h })
    },
    get strokeStyle() { return strokeStyle },
    set strokeStyle(v: string) { strokeStyle = v },
    strokeRect(x: number, y: number, w: number, h: number) {
      strokes.push({ style: strokeStyle, x, y, w, h })
    },
  }
  return { ctx, fills, strokes }
}

const cell = (type: TerrainCell['type']): TerrainCell => ({
  type,
  passable: type === 'grass',
})

const fakeUnit = (faction: string, x: number, z: number) =>
  ({ id: `u_${faction}_${x}`, type: 'unit', faction, position: { x, y: 0, z } }) as unknown as Unit
const fakeBuilding = (faction: string, x: number, z: number) =>
  ({ id: `b_${faction}_${x}`, type: 'building', faction, position: { x, y: 0, z } }) as unknown as Building
const fakeResource = (rt: string, x: number, z: number) =>
  ({ id: `r_${rt}`, type: 'resource_node', faction: 'neutral_ai', resourceType: rt, position: { x, y: 0, z } }) as unknown as ResourceNode

describe('MinimapLogic — palettes', () => {
  it('terrain colors match the baked texture palette (textures.ts)', () => {
    expect(MINIMAP_TERRAIN_COLORS.grass).toBe('#2E8B57')
    expect(MINIMAP_TERRAIN_COLORS.water).toBe('#3A6EA5')
    expect(MINIMAP_TERRAIN_COLORS.mountain).toBe('#8A8A8A')
  })

  it('faction dot colors are distinct and stable', () => {
    expect(MINIMAP_FACTION_COLORS.player_1).not.toBe(MINIMAP_FACTION_COLORS.neutral_ai)
    expect(MINIMAP_RESOURCE_COLOR).toBe('#FFD700')
  })
})

describe('MinimapLogic — pixel/cell mapping', () => {
  it('maps minimap pixels to grid cells (floor + clamp)', () => {
    expect(minimapPixelToCell(0, 0, 50, 50)).toEqual({ row: 0, col: 0 })
    expect(minimapPixelToCell(25.5, 25.5, 50, 50)).toEqual({ row: 25, col: 25 })
    expect(minimapPixelToCell(49.9, 49.9, 50, 50)).toEqual({ row: 49, col: 49 })
    // Out-of-bounds clicks clamp to the map instead of throwing.
    expect(minimapPixelToCell(100, 100, 50, 50)).toEqual({ row: 49, col: 49 })
    expect(minimapPixelToCell(-10, -10, 50, 50)).toEqual({ row: 0, col: 0 })
  })

  it('cellToWorld returns cell centers', () => {
    expect(cellToWorld(0, 0, 1)).toEqual({ x: 0.5, z: 0.5 })
    expect(cellToWorld(16, 16, 1)).toEqual({ x: 16.5, z: 16.5 })
  })

  it('worldToMinimapPixel scales by mapPx/(gridSize*cellSize)', () => {
    expect(worldToMinimapPixel(16.5, 16.5, 50, 1, 50)).toEqual({ px: 16.5, py: 16.5 })
    expect(worldToMinimapPixel(16.5, 16.5, 50, 1, 150)).toEqual({ px: 49.5, py: 49.5 })
  })

  it('pixel -> cell -> pixel round-trips for a cell center', () => {
    const { px, py } = worldToMinimapPixel(16.5, 16.5, 50, 1, 150)
    expect(minimapPixelToCell(px, py, 150, 50)).toEqual({ row: 16, col: 16 })
  })
})

describe('MinimapLogic — viewport rect', () => {
  it('computes the ground footprint around the orbit target', () => {
    // distance 60, fov 60° → half extent 60*tan(30°) ≈ 34.6410 world units
    const rect = viewportRectPx(
      { targetX: 25, targetZ: 25, distance: 60, fovDeg: 60, aspect: 1 },
      50, 1, 50,
    )
    expect(rect.x).toBeCloseTo(25 - 34.641, 3)
    expect(rect.y).toBeCloseTo(25 - 34.641, 3)
    expect(rect.w).toBeCloseTo(69.282, 3)
    expect(rect.h).toBeCloseTo(69.282, 3)
  })

  it('scales horizontally with the camera aspect ratio', () => {
    const rect = viewportRectPx(
      { targetX: 25, targetZ: 25, distance: 60, fovDeg: 60, aspect: 2 },
      50, 1, 50,
    )
    expect(rect.w).toBeCloseTo(138.564, 3)
    expect(rect.h).toBeCloseTo(69.282, 3)
  })
})

describe('MinimapLogic — entity dot colors', () => {
  it('resource nodes are gold, everything else faction-colored', () => {
    expect(entityDotColor(fakeResource('wood', 1, 1))).toBe(MINIMAP_RESOURCE_COLOR)
    expect(entityDotColor(fakeUnit('player_1', 1, 1))).toBe(MINIMAP_FACTION_COLORS.player_1)
    expect(entityDotColor(fakeBuilding('neutral_ai', 1, 1))).toBe(MINIMAP_FACTION_COLORS.neutral_ai)
  })
})

describe('MinimapLogic — drawMinimapFrame', () => {
  // Synthetic 2×2 map: 1 world unit = 1 minimap pixel (mapPx=2, grid=2, cell=1)
  const grid2: TerrainCell[][] = [
    [cell('grass'), cell('water')],
    [cell('mountain'), cell('grass')],
  ]
  const view: MinimapView = { targetX: 1, targetZ: 1, distance: 2, fovDeg: 60, aspect: 1 }

  it('paints one cell-sized rect per terrain cell with the palette color', () => {
    const { ctx, fills } = makeRecCtx()
    drawMinimapFrame(ctx, {
      getCell: (r, c) => grid2[r]?.[c] ?? null,
      entities: [],
      view,
      gridSize: 2,
      cellSize: 1,
      mapPx: 2,
    })
    expect(fills).toEqual([
      { style: '#2E8B57', x: 0, y: 0, w: 1, h: 1 },
      { style: '#3A6EA5', x: 1, y: 0, w: 1, h: 1 },
      { style: '#8A8A8A', x: 0, y: 1, w: 1, h: 1 },
      { style: '#2E8B57', x: 1, y: 1, w: 1, h: 1 },
    ])
  })

  it('draws faction dots (1px units/resources, 2px buildings) at floored pixel positions', () => {
    const { ctx, fills, strokes } = makeRecCtx()
    const entities: BaseEntity[] = [
      fakeUnit('player_1', 1.5, 0.5),   // px (1.5, 0.5) → floor (1, 0)
      fakeResource('gold', 0.5, 1.5),   // px (0.5, 1.5) → floor (0, 1)
      fakeBuilding('player_1', 0.5, 0.5), // px (0.5, 0.5) → 2×2 at (0, 0)
    ]
    drawMinimapFrame(ctx, {
      getCell: (r, c) => grid2[r]?.[c] ?? null,
      entities,
      view,
      gridSize: 2,
      cellSize: 1,
      mapPx: 2,
    })
    // 4 terrain + 3 entity dots
    expect(fills).toHaveLength(7)
    expect(fills).toContainEqual({ style: MINIMAP_FACTION_COLORS.player_1, x: 1, y: 0, w: 1, h: 1 })
    expect(fills).toContainEqual({ style: MINIMAP_RESOURCE_COLOR, x: 0, y: 1, w: 1, h: 1 })
    expect(fills).toContainEqual({ style: MINIMAP_FACTION_COLORS.player_1, x: 0, y: 0, w: 2, h: 2 })
    // Viewport rectangle stroked exactly once, on top
    expect(strokes).toHaveLength(1)
    // distance 2, fov 60° → half extent 2*tan(30°) ≈ 1.1547 world units,
    // scale = mapPx/(gridSize*cellSize) = 1 here.
    const half = view.distance * Math.tan(((view.fovDeg / 2) * Math.PI) / 180)
    expect(strokes[0].x).toBeCloseTo(1 - half, 4)
    expect(strokes[0].w).toBeCloseTo(2 * half, 4)
  })

  it('skips null cells (out-of-grid) without throwing', () => {
    const { ctx, fills } = makeRecCtx()
    drawMinimapFrame(ctx, {
      getCell: () => null,
      entities: [],
      view,
      gridSize: 2,
      cellSize: 1,
      mapPx: 2,
    })
    expect(fills).toHaveLength(0)
  })
})