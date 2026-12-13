/**
 * #35: Shared store foundation — the full GameState contract, store options,
 * slice dependency handles and the small pure helpers every slice needs.
 *
 * The gameplay state itself lives in the slices under ./slices/ (entity,
 * command, economy, settings, build, match, simulation); this file is the
 * single source of truth for their combined type, so the public store shape
 * (`ReturnType<typeof createGameStore>`) is unchanged for every consumer.
 */
import type { StoreApi } from 'zustand'
import type {
  BaseEntity,
  Building,
  Vector3,
  Inventory,
  FactionValue,
  BuildingTypeValue,
  Resources,
  UnitSelection,
  TurnState,
  PhaseConfig,
  PathfindingGrid,
  Unit,
  Projectile,
} from '../types'
import type { FlashMap } from '../systems/HitFeedback'
import type { VisibilityTracker } from '../systems/VisibilitySystem'
import type { AStarPathfinder } from '../systems/AStarPathfinder'
import type { GatheringSystem } from '../systems/GatheringSystem'
import type { SoundSystem } from '../systems/SoundSystem'
import type { PlacementSystem } from '../systems/PlacementSystem'
import type { CombatSystem } from '../systems/CombatSystem'
import type { WinConditionSystem, WinResult } from '../systems/WinConditionSystem'
import type { AISystem, Difficulty } from '../systems/AISystem'
import type { TerrainGenerator } from '../systems/TerrainGenerator'
import type { TechTreeSystem, TechPath, TechUiView } from '../systems/TechTreeSystem'
import type {
  SettingsSystem,
  BindableAction,
  GraphicsSettings,
  AccessibilitySettings,
} from '../systems/SettingsSystem'
import type { MatchLogSystem } from '../systems/MatchLogSystem'
import type { CommandTarget } from '../systems/CommandSystem'
import type { PlacementReason } from '../systems/BuildMenuLogic'

/** Default inventory template */
export const defaultInventory = (): Inventory => ({ wood: 0, gold: 0 })

/** #11: build-menu hotkey action -> building type */
export const BUILD_ACTION_TYPES: Record<string, BuildingTypeValue> = {
  build_barracks: 'barracks',
  build_mill: 'mill',
  build_bow_caserne: 'bow_caserne',
  build_watchtower: 'watchtower',
  build_fortress: 'fortress',
  build_mine_fortress: 'mine_fortress',
}

// ---- Constants ---------------------------------------------------

export const MAX_INVENTORY_CAPACITY = 20  // total items before returning home
export const MOVE_SPEED = 10              // world units per second
export const GATHER_RADIUS = 2            // distance threshold considered "at node"
export const DEFAULT_NODE_AMOUNT = 100    // #46: starting reserves of a fresh resource node

// ---- Helper ------------------------------------------------------

let nextEntityIndex = 0
export function uid(): string { return `entity_${++nextEntityIndex}_${Date.now().toString(36)}` }

/** Find a home base (town center preferred) for a faction */
export function findBaseFor(faction: FactionValue, entities: Map<string, BaseEntity>): Building | null {
  // #64: sites don't function as a base — a finished building is always
  // preferred; a site is only a last resort so workers still have a
  // deposit target while an expansion TC is rising.
  let anyDone: Building | null = null
  let anySite: Building | null = null
  for (const e of entities.values()) {
    if (e.type !== 'building' || e.faction !== faction) continue
    const b = e as Building
    if (b.buildingType === 'towncenter' && b.state !== 'site') return b
    if (b.state === 'site') anySite = anySite ?? b
    else anyDone = anyDone ?? b
  }
  return anyDone ?? anySite
}

/** Nearest passable cell adjacent to a (blocked) building cell */
export function nearestPassableCell(pf: AStarPathfinder, pos: Vector3): Vector3 | null {
  const cell = pf.toGrid(pos)
  if (!cell) return null
  const [row, col] = cell
  for (const [r, c] of [[row + 1, col], [row - 1, col], [row, col + 1], [row, col - 1]]) {
    if (r < 0 || c < 0 || r >= pf.grid.length || c >= pf.grid[0].length) continue
    if (!pf.grid[r][c]) continue
    return { x: c * pf.cellSize + pf.cellSize / 2, y: 0, z: r * pf.cellSize + pf.cellSize / 2 }
  }
  return null
}

// ============================================================
// GAME STORE — Zustand persisting gameplay state
// ============================================================

export interface GameState {
  /** All entities keyed by id */
  entitiesById: Map<string, BaseEntity>

  /** #36: bumped on every entity add/remove. entitiesById is mutated in
   *  place (stable reference), so the render layers subscribe to this
   *  counter to learn about roster changes. */
  entityVersion: number

  /** Player resources (wood / gold counters shown on HUD) */
  playerResources: Resources

  /** #75: AI-owned resource pools (faction → balance). The player keeps
   *  playerResources; every non-player faction the AI acts for accumulates
   *  here (lazily on first credit). Funds AI production, receives symmetric
   *  cancel refunds and feeds the #16 resource tiebreak. */
  aiResources: Partial<Record<FactionValue, Resources>>

  /** Accumulated game time in seconds since match start (#16 time limit). */
  matchElapsedSeconds: number

  /** #71: match time limit in game seconds — published by startMatch()/
   *  resetMatch() from the WinConditionSystem (main-menu choice or harness
   *  StoreOptions); consumed by the HUD clock. undefined = no limit. */
  timeLimitSeconds: number | undefined

  /** #28: entityId -> hit-flash expiry in sim seconds; pruned every tick. */
  unitFlashes: FlashMap

  /** #47: in-flight projectiles — damage lands after the flight time. */
  projectiles: Projectile[]

  /** #80: per-faction visible cell keys ("col_row") — published by the
   *  incremental VisibilityTracker; consumed by the render layers, the fog
   *  overlay and the minimap (never dead state — cf. the #27(b) guard). */
  visibilitySets: Map<FactionValue, ReadonlySet<string>>

  /** #80: bumped only when a visibility set actually changes (roster-like
   *  cadence) — the render layers subscribe to it instead of per-tick. */
  visibilityVersion: number

  /** Currently selected unit ids */
  selection: UnitSelection

  /** Turn tracking */
  turnState: TurnState

  /** Phase gate */
  phaseConfig: PhaseConfig

  /** Pathfinding grid config + obstacles */
  pathGrid: PathfindingGrid
  terrain: TerrainGenerator
  tech: TechTreeSystem
  /** Reactive plain-object mirror of tech state for UI (progress bar) */
  techUi: TechUiView
  sound: SoundSystem

  /* ===== MUTATORS (actions) ====================================== */

  addUnit: (opts?: Partial<Unit>) => string
  addBuilding: (opts: { buildingType: BuildingTypeValue; position: Vector3; faction?: FactionValue; instant?: boolean }) => string | null
  addResourceNode: (opts: { position: Vector3; resourceType: 'gold' | 'wood'; amount?: number }) => string
  removeUnit: (id: string) => void
  updatePosition: (unitId: string, pos: Vector3) => void
  setTarget: (unitId: string, target: Vector3 | null) => void
  moveUnit: (unitId: string, target: Vector3, targetNodeId?: string) => void
  clearTargets: () => void
  attackUnit: (unitId: string, targetId: string) => boolean
  /** #8: apply a right-click smart command to the current selection.
   *  Returns the number of units that received an order. */
  rightClickCommand: (target: CommandTarget) => number
  evaluateWin: () => WinResult
  takeDamage: (id: string, amount: number) => boolean   // returns dead?
  heal: (id: string, amount: number) => void

  gatherGold: (amount: number) => void
  gatherWood: (amount: number) => void
  /** #75: credit resources to the pool `faction` spends from (player_1 →
   *  playerResources, AI factions → aiResources). Used by gatherer
   *  deposits (any faction) and the match-starting grants. */
  creditFaction: (faction: FactionValue, wood: number, gold: number) => void
  /** #75: check-and-deduct a unit cost for `faction` (mirrors
   *  queueProduction's checks); false = unaffordable, nothing deducted. */
  payForFaction: (faction: FactionValue, unitTypeId: string, buildingType?: BuildingTypeValue) => boolean
  queueProduction: (buildingId: string, unitTypeId: string, buildTimeSeconds?: number) => boolean
  /** #10: set/replace the rally point of a building */
  setRallyPoint: (buildingId: string, position: Vector3) => void
  /** #10: enter/leave rally-placement mode for a building */
  setRallyMode: (buildingId: string | null) => void
  /** #10: cancel a queue item; partial refund for the player's buildings */
  cancelQueueItem: (buildingId: string, index: number) => boolean
  spendGold: (amount: number) => boolean
  spendWood: (amount: number) => boolean
  /** Start researching the next tier of a path; reserves the cost now (#2) */
  startResearch: (path: TechPath) => boolean

  selectUnits: (ids: string[], additive?: boolean) => void
  selectUnitsInArea: (center: { x: number; z: number }, radius: number, additive?: boolean, faction?: FactionValue) => string[]
  selectBuilding: (id: string) => void
  deselectAll: () => void

  pathfinder: AStarPathfinder

  /* ===== SETTINGS ================================================ */

  settings: SettingsSystem
  matchLog: MatchLogSystem
  settingsOpen: boolean
  /** #18: Visibility of the match-log panel (toggled from the game-over banner). */
  matchLogOpen: boolean
  setGraphics: (patch: Partial<GraphicsSettings>) => void
  setAccessibility: (patch: Partial<AccessibilitySettings>) => void
  setKeybinding: (action: BindableAction, key: string) => void
  setSound: (patch: Partial<{ muted: boolean; volume: number }>) => void
  resetSettings: () => void
  saveSettings: () => void
  toggleSettings: () => void
  /** #18: Restart the match — re-seeds a fresh world; settings and map are kept. */
  resetMatch: () => void
  /** #19: Start a fresh match from the main menu — optional difficulty
   *  (rebuilds the default AI roster), terrain seed (regenerates the map),
   *  map size in cells (#79: 64/96/128 presets; resizes terrain AND
   *  pathfinder grid) and time limit in game seconds (#71: null = off,
   *  undefined = keep the store-configured limit). */
  startMatch: (opts?: { difficulty?: Difficulty; seed?: number; mapSize?: number; timeLimitSeconds?: number | null }) => void
  /** #19: Active AI roster — exposed so tests/UI can read the difficulty. */
  aiSystems: AISystem[]
  /** #19: Chosen difficulty — mirror of aiSystems[0].difficulty. */
  aiDifficulty: Difficulty
  toggleMatchLog: () => void
  handleKey: (pressedKey: string, mods?: { ctrl?: boolean }) => BindableAction | null
  /** #11: control groups — Ctrl+digit assigns, digit recalls (+ camera jump) */
  controlGroups: Record<number, string[]>
  assignControlGroup: (n: number) => void
  recallControlGroup: (n: number) => string[]
  /** #11: select the player's town center and jump the camera to it */
  gotoBase: () => void
  /** #11: one-shot camera focus target consumed by OrbitCameraControl */
  cameraFocus: { x: number; z: number } | null
  setCameraFocus: (pos: { x: number; z: number }) => void
  clearCameraFocus: () => void
  /** #11: queue the nth producible unit of the selected building */
  spawnSelected: (index: number) => string | null

  /* ===== BUILD MENU ================================================ */

  buildMode: BuildingTypeValue | null
  /** #10: rally points per building — spawned units head here */
  rallyPoints: Record<string, Vector3>
  /** #10: building whose rally point the next ground click will set */
  rallyMode: string | null
  setBuildMode: (type: BuildingTypeValue | null) => void
  placeBuilding: (type: BuildingTypeValue, position: Vector3) => string | null
  /** #64: cancel a player construction site; refunds half the build cost */
  cancelConstruction: (buildingId: string) => boolean
  /** #21: build ghost — hovered cell + validity verdict (null = no ghost) */
  buildGhost: { cell: Vector3; ok: boolean; reason: PlacementReason | null } | null
  /** #21: last rejected placement attempt — drives the red flash */
  lastPlacementReject: { cell: Vector3; at: number } | null
  /** #21: hover tracking; snaps to the cell centre, no-op without build mode */
  updateBuildGhost: (position: Vector3) => void
  clearBuildGhost: () => void

  tickTurn: () => void          // called every game-tick (~60fps or 1s)
}

/** Optional store configuration (#41): terrain seed + custom AI roster. */
export interface StoreOptions {
  terrainSeed?: number
  /** #79: initial map size in cells (default 50 — the historical size the
   *  test suite and sim harness are calibrated against; the main menu
   *  offers the 64/96/128 presets via startMatch). */
  mapSize?: number
  /** Replace the default single normal AI (e.g. two bots for balancing sims). */
  aiSystems?: AISystem[]
  /** Optional match time limit in game seconds (#16); unset = no limit. */
  timeLimitSeconds?: number
  /** #19: Boot into the 'menu' phase (the app does; unit tests and the sim
   *  harness keep the instant 'playing' start). */
  startInMenu?: boolean
}

/**
 * #35: Per-store system instances. Created inside createGameStore (each store
 * gets its own — tests rely on isolation) and handed to every slice creator.
 */
export interface SliceDeps {
  basePathfinder: AStarPathfinder
  gatheringSystem: GatheringSystem
  placementSystem: PlacementSystem
  combatSystem: CombatSystem
  winConditionSystem: WinConditionSystem
  techSystem: TechTreeSystem
  soundSystem: SoundSystem
  settingsSystem: SettingsSystem
  matchLogSystem: MatchLogSystem
  /** #80: incremental fog-of-war visibility tracker (per store instance). */
  visibilityTracker: VisibilityTracker
  /** True when the caller supplied a custom AI roster (sim harness) — startMatch never replaces it (#19). */
  hasCustomAi: boolean
  /** Mirror of StoreOptions.startInMenu (#19 menu phase gate). */
  startInMenu: boolean
}

/**
 * #35: Mutable world handles. `terrain` and the AI roster can be swapped by
 * startMatch(); the handles keep every slice (and tickTurn) reading the same
 * instance the store publishes.
 */
export interface WorldHandles {
  terrain: TerrainGenerator
  aiSystems: AISystem[]
}

/**
 * #35: A slice creator — (set, get) => slice part. Deliberately a plain
 * function type: zustand's StateCreator demands the store API as a third
 * argument, which does not exist yet while the composition root builds it.
 */
export type SliceCreator<Slice> = (
  set: StoreApi<GameState>['setState'],
  get: StoreApi<GameState>['getState'],
) => Slice
