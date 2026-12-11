// ============================================================
// Three.js RTS Game — Minimap (#22)
// Canvas-2D overview fixed to the bottom-right corner: terrain
// palette, faction-coloured entity dots and the camera viewport
// rectangle. Click/drag re-centres the orbit target through the
// store's one-shot `cameraFocus` (consumed by OrbitCameraControl).
// Plain DOM sibling of the WebGL canvas (like HUDOverlaySimple);
// redraws at ~10 Hz from the camera viewport tracker.
// ============================================================

import * as React from 'react'
import { gameStore } from '../store/gameStore'
import { cameraViewport } from '../systems/CameraViewportTracker'
import {
  drawMinimapFrame,
  minimapPixelToCell,
  cellToWorld,
  type MinimapView,
  type MinimapDrawContext,
} from '../systems/MinimapLogic'
import { isEntityRendered } from '../systems/VisibilitySystem'

const MINIMAP_CSS_PX = 150
const DRAW_INTERVAL_MS = 100 // ~10 Hz

export const Minimap: React.FC = () => {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const dragging = React.useRef(false)
  // Terrain is per-match (re-seeded on new match) — re-run the draw
  // loop wiring when it changes. Entities are polled inside the loop.
  const terrain = gameStore((s) => s.terrain)

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx2d = canvas.getContext('2d')
    if (!ctx2d) return
    // Adapter: the real context's fillStyle/strokeStyle are
    // `string | CanvasGradient | CanvasPattern`; the draw logic only
    // needs the string surface (see MinimapDrawContext).
    const ctx: MinimapDrawContext = {
      get fillStyle() { return ctx2d.fillStyle as string },
      set fillStyle(v) { ctx2d.fillStyle = v },
      fillRect: (x, y, w, h) => ctx2d.fillRect(x, y, w, h),
      get strokeStyle() { return ctx2d.strokeStyle as string },
      set strokeStyle(v) { ctx2d.strokeStyle = v },
      strokeRect: (x, y, w, h) => ctx2d.strokeRect(x, y, w, h),
    }

    const draw = () => {
      const state = gameStore.getState()
      const view: MinimapView = {
        targetX: cameraViewport.targetX,
        targetZ: cameraViewport.targetZ,
        distance: cameraViewport.distance,
        fovDeg: cameraViewport.fovDeg,
        aspect: cameraViewport.aspect,
      }
      drawMinimapFrame(ctx, {
        getCell: (r, c) => state.terrain.cellAt(r, c),
        entities: [...state.entitiesById.values()],
        view,
        gridSize: state.terrain.gridSize,
        cellSize: state.terrain.cellSize,
        mapPx: state.terrain.gridSize,
        // #80: fog of war — enemy dots outside player vision are skipped.
        // Terrain and resource nodes stay drawn (classic RTS convention).
        isVisibleEntity: (e) =>
          e.type === 'resource_node' ||
          isEntityRendered(
            state.settings.settings.graphics.fogOfWar,
            state.visibilitySets.get('player_1'),
            e,
          ),
      })
    }

    draw()
    const timer = window.setInterval(draw, DRAW_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [terrain])

  const focusFromEvent = React.useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const { gridSize, cellSize } = gameStore.getState().terrain
    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const px = ((e.clientX - rect.left) / rect.width) * gridSize
    const py = ((e.clientY - rect.top) / rect.height) * gridSize
    const { row, col } = minimapPixelToCell(px, py, gridSize, gridSize)
    const world = cellToWorld(row, col, cellSize)
    gameStore.getState().setCameraFocus(world)
  }, [])

  return (
    <canvas
      ref={canvasRef}
      data-testid="rts-minimap"
      aria-label="Minimap — click to move the camera"
      width={terrain.gridSize}
      height={terrain.gridSize}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        dragging.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        focusFromEvent(e)
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return
        e.preventDefault()
        focusFromEvent(e)
      }}
      onPointerUp={(e) => {
        dragging.current = false
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
      }}
      onPointerCancel={() => {
        dragging.current = false
      }}
      style={{
        position: 'fixed',
        right: 16,
        bottom: 16,
        width: MINIMAP_CSS_PX,
        height: MINIMAP_CSS_PX,
        imageRendering: 'pixelated',
        border: '1px solid rgba(255, 255, 255, 0.25)',
        borderRadius: 4,
        background: '#0f0f19',
        zIndex: 110,
        cursor: 'crosshair',
        touchAction: 'none',
      }}
    />
  )
}

export default Minimap