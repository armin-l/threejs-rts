import { create } from 'zustand'
import type {
  BaseEntity,
  Unit,
  Building,
  ResourceNode,
  Vector3,
  Inventory,
  ProductionItem,
  FactionValue,
  EntityTypeValue,
  Resources,
  UnitSelection,
  TurnState,
  PhaseConfig,
  PathfindingGrid,
} from '../types'
import { AStarPathfinder } from '../systems/AStarPathfinder'
import { GatheringSystem } from '../systems/GatheringSystem'

/** Default inventory template */
const defaultInventory = (): Inventory => ({ wood: 0, gold: 0 })

// ---- Constants ---------------------------------------------------

const MAX_INVENTORY_CAPACITY = 20        // total items before returning home
const GOLD_RATE_PER_SECOND = 5             // gold gathered at mine
const WOOD_RATE_PER_SECOND = 2             // wood gathered in forest
const MOVE_SPEED = 10                      // world units per second
const GATHER_RADIUS = 2                    // distance threshold considered "at node"
const RETURN_THRESHOLD_RATIO = 0.9         // return when >= 90% full

// ---- Helper ------------------------------------------------------

let nextEntityIndex = 0
function uid(): string { return `entity_${++nextEntityIndex}_${Date.now().toString(36)}` }

// ============================================================
// GAME STORE — Zustand persisting gameplay state
// ============================================================

interface GameState {
  /** All entities keyed by id */
  entitiesById: Map<string, BaseEntity>

  /** Player resources (wood / gold counters shown on HUD) */
  playerResources: Resources

  /** Currently selected unit ids */
  selection: UnitSelection

  /** Turn tracking */
  turnState: TurnState

  /** Phase gate */
  phaseConfig: PhaseConfig

  /** Pathfinding grid config + obstacles */
  pathGrid: PathfindingGrid

  /** Units that should be rendered (subset of entities) */
  visibleUnitIds: Set<string>
  visibleBuildingIds: Set<string>
  visibleResourceNodes: Set<string>

  /* ===== MUTATORS (actions) ====================================== */

  addUnit: (opts?: Partial<Unit>) => void
  removeUnit: (id: string) => void
  updatePosition: (unitId: string, pos: Vector3) => void
  setTarget: (unitId: string, target: Vector3 | null) => void
  clearTargets: () => void
  takeDamage: (id: string, amount: number) => boolean   // returns dead?
  heal: (id: string, amount: number) => void

  gatherGold: (amount: number) => void
  gatherWood: (amount: number) => void
  spendGold: (amount: number) => boolean
  spendWood: (amount: number) => boolean

  selectUnits: (ids: string[]) => void
  deselectAll: () => void

  startProduction: (buildingId: string, item: ProductionItem) => void
  advanceQueueTick: (buildingId: string, dtMs: number) => void

  tickTurn: () => void          // called every game-tick (~60fps or 1s)
}

/** Initial empty store factory */
export function createGameStore() {
  const basePathfinder = new AStarPathfinder({ gridSize: 50, cellSize: 1 })
  const gatheringSystem = new GatheringSystem()

  return create<GameState>((set, get) => ({
    // ---- State fields -------------------------------------------

    entitiesById: new Map(),
    playerResources: { wood: 0, gold: 0 },
    selection: { selectedUnitIds: [] },
    turnState: { turnCount: 0, tickTimestampMs: Date.now() },
    phaseConfig: { phase: 'menu' as const },
    pathGrid: basePathfinder.toPublic(),
    visibleUnitIds: new Set(),
    visibleBuildingIds: new Set(),
    visibleResourceNodes: new Set(),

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
        maxHp: opts.maxHp ?? 100,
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
        if (!next.visibleUnitIds.has(id)) next.visibleUnitIds.add(id)
        return next
      })
    },

    removeUnit(id) {
      set((state) => {
        state.entitiesById.delete(id)
        state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== id)
        state.visibleUnitIds.delete(id)
        return state
      })
    },

    updatePosition(unitId, pos) {
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (e && 'target' in e) {
          ;(e as Unit).position = { ...pos }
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

        // Compute A* path to target
        if (u.path === undefined) u.path = []
        u.action = 'moving'
        return state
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
          state.visibleUnitIds.delete(id)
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

    selectUnits(ids) {
      set({ selection: { selectedUnitIds: ids } })
    },

    deselectAll() {
      set({ selection: { selectedUnitIds: [] } })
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
          }
        }
        // Remove completed items from queue head
        while (b.productionQueue.length > 0 && b.productionQueue[0].completedAt !== undefined) {
          b.productionQueue.shift()
        }
        return state
      })
    },

    tickTurn() {
      set((state) => ({
        turnState: {
          turnCount: state.turnState.turnCount + 1,
          tickTimestampMs: Date.now(),
        },
      }))

      /* --- GatherSystem integration ---------------------------- */
      const s = get()
      gatheringSystem.tick(s.entitiesById, s.playerResources, (res, amt) => {
        // Callback to push gathered resources into the store
        if (res === 'gold') get().gatherGold(amt)
        else get().gatherWood(amt)
      })
    },
  }))
}
