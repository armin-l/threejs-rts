import { create } from 'zustand'
import type {
  BaseEntity,
  Unit,
  Building,
  Vector3,
  Inventory,
  ProductionItem,
  FactionValue,
  BuildingTypeValue,
  ResourceNode,
  Resources,
  UnitSelection,
  TurnState,
  PhaseConfig,
  PathfindingGrid,
} from '../types'
import { AStarPathfinder } from '../systems/AStarPathfinder'
import { GatheringSystem } from '../systems/GatheringSystem'
import { SoundSystem } from '../systems/SoundSystem'
import { PlacementSystem } from '../systems/PlacementSystem'
import { CombatSystem } from '../systems/CombatSystem'
import { WinConditionSystem, type WinResult } from '../systems/WinConditionSystem'
import { advanceUnit } from '../systems/MovementSystem'
import { AISystem, type Difficulty } from '../systems/AISystem'
import { TerrainGenerator } from '../systems/TerrainGenerator'
import { TechTreeSystem, techUiSnapshot, type TechPath, type TechUiView } from '../systems/TechTreeSystem'
import { SettingsSystem, resolveBinding, type AccessibilitySettings, type BindableAction, type GraphicsSettings, type StorageLike } from '../systems/SettingsSystem'
import { MatchLogSystem } from '../systems/MatchLogSystem'
import { seedWorld } from './seedWorld'
import { BUILD_COST, BUILDING_HP, canAfford, evaluatePlacement, isBuildable } from '../systems/BuildMenuLogic'
import type { PlacementReason } from '../systems/BuildMenuLogic'
import { resolveOrders, type CommandTarget } from '../systems/CommandSystem'
import { canAffordUnit, canProduce, unitCost, refundForUnit, PRODUCIBLE_UNITS, GATHERER_PREFERRED_NODE } from '../systems/ProductionLogic'
import { startFlash, pruneFlashes, markDying, fadedCorpses, type FlashMap } from '../systems/HitFeedback'

/** Default inventory template */
const defaultInventory = (): Inventory => ({ wood: 0, gold: 0 })

/** #11: build-menu hotkey action -> building type */
const BUILD_ACTION_TYPES: Record<string, BuildingTypeValue> = {
  build_barracks: 'barracks',
  build_mill: 'mill',
  build_bow_caserne: 'bow_caserne',
  build_watchtower: 'watchtower',
  build_fortress: 'fortress',
  build_mine_fortress: 'mine_fortress',
}

// ---- Constants ---------------------------------------------------

const MAX_INVENTORY_CAPACITY = 20  // total items before returning home
const MOVE_SPEED = 10              // world units per second
const GATHER_RADIUS = 2            // distance threshold considered "at node"

// ---- Helper ------------------------------------------------------

let nextEntityIndex = 0
function uid(): string { return `entity_${++nextEntityIndex}_${Date.now().toString(36)}` }

/** Find a home base (town center preferred) for a faction */
function findBaseFor(faction: FactionValue, entities: Map<string, BaseEntity>): Building | null {
  let fallback: Building | null = null
  for (const e of entities.values()) {
    if (e.type !== 'building' || e.faction !== faction) continue
    const b = e as Building
    if (b.buildingType === 'towncenter') return b
    fallback = fallback ?? b
  }
  return fallback
}

/** Nearest passable cell adjacent to a (blocked) building cell */
function nearestPassableCell(pf: AStarPathfinder, pos: Vector3): Vector3 | null {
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

interface GameState {
  /** All entities keyed by id */
  entitiesById: Map<string, BaseEntity>

  /** Player resources (wood / gold counters shown on HUD) */
  playerResources: Resources

  /** Accumulated game time in seconds since match start (#16 time limit). */
  matchElapsedSeconds: number

  /** #28: entityId -> hit-flash expiry in sim seconds; pruned every tick. */
  unitFlashes: FlashMap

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
  addBuilding: (opts: { buildingType: BuildingTypeValue; position: Vector3; faction?: FactionValue }) => string | null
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

  startProduction: (buildingId: string, item: ProductionItem) => void
  pathfinder: AStarPathfinder
  advanceQueueTick: (buildingId: string, dtMs: number) => void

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
   *  (rebuilds the default AI roster) and terrain seed (regenerates the map). */
  startMatch: (opts?: { difficulty?: Difficulty; seed?: number }) => void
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
  /** #21: build ghost — hovered cell + validity verdict (null = no ghost) */
  buildGhost: { cell: Vector3; ok: boolean; reason: PlacementReason | null } | null
  /** #21: last rejected placement attempt — drives the red flash */
  lastPlacementReject: { cell: Vector3; at: number } | null
  /** #21: hover tracking; snaps to the cell centre, no-op without build mode */
  updateBuildGhost: (position: Vector3) => void
  clearBuildGhost: () => void

  tickTurn: () => void          // called every game-tick (~60fps or 1s)
}

/** Initial empty store factory */
/** Optional store configuration (#41): terrain seed + custom AI roster. */
export interface StoreOptions {
  terrainSeed?: number
  /** Replace the default single normal AI (e.g. two bots for balancing sims). */
  aiSystems?: AISystem[]
  /** Optional match time limit in game seconds (#16); unset = no limit. */
  timeLimitSeconds?: number
  /** #19: Boot into the 'menu' phase (the app does; unit tests and the sim
   *  harness keep the instant 'playing' start). */
  startInMenu?: boolean
}

export function createGameStore(storage?: StorageLike, options?: StoreOptions) {
  const basePathfinder = new AStarPathfinder({ gridSize: 50, cellSize: 1 })
  let terrain = new TerrainGenerator(50, 1, options?.terrainSeed ?? 1337)
  terrain.applyToPathfinder(basePathfinder)
  const gatheringSystem = new GatheringSystem()
  const placementSystem = new PlacementSystem(basePathfinder)
  const combatSystem = new CombatSystem()
  const winConditionSystem = new WinConditionSystem({ timeLimitSeconds: options?.timeLimitSeconds })
  const hasCustomAi = options?.aiSystems !== undefined
  let aiSystems = options?.aiSystems ?? [new AISystem('normal')]
  const techSystem = new TechTreeSystem()
  const soundSystem = new SoundSystem()
  const settingsSystem = new SettingsSystem(storage)
  const matchLogSystem = new MatchLogSystem(storage)
  // Keep the sound system in sync with loaded settings
  soundSystem.muted = settingsSystem.settings.sound.muted
  soundSystem.volume = settingsSystem.settings.sound.volume

  return create<GameState>((set, get) => ({
    // ---- State fields -------------------------------------------

    entitiesById: new Map(),
    pathfinder: basePathfinder,
    playerResources: { wood: 0, gold: 0 },
    matchElapsedSeconds: 0,
    unitFlashes: {},
    selection: { selectedUnitIds: [] },
    turnState: { turnCount: 0, tickTimestampMs: Date.now() },
    // #19: The app boots into the menu phase (startInMenu); bare stores
    // (unit tests, sim harness) keep the instant 'playing' start. In the menu
    // phase tickTurn() is frozen — nothing simulates until Start is clicked.
    phaseConfig: { phase: options?.startInMenu ? ('menu' as const) : ('playing' as const) },
    pathGrid: basePathfinder.toPublic(),
    terrain,
    aiSystems,
    aiDifficulty: aiSystems[0]?.difficulty ?? 'normal',
    tech: techSystem,
    techUi: techUiSnapshot(techSystem.getState()),
    sound: soundSystem,
    settings: settingsSystem,
    matchLog: matchLogSystem,
    settingsOpen: false,
    matchLogOpen: true,
    buildMode: null,
    buildGhost: null,
    lastPlacementReject: null,
    rallyPoints: {},
    rallyMode: null,
    controlGroups: {},
    cameraFocus: null,

    // ---- Mutators ------------------------------------------------

    addUnit(opts = {}) {
      const id = uid()
      const unitType = opts.unitType || 'worker'
      const faction = opts.faction || ('player_1' as FactionValue)
      const position = opts.position ?? { x: 0, y: 0, z: 0 }

      const unit: Unit = {
        id,
        type: 'unit',
        unitType,
        faction,
        position: { ...position },
        hp: opts.hp ?? 100,
        maxHp: (opts.maxHp ?? 100) + techSystem.bonuses().unitHpBonus,
        action: 'idle',
        inventory: defaultInventory(),
        target: null,
        path: [],
        moveSpeed: MOVE_SPEED,
        attackDamage: opts.attackDamage,
        attackRange: opts.attackRange,
        baseId: opts.baseId,
        maxInventoryCapacity: MAX_INVENTORY_CAPACITY,
        gatherRate: opts.gatherRate,
      }

      set((state) => {
        const next = { ...state }
        next.entitiesById.set(id, unit)
        return next
      })
      return id
    },

    removeUnit(id) {
      set((state) => {
        state.entitiesById.delete(id)
        state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== id)
        return state
      })
    },

    updatePosition(unitId, pos) {
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (e && 'target' in e) {
          (e as Unit).position = { ...pos }
        }
        return state
      })
    },

    setTarget(unitId, target) {
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (!e || !('target' in e)) return state

        const u = e as Unit
        u.target = target ? { ...target } : null
        u.path = target ? basePathfinder.findPath(u.position, target) : []
        u.action = 'moving'
        return state
      })
    },

    moveUnit(unitId, target, targetNodeId) {
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (!e || !('target' in e)) return state
        const u = e as Unit
        u.target = { ...target }
        u.targetNodeId = targetNodeId
        // #8: an explicit ground move (no node) must not be undone by the
        // #5 auto-gather pass once the unit arrives and goes idle.
        u.noAutoGather = targetNodeId === undefined
        u.path = basePathfinder.findPath(u.position, target)
        u.action = 'moving'
        return state
      })
      soundSystem.play('move')
    },

    attackUnit(unitId, targetId) {
      const source = get().entitiesById.get(unitId)
      const target = get().entitiesById.get(targetId)
      if (!source || !('target' in source) || !target) return false
      if (target.faction === source.faction) {
        // #12: allies cannot be attacked — reject with feedback sound.
        soundSystem.play('error')
        return false
      }
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (!e || !('target' in e)) return state
        const u = e as Unit
        const t = state.entitiesById.get(targetId)
        if (!t) return state
        u.target = { ...t.position }
        u.targetId = targetId
        u.path = basePathfinder.findPath(u.position, t.position)
        u.action = 'attacking'
        return state
      })
      return true
    },

    rightClickCommand(target) {
      const orders = resolveOrders(get().selection.selectedUnitIds, get().entitiesById, target)
      for (const o of orders) {
        if (o.kind === 'attack') get().attackUnit(o.unitId, o.targetId)
        else if (o.kind === 'gather') get().moveUnit(o.unitId, o.position, o.nodeId)
        else get().moveUnit(o.unitId, o.position)
      }
      if (orders.length === 0 && target.kind === 'ground') {
        // #10: right-clicking the ground with a building selected (and no
        // units ordered) sets that building's rally point — classic RTS.
        const selB = get().selection.selectedBuildingId
        if (selB) {
          get().setRallyPoint(selB, { x: target.position.x, y: 0, z: target.position.z })
        }
      }
      return orders.length
    },

    evaluateWin() {
      const s = get()
      return winConditionSystem.evaluate(s.entitiesById, undefined, {
        elapsedSeconds: s.matchElapsedSeconds,
        resourcesByFaction: { player_1: s.playerResources.wood + s.playerResources.gold },
      })
    },

    clearTargets() {
      set((state) => {
        for (const raw of state.entitiesById.values()) {
          if ('type' in raw && raw.type === 'unit') {
            const u = raw as Unit
            u.target = null
            u.action = 'idle'
            u.path = []
          }
        }
        return state
      })
    },

    takeDamage(id, amount) {
      let dead = false
      set((state) => {
        const e = state.entitiesById.get(id)
        if (!e) return state
        e.hp = Math.max(e.hp - amount, 0)
        dead = e.hp <= 0
        if (dead) {
          state.entitiesById.delete(id)
          state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== id)
        }
        return state
      })
      return dead
    },

    heal(id, amount) {
      set((state) => {
        const e = state.entitiesById.get(id)
        if (!e) return state
        e.hp = Math.min(e.hp + amount, e.maxHp)
        return state
      })
    },

    gatherGold(amount) {
      set((s) => ({ playerResources: { ...s.playerResources, gold: s.playerResources.gold + amount } }))
    },

    queueProduction(buildingId, unitTypeId, buildTimeSeconds = 10) {
      const b = get().entitiesById.get(buildingId)
      if (!b || b.type !== 'building') return false
      const building = b as Building
      // #3: production costs resources — charged when queued, refused
      // (with no side effects) when the building cannot make the unit
      // or the player cannot afford it.
      if (!canProduce(building.buildingType, unitTypeId)) return false
      if (!canAffordUnit(get().playerResources, unitTypeId)) return false
      const cost = unitCost(unitTypeId)!
      if (cost.gold > 0 && !get().spendGold(cost.gold)) return false
      if (cost.wood > 0 && !get().spendWood(cost.wood)) return false
      building.productionQueue.push({ unitTypeId, buildTimeSeconds, elapsedSeconds: 0 })
      // Refresh subscribers (queue UI) even while the sim is paused —
      // tickTurn() early-returns when paused, so nothing else re-renders.
      set(() => ({}))
      return true
    },

    setRallyPoint(buildingId, position) {
      // #29: audible confirmation that the rally point moved.
      soundSystem.play('rally')
      set((state) => ({ rallyPoints: { ...state.rallyPoints, [buildingId]: { ...position } } }))
    },

    setRallyMode(buildingId) {
      // Rally placement and build mode are mutually exclusive (#10).
      set(() => ({ rallyMode: buildingId, buildMode: null }))
    },

    cancelQueueItem(buildingId, index) {
      const b = get().entitiesById.get(buildingId)
      if (!b || b.type !== 'building') return false
      const building = b as Building
      const item = building.productionQueue[index]
      // Already-completed items are about to be filtered out — no refund.
      if (!item || item.completedAt !== undefined) return false
      building.productionQueue.splice(index, 1)
      // Partial refund (#10) — only for the player's own buildings; the
      // AI's queues are free and must not mint resources.
      if (building.faction === 'player_1') {
        const refund = refundForUnit(item.unitTypeId ?? 'warrior')
        if (refund.gold > 0) get().gatherGold(refund.gold)
        if (refund.wood > 0) get().gatherWood(refund.wood)
      }
      set(() => ({})) // refresh the queue UI even while paused
      return true
    },

    gatherWood(amount) {
      set((s) => ({ playerResources: { ...s.playerResources, wood: s.playerResources.wood + amount } }))
    },

    spendGold(amount) {
      let ok = false
      set((s) => {
        if (s.playerResources.gold >= amount) {
          ok = true
          return { playerResources: { ...s.playerResources, gold: s.playerResources.gold - amount } }
        }
        return s
      })
      return ok
    },

    spendWood(amount) {
      let ok = false
      set((s) => {
        if (s.playerResources.wood >= amount) {
          ok = true
          return { playerResources: { ...s.playerResources, wood: s.playerResources.wood - amount } }
        }
        return s
      })
      return ok
    },

    startResearch(path) {
      const s = get()
      // Exactly one active path at a time (#2, decision (a))
      if (s.tech.getState().activePath !== null) return false
      const tier = s.tech.nextTier(path)
      if (!tier) return false
      // Cost is reserved at start (#2) — no silent drain later
      if (!s.spendGold(tier.costGold)) return false
      if (!s.tech.startResearch(path)) {
        get().gatherGold(tier.costGold) // refund on unexpected failure
        return false
      }
      set((state) => ({ techUi: techUiSnapshot(state.tech.getState()) }))
      matchLogSystem.add('tech_started', 'player_1', `${path} tier ${tier.tier} started`)
      return true
    },

    addBuilding(opts) {
      const id = uid()
      if (!placementSystem.place(id, opts.position)) return null

      const building: Building = {
        id,
        type: 'building',
        buildingType: opts.buildingType,
        faction: opts.faction ?? ('player_1' as FactionValue),
        position: { ...opts.position },
        hp: BUILDING_HP[opts.buildingType] + techSystem.bonuses().buildingHpBonus,
        maxHp: BUILDING_HP[opts.buildingType] + techSystem.bonuses().buildingHpBonus,
        productionQueue: [],
        researchProgress: {},
      }

      set((state) => {
        state.entitiesById.set(id, building)
        if (opts.buildingType === 'towncenter') {
          winConditionSystem.markTownCenterOwned(opts.faction ?? ('player_1' as FactionValue))
        }
        matchLogSystem.addEntityEvent('building_placed', building, opts.buildingType)
        return state
      })
      return id
    },

    addResourceNode(opts) {
      const id = uid()
      const node: ResourceNode = {
        id,
        type: 'resource_node',
        resourceType: opts.resourceType,
        amount: opts.amount ?? 100,
        position: { ...opts.position },
        faction: 'neutral_ai' as FactionValue,
        hp: 1,
        maxHp: 1,
        ratePerSecond: opts.resourceType === 'gold' ? 5 : 2,
      }
      set((state) => {
        state.entitiesById.set(id, node)
        return state
      })
      return id
    },

    selectUnits(ids, additive = false) {
      // #7: shift-click adds to the current selection instead of replacing.
      const prev = additive ? get().selection.selectedUnitIds : []
      const merged = [...prev]
      for (const id of ids) if (!merged.includes(id)) merged.push(id)
      set({ selection: { selectedUnitIds: merged, selectedBuildingId: undefined } })
      if (merged.length > 0) soundSystem.play('select')
    },

    selectUnitsInArea(center, radius, additive = false, faction) {
      const ids: string[] = []
      for (const e of get().entitiesById.values()) {
        if (e.type !== 'unit') continue
        // #7/#9: area selection can be restricted to one faction so the
        // player never accidentally commands enemy units.
        if (faction && e.faction !== faction) continue
        const d = Math.hypot(e.position.x - center.x, e.position.z - center.z)
        if (d <= radius) ids.push(e.id)
      }
      const prev = additive ? get().selection.selectedUnitIds : []
      const merged = [...prev]
      for (const id of ids) if (!merged.includes(id)) merged.push(id)
      set({ selection: { selectedUnitIds: merged, selectedBuildingId: undefined } })
      if (merged.length > 0) soundSystem.play('select')
      return merged
    },

    selectBuilding(id) {
      const e = get().entitiesById.get(id)
      if (!e || e.type !== 'building') return
      set({ selection: { selectedUnitIds: [], selectedBuildingId: id } })
      soundSystem.play('select')
    },

    deselectAll() {
      set({ selection: { selectedUnitIds: [], selectedBuildingId: undefined }, rallyMode: null })
    },

    startProduction(buildingId, item) {
      set((state) => {
        const b = state.entitiesById.get(buildingId) as Building | undefined
        if (!b || !('productionQueue' in b)) return state
        b.productionQueue.push({ ...item })
        return state
      })
    },

    advanceQueueTick(buildingId, dtMs) {
      set((state) => {
        const b = state.entitiesById.get(buildingId) as Building | undefined
        if (!b || !('productionQueue' in b)) return state
        for (const item of b.productionQueue) {
          item.elapsedSeconds += dtMs / 1000
          if (item.elapsedSeconds >= item.buildTimeSeconds && !item.completedAt) {
            item.completedAt = Date.now()
            soundSystem.play('production')
          }
        }
        // Remove completed items from queue head
        while (b.productionQueue.length > 0 && b.productionQueue[0].completedAt !== undefined) {
          b.productionQueue.shift()
        }
        return state
      })
    },

    /* ===== SETTINGS ACTIONS ===================================== */

    // #24: SettingsSystem mutates its own state internally without
    // touching zustand — shallow-copy the store state so subscribers
    // (the 3D world's faction colours, panels) re-render, even while
    // the sim is paused and no tick would otherwise force one.
    setGraphics(patch) {
      get().settings.setGraphics(patch)
      set((state) => ({ ...state }))
    },

    setAccessibility(patch) {
      get().settings.setAccessibility(patch)
      set((state) => ({ ...state }))
    },

    setKeybinding(action, key) {
      get().settings.setKeybinding(action, key)
      set((state) => ({ ...state }))
    },

    setSound(patch) {
      get().settings.setSound(patch)
      soundSystem.muted = get().settings.settings.sound.muted
      soundSystem.volume = get().settings.settings.sound.volume
      set((state) => ({ ...state }))
    },

    resetSettings() {
      get().settings.resetDefaults()
      soundSystem.muted = get().settings.settings.sound.muted
      soundSystem.volume = get().settings.settings.sound.volume
      set((state) => ({ ...state }))
    },

    saveSettings() {
      get().settings.save()
    },

    toggleSettings() {
      set((state) => ({ settingsOpen: !state.settingsOpen }))
    },

    handleKey(pressedKey, mods) {
      const action = resolveBinding(get().settings.settings.keybindings, pressedKey)
      if (action === 'pause') {
        set((state) => {
          const phase = state.phaseConfig.phase
          if (phase === 'playing') state.phaseConfig = { ...state.phaseConfig, phase: 'paused' }
          else if (phase === 'paused') state.phaseConfig = { ...state.phaseConfig, phase: 'playing' }
          return state
        })
      } else if (action === 'deselect') {
        get().deselectAll()
      } else if (action === 'settings') {
        get().toggleSettings()
      } else if (action === 'save') {
        get().saveSettings()
      } else if (action === 'goto_base') {
        get().gotoBase()
      } else if (action && action.startsWith('build_')) {
        // #11: build hotkeys — pressing the same key again cancels.
        const type = BUILD_ACTION_TYPES[action]
        if (type) get().setBuildMode(get().buildMode === type ? null : type)
      } else if (action && action.startsWith('spawn_')) {
        get().spawnSelected(Number(action.slice('spawn_'.length)) - 1)
      } else if (action && action.startsWith('group_')) {
        // #11: Ctrl+digit assigns the selection, digit recalls the group.
        const n = Number(action.slice('group_'.length))
        if (mods?.ctrl) get().assignControlGroup(n)
        else get().recallControlGroup(n)
      }
      return action
    },

    assignControlGroup(n) {
      // Only the player's own units can be grouped.
      const ids = get().selection.selectedUnitIds.filter((id) => {
        const e = get().entitiesById.get(id)
        return e !== undefined && e.type === 'unit' && e.faction === 'player_1'
      })
      set((state) => ({ controlGroups: { ...state.controlGroups, [n]: ids } }))
    },

    recallControlGroup(n) {
      const ids = (get().controlGroups[n] ?? []).filter((id) => {
        const e = get().entitiesById.get(id)
        return (
          e !== undefined && e.type === 'unit' && e.faction === 'player_1' && e.hp > 0
        )
      })
      if (ids.length > 0) {
        get().selectUnits(ids)
        // Camera jumps to the group centroid.
        let sx = 0
        let sz = 0
        for (const id of ids) {
          const e = get().entitiesById.get(id)
          if (e) {
            sx += e.position.x
            sz += e.position.z
          }
        }
        get().setCameraFocus({ x: sx / ids.length, z: sz / ids.length })
      }
      return ids
    },

    gotoBase() {
      const tc = [...get().entitiesById.values()].find(
        (e) =>
          e.type === 'building' &&
          e.faction === 'player_1' &&
          (e as Building).buildingType === 'towncenter',
      )
      if (!tc) return
      get().selectBuilding(tc.id)
      get().setCameraFocus({ x: tc.position.x, z: tc.position.z })
    },

    setCameraFocus(pos) {
      set(() => ({ cameraFocus: { ...pos } }))
    },

    clearCameraFocus() {
      set(() => ({ cameraFocus: null }))
    },

    spawnSelected(index) {
      const bId = get().selection.selectedBuildingId
      if (!bId) return null
      const b = get().entitiesById.get(bId)
      if (!b || b.type !== 'building') return null
      const options = PRODUCIBLE_UNITS[(b as Building).buildingType]
      if (!options || index < 0 || index >= options.length) return null
      const unitType = options[index]
      return get().queueProduction(bId, unitType) ? unitType : null
    },

    setBuildMode(type) {
      // Rally placement and build mode are mutually exclusive (#10).
      // #21: (dis)arming build mode also clears the ghost preview.
      set(() => ({ buildMode: type, rallyMode: null, buildGhost: null, lastPlacementReject: null }))
    },

    placeBuilding(type, position) {
      // #21: every rejection records a marker so the UI can flash red.
      const reject = (): null => {
        // #29: every placement rejection gets an audible thud (the red
        // flash marker stays — sound + flash together).
        soundSystem.play('place_invalid')
        set(() => ({ lastPlacementReject: { cell: { ...position }, at: Date.now() } }))
        return null
      }
      if (!isBuildable(type)) return reject()
      if (!canAfford(get().playerResources, type)) return reject()

      const cost = BUILD_COST[type]
      get().spendWood(cost.wood)
      get().spendGold(cost.gold)

      const id = get().addBuilding({ buildingType: type, position })
      if (id === null) {
        // Placement failed (occupied/out of bounds) — refund the spend
        get().gatherWood(cost.wood)
        get().gatherGold(cost.gold)
        return reject()
      }
      return id
    },

    /** #21: hover tracking for the build ghost. Snaps to the cell centre and
     *  only publishes when the cell or the verdict changed — pointermove
     *  fires ~60Hz, the store must not churn on every event. */
    updateBuildGhost(position) {
      const type = get().buildMode
      if (!type) {
        if (get().buildGhost) set(() => ({ buildGhost: null }))
        return
      }
      const cell = basePathfinder.toGrid(position)
      if (!cell) {
        get().clearBuildGhost()
        return
      }
      const [row, col] = cell
      const cs = basePathfinder.cellSize
      const centre = { x: col * cs + cs / 2, y: 0, z: row * cs + cs / 2 }
      const prev = get().buildGhost
      if (prev && prev.cell.x === centre.x && prev.cell.z === centre.z) return
      const verdict = evaluatePlacement(type, centre, get().playerResources, (p) => placementSystem.canPlace(p))
      set(() => ({ buildGhost: { cell: centre, ok: verdict.ok, reason: verdict.reason } }))
    },

    clearBuildGhost() {
      if (get().buildGhost) set(() => ({ buildGhost: null }))
    },

    /** #18: Full match restart — systems forget match history, the world is
     *  re-seeded; settings and terrain (map) are kept. */
    resetMatch() {
      winConditionSystem.reset()
      techSystem.reset()
      combatSystem.reset()
      for (const ai of aiSystems) ai.reset()
      // Rebuild the pathfinding grid from the (kept) terrain — stale building
      // blocks from the ended match would otherwise leak into the new one.
      basePathfinder.reset()
      terrain.applyToPathfinder(basePathfinder)
      matchLogSystem.startMatch()
      set({
        entitiesById: new Map(),
        playerResources: { wood: 0, gold: 0 },
        matchElapsedSeconds: 0,
        unitFlashes: {},
        selection: { selectedUnitIds: [] },
        turnState: { turnCount: 0, tickTimestampMs: Date.now() },
        phaseConfig: { phase: 'playing' as const },
        buildMode: null,
        buildGhost: null,
        lastPlacementReject: null,
        rallyPoints: {},
        rallyMode: null,
        controlGroups: {},
        cameraFocus: null,
        settingsOpen: false,
        techUi: techUiSnapshot(techSystem.getState()),
        // #19: roster/terrain may have been swapped by startMatch() before
        // this reset ran — publish the current closure values.
        aiSystems,
        aiDifficulty: aiSystems[0]?.difficulty ?? 'normal',
        pathGrid: basePathfinder.toPublic(),
        terrain,
      })
      seedWorld(get())
    },

    /** #19: Start a fresh match from the main menu. Adjusts the closure
     *  roster/terrain first, then reuses the full resetMatch() machinery.
     *  Custom AI rosters (sim harness) are never replaced. */
    startMatch(opts) {
      const difficulty = opts?.difficulty
      if (difficulty && !hasCustomAi) aiSystems = [new AISystem(difficulty)]
      const seed = opts?.seed
      if (seed !== undefined && Number.isFinite(seed) && seed !== terrain.seed) {
        terrain = new TerrainGenerator(50, 1, seed)
      }
      get().resetMatch()
    },

    toggleMatchLog() {
      set((s) => ({ matchLogOpen: !s.matchLogOpen }))
    },

    tickTurn() {
      const prev = get()
      if (prev.phaseConfig.phase === 'gameover') return
      if (prev.phaseConfig.phase === 'paused') return
      // #19: the simulation is frozen until the player starts from the menu.
      if (prev.phaseConfig.phase === 'menu') return
      // dt clamped to [16ms, 100ms]: a long stall (tab switch, GC pause)
      // must not teleport units or fast-forward the whole simulation (#6).
      const dt = Math.min(Math.max((Date.now() - prev.turnState.tickTimestampMs) / 1000, 0.016), 0.1)

      // #16: accumulate game time — feeds the optional win-condition time limit.
      set((s) => ({ matchElapsedSeconds: s.matchElapsedSeconds + dt }))

      // 1) Movement: advance every moving unit along its path
      for (const e of prev.entitiesById.values()) {
        if (e.type !== 'unit') continue
        const u = e as Unit
        advanceUnit(u, dt)

        // Arrived at base carrying inventory → deposit and head back to the node
        if (u.action === 'returning' && u.path.length === 0) {
          const carried = u.inventory.wood + u.inventory.gold
          if (carried > 0) {
            get().gatherWood(u.inventory.wood)
            get().gatherGold(u.inventory.gold)
            u.inventory = { wood: 0, gold: 0 }
            soundSystem.play('deposit')
            matchLogSystem.addEntityEvent('deposit', u, `deposited ${carried} resources`)
          }
          const node = prev.entitiesById.get(u.targetNodeId ?? '')
          // Clear the stale base target (#1): keeping targetId = base.id made
          // the unit re-enter 'attacking' the moment its new move order ended,
          // freezing the whole economy after the first deposit.
          u.targetId = undefined
          if (node && node.type === 'resource_node') {
            u.target = { ...node.position }
            u.path = basePathfinder.findPath(u.position, node.position)
            u.action = 'moving'
          } else {
            u.action = 'idle'
          }
          continue
        }

        // Arrived at target → start gathering if it's a resource node within radius
        if (u.action === 'moving' && u.path.length === 0 && u.target) {
          if (u.targetId) { u.action = 'attacking'; continue }
          const node = prev.entitiesById.get(u.targetNodeId ?? '')
          if (node && node.type === 'resource_node') {
            const d = Math.hypot(node.position.x - u.position.x, node.position.z - u.position.z)
            if (d <= GATHER_RADIUS) u.action = 'gathering'
            else u.action = 'idle'
          } else {
            u.action = 'idle'
          }
        }
      }

      // 1b) Auto-assign idle gatherers (#5): respawned workers/lumberjacks
      // must resume the economy without a command layer (which does not
      // exist yet). When commands land (Epic 2), an explicit stop order
      // will clear targetNodeId so this pass skips such units.
      for (const e of Array.from(get().entitiesById.values())) {
        if (e.type !== 'unit') continue
        const u = e as Unit
        if (u.action !== 'idle' || u.targetNodeId || u.noAutoGather) continue
        const want = GATHERER_PREFERRED_NODE[u.unitType]
        if (!want) continue
        let bestId: string | null = null
        let bestD = Infinity
        for (const n of get().entitiesById.values()) {
          if (n.type !== 'resource_node') continue
          const node = n as ResourceNode
          if (node.resourceType !== want) continue
          const d = Math.hypot(node.position.x - u.position.x, node.position.z - u.position.z)
          if (d < bestD) { bestD = d; bestId = n.id }
        }
        if (bestId) {
          const node = get().entitiesById.get(bestId) as ResourceNode
          get().moveUnit(u.id, node.position, bestId)
        }
      }

      // 2) Gathering: accumulate into the unit's inventory; when full, return to base
      const s = get()
      gatheringSystem.tick(s.entitiesById, s.playerResources, (u, res, amt) => {
        const room = u.maxInventoryCapacity - (u.inventory.wood + u.inventory.gold)
        // Tech bonus is per second too (#4), on the same dt basis.
        const take = Math.min(amt + techSystem.bonuses().gatherRateBonus * dt, room)
        if (take <= 0) return
        if (res === 'gold') u.inventory.gold += take
        else u.inventory.wood += take
        if (u.inventory.wood + u.inventory.gold >= u.maxInventoryCapacity) {
          const base = (u.baseId ? (s.entitiesById.get(u.baseId) as Building | undefined) : undefined) ?? findBaseFor(u.faction, s.entitiesById)
          if (base) {
            const approach = nearestPassableCell(basePathfinder, base.position) ?? base.position
            u.target = { ...approach }
            u.path = basePathfinder.findPath(u.position, approach)
            u.action = 'returning'
          } else {
            // No base to return to — credit resources directly
            if (res === 'gold') get().gatherGold(take)
            else get().gatherWood(take)
          }
        }
      }, dt)

      // 2b) Tech research: advance the single active path (#2 — cost was
      // reserved at start, so no gold check or deduction happens here)
      const completedTier = techSystem.tickResearch(dt)
      if (completedTier || techSystem.getState().activePath !== null) {
        set((state) => ({ techUi: techUiSnapshot(state.tech.getState()) }))
      }
      if (completedTier) {
        matchLogSystem.add('tech_researched', 'player_1', `${completedTier.path} tier ${completedTier.tier}`)
        // #29: chime when a research tier completes.
        soundSystem.play('tech_researched')
      }

      // 3) Combat: resolve attacks/cooldowns
      const c = get()
      combatSystem.tick(c.entitiesById, basePathfinder, Date.now(), {
        onHit: (targetId, attackerId, damage) => {
          soundSystem.play(damage >= 15 ? 'kill' : 'hit')
          // #28: hit flash — the defender's material pops emissive for
          // ~100 ms of SIM time (freezes while paused, like everything else).
          set((state) => ({ unitFlashes: startFlash(state.unitFlashes, targetId, state.matchElapsedSeconds) }))
        },
        onKill: (deadId) => {
          const dead = get().entitiesById.get(deadId)
          if (dead) matchLogSystem.addEntityEvent('kill', dead, `${dead.type} destroyed`)
          if (dead && dead.type === 'building') {
            // Buildings keep the instant delete (no fade recipe yet).
            placementSystem.remove(deadId)
            set((state) => {
              state.entitiesById.delete(deadId)
              state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== deadId)
              return state
            })
            return
          }
          // #28: units fade out — mark dying (state reset so no system picks
          // the corpse back up), drop its flash entry, sweep in tickTurn.
          set((state) => {
            const u = state.entitiesById.get(deadId)
            if (u && u.type === 'unit') markDying(u as Unit, state.matchElapsedSeconds)
            state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== deadId)
            if (state.unitFlashes[deadId] !== undefined) {
              const rest = { ...state.unitFlashes }
              delete rest[deadId]
              return { ...state, unitFlashes: rest }
            }
            return state
          })
        },
      })

      // #28: sweep fully faded corpses and prune expired hit flashes — the
      // flash/corpse state must not leak over a long match (acceptance).
      const simNow = get().matchElapsedSeconds
      const corpses = fadedCorpses(get().entitiesById.values(), simNow)
      const flashes = pruneFlashes(get().unitFlashes, simNow)
      if (corpses.length > 0 || flashes !== get().unitFlashes) {
        set((state) => {
          for (const id of corpses) {
            state.entitiesById.delete(id)
            state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== id)
          }
          return { ...state, unitFlashes: flashes }
        })
      }

      // 4) AI: per system — enqueue production, decide targets for idle
      // combat units, then run the expansion cycle (#14). addBuilding runs
      // the placement guard, so water/mountain cells are rejected; the
      // timer only resets on a successful build.
      for (const aiSystem of aiSystems) {
        aiSystem.enqueueProduction(prev.entitiesById)
        aiSystem.tick(prev.entitiesById)

        const plannedType = aiSystem.planNextBuilding(prev.entitiesById, dt)
        if (!plannedType) continue
        const aiTc = [...get().entitiesById.values()].find(
          (e) =>
            e.type === 'building' &&
            e.faction === aiSystem.faction &&
            (e as Building).buildingType === 'towncenter',
        )
        if (!aiTc) {
          aiSystem.confirmBuild() // no TC to expand from — don't stall the timer
          continue
        }
        const spot = placementSystem.nearestFreeSpot(aiTc.position)
        const builtId = spot
          ? get().addBuilding({ buildingType: plannedType, position: spot, faction: aiSystem.faction })
          : null
        if (builtId) {
          aiSystem.confirmBuild()
          // addBuilding already logs 'building_placed' for the entity.
        }
      }

      // 5) Production: advance queues and spawn completed units
      for (const e of Array.from(get().entitiesById.values())) {
        if (e.type !== 'building') continue
        const b = e as Building
        if (b.productionQueue.length === 0) continue
        for (const item of b.productionQueue) {
          item.elapsedSeconds += dt
          if (item.elapsedSeconds >= item.buildTimeSeconds && !item.completedAt) {
            item.completedAt = Date.now()
            const spawnPos = nearestPassableCell(basePathfinder, b.position) ?? { ...b.position }
            const newUnitId = get().addUnit({
              unitType: (item.unitTypeId ?? 'warrior') as Unit['unitType'],
              faction: b.faction,
              position: spawnPos,
              baseId: b.id,
            })
            // #10: a building with a rally point sends its fresh units there.
            const rally = get().rallyPoints[b.id]
            if (rally) get().moveUnit(newUnitId, rally)
            matchLogSystem.addEntityEvent('unit_spawned', b, item.unitTypeId ?? 'warrior')
          }
        }
        b.productionQueue = b.productionQueue.filter((i) => i.completedAt === undefined)
      }

      // 6) Win condition
      const winState = get()
      const result = winConditionSystem.evaluate(winState.entitiesById, undefined, {
        elapsedSeconds: winState.matchElapsedSeconds,
        resourcesByFaction: { player_1: winState.playerResources.wood + winState.playerResources.gold },
      })
      if (result.winner) {
        matchLogSystem.add('match_end', result.winner, result.reason ?? 'match ended')
        matchLogSystem.save()
        // #29: deep tone when the match decides.
        soundSystem.play('gameover')
        set((state) => {
          state.phaseConfig = { phase: 'gameover', winner: result.winner, reason: result.reason }
          return state
        })
      }

      set((state) => ({
        turnState: {
          turnCount: state.turnState.turnCount + 1,
          tickTimestampMs: Date.now(),
        },
      }))
    },
  }))
}

/** Singleton store instance used by the app + game loop.
 *  #19: the app boots into the main menu; the simulation stays frozen
 *  until the player clicks Start. Bare stores (tests, sim harness) keep
 *  the instant 'playing' start. */
export const gameStore = createGameStore(undefined, { startInMenu: true })
