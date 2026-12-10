import React from 'react';
import ReactDOM from 'react-dom/client';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { gameStore } from './store/gameStore';
import { UnitEntity } from './components/UnitEntity';
import { BoxSelectController, BoxSelectOverlay, consumeClickSuppression } from './components/BoxSelect';
import { SelectionRing } from './components/SelectionRing';
import { BuildingEntity } from './components/BuildingEntity';
import { ResourceNode } from './components/ResourceNode';
import { HUDOverlaySimple, GameOverBanner } from './components/HUDOverlay';
import { Minimap } from './components/Minimap';
import { MainMenu } from './components/MainMenu';
import { HPBar } from './components/HPBar';
import { TerrainTiles } from './components/TerrainTiles';
import { GridMap } from './components/GameWorld';
import { SpawnPanel } from './components/SpawnPanel';
import { GhostPreview } from './components/GhostPreview';
import { Tooltip } from './components/Tooltip';
import { SettingsPanel } from './components/SettingsPanel';
import { BuildMenu } from './components/BuildMenu';
import { TechPanel } from './components/TechPanel';
import { ProgressBar } from './components/ProgressBar';
import { MatchLogPanel } from './components/MatchLogPanel';
import { OrbitCameraControl } from './components/OrbitCameraControl';
import { factionColorSet, paletteFromColorblind } from './systems/FactionColors';
import { flashIntensity, deathFadeProgress } from './systems/HitFeedback';
import { effectiveGraphics } from './systems/SettingsSystem';
import './index.css';
import type { Building, Unit, ResourceNode as ResourceNodeEntity } from './types';

// ============================================================
// Game loop: drive tickTurn on rAF, re-render on store change
// ============================================================
function useStoreState() {
  const [, force] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => {
    const unsub = gameStore.subscribe(force)
    return unsub
  }, [])
  return gameStore.getState()
}

const Scene: React.FC = () => {
  const state = useStoreState()
  const [hoveredId, setHoveredId] = React.useState<string | null>(null)
  // #24: faction colours — the colourblind toggle recolours units,
  // building base plates and selection rings in one go.
  const palette = paletteFromColorblind(state.settings.settings.accessibility.colorblindPalette)

  // Sun target at the map centre so the shadow camera frames the
  // whole 50×50 board instead of the world origin.
  const sunTarget = React.useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(25, 0, 25)
    return o
  }, [])

  // #36: partition entities in a single pass. entitiesById is mutated
  // in place, so this runs on every tick-driven re-render; the old
  // `[...values()].filter()` ×3 allocated three intermediate arrays per
  // frame (3N copies + 3 spreads). One iteration cuts that to zero
  // intermediate allocations and a third of the traversal.
  const units: Unit[] = []
  const buildings: Building[] = []
  const resources: ResourceNodeEntity[] = []
  for (const e of state.entitiesById.values()) {
    if (e.type === 'unit') units.push(e as Unit)
    else if (e.type === 'building') buildings.push(e as Building)
    else if (e.type === 'resource_node') resources.push(e as ResourceNodeEntity)
  }

  const hovered = hoveredId ? state.entitiesById.get(hoveredId) ?? null : null

  return (
    <>
      {/* Lighting: PBR (meshStandardMaterial) renders pure black without
          lights — hemisphere ambient + warm directional sun with shadows. */}
      <hemisphereLight args={['#cfe0ff', '#26332a', 0.55]} />
      <directionalLight
        position={[65, 85, 65]}
        intensity={2.0}
        color="#fff1d6"
        castShadow
        target={sunTarget}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-45}
        shadow-camera-right={45}
        shadow-camera-top={45}
        shadow-camera-bottom={-45}
        shadow-camera-near={20}
        shadow-camera-far={220}
        shadow-bias={-0.0004}
      />
      <primitive object={sunTarget} />
      {/* Sky + subtle depth fog so the board doesn't float on the page */}
      <color attach="background" args={['#16233a']} />
      <fog attach="fog" args={['#16233a', 90, 200]} />
      <TerrainTiles terrain={state.terrain} />
      {state.settings.settings.graphics.showGrid && <GridMap />}
      {/* Area selection: click ground selects units within radius.
          Centered on the map (world spans 0..50) — an origin-centered plane
          would only cover half the map and swallow clicks on the far side. */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[25, 0.01, 25]}
        onClick={(e) => {
          e.stopPropagation()
          // #9: a drag-release must not re-run click selection — the box
          // selection already applied on pointerup.
          if (consumeClickSuppression()) return
          const store = gameStore.getState()
          // #10: rally mode — the next ground click sets the rally point
          // of the building entered into rally mode.
          if (store.rallyMode) {
            store.setRallyPoint(store.rallyMode, { x: e.point.x, y: 0, z: e.point.z })
            store.setRallyMode(null)
            return
          }
          if (store.buildMode) {
            const id = store.placeBuilding(store.buildMode, { x: e.point.x, y: 0, z: e.point.z })
            // #21: keep build mode armed on rejection — the red ghost + flash
            // are the feedback; disarming only happens on success.
            if (id !== null) store.setBuildMode(null)
            return
          }
          store.selectUnitsInArea({ x: e.point.x, z: e.point.z }, 4, e.nativeEvent.shiftKey, 'player_1')
        }}
        onContextMenu={(e) => {
          // #8: right-click = smart command on the ground; cancels build mode.
          e.stopPropagation()
          const store = gameStore.getState()
          if (store.buildMode) {
            store.setBuildMode(null)
            return
          }
          // #10: right-click also cancels rally placement.
          if (store.rallyMode) {
            store.setRallyMode(null)
            return
          }
          store.rightClickCommand({ kind: 'ground', position: { x: e.point.x, z: e.point.z } })
        }}
        onPointerMove={(e) => {
          // #21: build ghost follows the hovered cell while build mode is armed.
          const store = gameStore.getState()
          if (store.buildMode) store.updateBuildGhost(e.point)
        }}
        onPointerLeave={() => gameStore.getState().clearBuildGhost()}
      >
        <planeGeometry args={[50, 50]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {units.map((u) => (
        <React.Fragment key={u.id}>
          <UnitEntity unitType={u.unitType} color={factionColorSet(u.faction, palette).unit} position={[u.position.x, 0, u.position.z]}
            flashIntensity={flashIntensity(state.unitFlashes, u.id, state.matchElapsedSeconds)}
            fadeProgress={u.dying ? deathFadeProgress(u.dyingAt, state.matchElapsedSeconds) : 0}
            onHover={(h) => setHoveredId(h ? u.id : null)} onClick={(e) => {
            // #9: swallow the click that follows a box-select drag release.
            if (consumeClickSuppression()) return
            // #7: precise click selection; shift-click adds. Enemy units
            // cannot be selected (no commanding the enemy army).
            if (u.faction !== 'player_1') return
            gameStore.getState().selectUnits([u.id], e.nativeEvent.shiftKey)
          }} onContextMenu={() => {
            // #8: right-click on a unit — enemies are attacked by combat
            // units, friends/neighbors are moved (resolveOrders decides).
            gameStore.getState().rightClickCommand({ kind: 'entity', id: u.id })
          }} />
          {state.selection.selectedUnitIds.includes(u.id) && (
            <SelectionRing position={[u.position.x, 0, u.position.z]} color={factionColorSet(u.faction, palette).ring} />
          )}
          {state.settings.settings.graphics.showHPBars && <HPBar position={[u.position.x, 0, u.position.z]} hp={u.hp} maxHp={u.maxHp} lift={1.1} />}
          {u.action === 'gathering' && <ProgressBar position={[u.position.x, 0, u.position.z]} unit={u} lift={1.4} />}
        </React.Fragment>
      ))}
      {buildings.map((b) => (
        <React.Fragment key={b.id}>
          <BuildingEntity
            buildingType={b.buildingType}
            position={[b.position.x, 0, b.position.z]}
            selected={state.selection.selectedBuildingId === b.id}
            baseColor={factionColorSet(b.faction, palette).building}
            onClick={() => gameStore.getState().selectBuilding(b.id)}
            onContextMenu={() => gameStore.getState().rightClickCommand({ kind: 'entity', id: b.id })}
            onHover={(h) => setHoveredId(h ? b.id : null)}
          />
          {state.settings.settings.graphics.showHPBars && <HPBar position={[b.position.x, 1, b.position.z]} hp={b.hp} maxHp={b.maxHp} lift={2.2} />}
          {/* #10: rally point marker of the selected building */}
          {state.selection.selectedBuildingId === b.id && state.rallyPoints[b.id] && (
            <SelectionRing
              position={[state.rallyPoints[b.id].x, 0, state.rallyPoints[b.id].z]}
              color={factionColorSet('player_1', palette).ring}
            />
          )}
        </React.Fragment>
      ))}
      {resources.map((r) => (
        <ResourceNode key={r.id} position={[r.position.x, 0, r.position.z]} resourceType={r.resourceType} onHover={(h) => setHoveredId(h ? r.id : null)} onContextMenu={() => gameStore.getState().rightClickCommand({ kind: 'entity', id: r.id })} />
      ))}

      {hovered && <Tooltip entity={hovered} />}

      {/* #21: build ghost preview — only renders while build mode is armed */}
      <GhostPreview />

      <SpawnPanel building={state.selection.selectedBuildingId ? (state.entitiesById.get(state.selection.selectedBuildingId) as Building | undefined) ?? null : null} />
    </>
  )
}

// ============================================================
// Test bridge: exposes the store and a world->screen projector on
// window.__rts so E2E tests (Playwright) can assert state and click
// precise 3D positions. #38: mounted only under import.meta.env.DEV,
// so the production bundle never exposes the cheat surface.
// ============================================================
interface RtsDebugBridge {
  store: typeof gameStore
  project: (x: number, y: number, z: number) => { x: number; y: number }
  /** Current OrbitControls target (#22 minimap click tests). */
  getCameraTarget: () => { x: number; z: number } | null
}

const TestBridge: React.FC = () => {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  // drei's `makeDefault` on OrbitControls publishes the instance here.
  const controls = useThree((s) => s.controls) as { target?: { x: number; z: number } } | null
  React.useEffect(() => {
    const w = window as Window & { __rts?: RtsDebugBridge }
    w.__rts = {
      store: gameStore,
      project: (x: number, y: number, z: number) => {
        const v = new THREE.Vector3(x, y, z).project(camera)
        return { x: (v.x * 0.5 + 0.5) * size.width, y: (-v.y * 0.5 + 0.5) * size.height }
      },
      getCameraTarget: () =>
        controls?.target ? { x: controls.target.x, z: controls.target.z } : null,
    }
    return () => { delete w.__rts }
  }, [camera, size, controls])
  return null
}

// ============================================================
// WebGL availability: graceful fallback instead of a white screen
// ============================================================

/** One-shot WebGL support probe. Browsers without a working WebGL context
 *  (disabled GPU, blocklisted drivers) would otherwise crash the Three.js
 *  renderer and leave a blank page. */
const WEBGL_SUPPORTED = (() => {
  try {
    const probe = document.createElement('canvas')
    return Boolean(probe.getContext('webgl2') ?? probe.getContext('webgl'))
  } catch {
    return false
  }
})()

/** Shown instead of the game when WebGL is unavailable or the renderer
 *  fails to initialise. */
const WebGLOffFallback: React.FC = () => (
  <div
    data-testid="webgl-fallback"
    style={{
      width: '100vw',
      height: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: '#1a1d23',
      color: '#e8e8e8',
      fontFamily: 'system-ui, sans-serif',
      padding: 24,
      boxSizing: 'border-box',
    }}
  >
    <div style={{ maxWidth: 540, lineHeight: 1.6 }}>
      <h1 style={{ fontSize: 22, marginTop: 0 }}>WebGL is not available</h1>
      <p>Your browser could not create a WebGL context, so the 3D game world cannot be displayed.</p>
      <ul style={{ paddingLeft: 20 }}>
        <li>
          Enable hardware acceleration: Chrome/Brave → Settings → System → “Use graphics
          acceleration when available”, then restart the browser.
        </li>
        <li>
          Check <code>chrome://gpu</code> (Brave: <code>brave://gpu</code>) for blocked or
          disabled features.
        </li>
        <li>Update your graphics driver, or try a different browser (Firefox, Edge).</li>
      </ul>
    </div>
  </div>
)

/** Catches renderer-creation errors that slip past the probe (late context
 *  creation failure, lost GPU context) and shows the fallback instead of
 *  crashing the whole React tree. */
class CanvasErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('[rts] WebGL renderer failed to initialise:', error)
  }
  render() {
    return this.state.failed ? <WebGLOffFallback /> : this.props.children
  }
}

const App: React.FC = () => {
  const state = useStoreState()
  const settings = state.settings.settings
  // #37: quality preset + explicit toggles -> effective render flags
  // (dpr is preset-driven; shadows/antialias are tier-capped by quality).
  const eff = effectiveGraphics(settings.graphics)

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // First genuine user gesture unlocks WebAudio (Chrome autoplay policy).
      gameStore.getState().sound.unlock()
      // Don't hijack keystrokes while typing into text-entry controls.
      // Checkboxes/sliders/selects don't consume printable keys, so
      // keybindings must keep working while they hold focus.
      const target = e.target as HTMLElement | null
      if (target) {
        const tag = target.tagName
        const inputType = tag === 'INPUT' ? (target as HTMLInputElement).type : ''
        const isTextEntry =
          tag === 'TEXTAREA' ||
          target.isContentEditable ||
          (tag === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit', 'color', 'file'].includes(inputType))
        if (isTextEntry) return
      }
      const action = gameStore.getState().handleKey(e.key, { ctrl: e.ctrlKey })
      // #11: Ctrl+1..9 would switch browser tabs — swallow handled keys.
      if (action) e.preventDefault()
    }
    const onPointer = () => gameStore.getState().sound.unlock()
    // #8: right-click is a game command — never show the browser menu.
    const onContextMenu = (e: MouseEvent) => e.preventDefault()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointer, { once: true })
    window.addEventListener('contextmenu', onContextMenu)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('contextmenu', onContextMenu)
    }
  }, [])

  if (!WEBGL_SUPPORTED) return <WebGLOffFallback />

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <CanvasErrorBoundary>
        {/* #30: start centred on the 50×50 map — OrbitCameraControl sets the
            orbit target to (25,0,25) on mount; this offset (15,30,15) keeps
            the old isometric angle while framing the map centre. */}
        <Canvas data-testid="rts-canvas" camera={{ position: [40, 30, 40], fov: 60 }} dpr={eff.dpr} shadows={eff.shadows} gl={{ antialias: eff.antialias }}>
          <Scene />
          <OrbitCameraControl />
          {/* #38: dev-only — production builds must not expose window.__rts */}
          {import.meta.env.DEV && <TestBridge />}
          <BoxSelectController />
        </Canvas>
      </CanvasErrorBoundary>
      <SettingsPanel />
      <BuildMenu />
      <TechPanel />
      <MatchLogPanel />
      {state.phaseConfig.phase === 'gameover' && (
        <GameOverBanner winner={state.phaseConfig.winner ?? null} reason={state.phaseConfig.reason ?? null} />
      )}
      <BoxSelectOverlay />
      <HUDOverlaySimple wood={state.playerResources.wood} gold={state.playerResources.gold} />
      <Minimap />
      {state.phaseConfig.phase === 'menu' && <MainMenu />}
    </div>
  )
}

// Drive the game loop
let raf = 0
const loop = () => {
  gameStore.getState().tickTurn()
  raf = requestAnimationFrame(loop)
}
raf = requestAnimationFrame(loop)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

// Cleanup on unload
window.addEventListener('beforeunload', () => cancelAnimationFrame(raf))
