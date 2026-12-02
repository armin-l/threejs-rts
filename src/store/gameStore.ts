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
import { PlacementSystem } from '../systems/PlacementSystem'
import { CombatSystem } from '../systems/CombatSystem'
import { WinConditionSystem } from '../systems/WinConditionSystem'
import { advanceUnit } from '../systems/MovementSystem'
import { AISystem } from '../systems/AISystem'

/** Default inventory template */
const defaultInventory = (): Inventory => ({ wood: 0, gold: 0 })

// ---- Constants ---------------------------------------------------

const MAX_INVENTORY_CAPACITY = 20  // total items before returning home
const MOVE_SPEED = 10              // world units per second
const GATHER_RADIUS = 2            // distance threshold considered "at node"

// ---- Helper ------------------------------------------------------

let nextEntityIndex = 0
function uid(): string { return `entity_${++nextEntityIndex}_${Date.now().toString(36)}` }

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

  addUnit: (opts?: Partial<Unit>) => string
  addBuilding: (opts: { buildingType: BuildingTypeValue; position: Vector3; faction?: FactionValue }) => string | null
  addResourceNode: (opts: { position: Vector3; resourceType: 'gold' | 'wood'; amount?: number }) => string
  removeUnit: (id: string) => void
  updatePosition: (unitId: string, pos: Vector3) => void
  setTarget: (unitId: string, target: Vector3 | null) => void
  moveUnit: (unitId: string, target: Vector3, targetNodeId?: string) => void
  clearTargets: () => void
  attackUnit: (unitId: string, targetId: string) => void
  evaluateWin: () => { winner: FactionValue | null; reason: string | null }
  takeDamage: (id: string, amount: number) => boolean   // returns dead?
  heal: (id: string, amount: number) => void

  gatherGold: (amount: number) => void
  gatherWood: (amount: number) => void
  spendGold: (amount: number) => boolean
  spendWood: (amount: number) => boolean

  selectUnits: (ids: string[]) => void
  deselectAll: () => void

  startProduction: (buildingId: string, item: ProductionItem) => void
  pathfinder: AStarPathfinder
  advanceQueueTick: (buildingId: string, dtMs: number) => void

  tickTurn: () => void          // called every game-tick (~60fps or 1s)
}

/** Initial empty store factory */
export function createGameStore() {
  const basePathfinder = new AStarPathfinder({ gridSize: 50, cellSize: 1 })
  const gatheringSystem = new GatheringSystem()
  const placementSystem = new PlacementSystem(basePathfinder)
  const combatSystem = new CombatSystem()
  const winConditionSystem = new WinConditionSystem()
  const aiSystem = new AISystem('normal')

  return create<GameState>((set, get) => ({
    // ---- State fields -------------------------------------------

    entitiesById: new Map(),
    pathfinder: basePathfinder,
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
      return id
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
        u.path = basePathfinder.findPath(u.position, target)
        u.action = 'moving'
        return state
      })
    },

    attackUnit(unitId, targetId) {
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
    },

    evaluateWin() {
      return winConditionSystem.evaluate(get().entitiesById)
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

    addBuilding(opts) {
      const id = uid()
      if (!placementSystem.place(id, opts.position)) return null

      const building: Building = {
        id,
        type: 'building',
        buildingType: opts.buildingType,
        faction: opts.faction ?? ('player_1' as FactionValue),
        position: { ...opts.position },
        hp: 100,
        maxHp: 100,
        productionQueue: [],
        researchProgress: {},
      }

      set((state) => {
        state.entitiesById.set(id, building)
        state.visibleBuildingIds.add(id)
        if (opts.buildingType === 'towncenter') {
          winConditionSystem.markTownCenterOwned(opts.faction ?? ('player_1' as FactionValue))
        }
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
        state.visibleResourceNodes.add(id)
        return state
      })
      return id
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
      const prev = get()
      if (prev.phaseConfig.phase === 'gameover') return
      const dt = Math.max((Date.now() - prev.turnState.tickTimestampMs) / 1000, 0.016)

      // 1) Movement: advance every moving unit along its path
      for (const e of prev.entitiesById.values()) {
        if (e.type !== 'unit') continue
        const u = e as Unit
        advanceUnit(u, dt)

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

      // 2) Gathering: per-tick resource accumulation
      const s = get()
      gatheringSystem.tick(s.entitiesById, s.playerResources, (res, amt) => {
        if (res === 'gold') get().gatherGold(amt)
        else get().gatherWood(amt)
      })

      // 3) Combat: resolve attacks/cooldowns
      const c = get()
      combatSystem.tick(c.entitiesById, basePathfinder, Date.now(), {
        onKill: (deadId) => {
          set((state) => {
            state.entitiesById.delete(deadId)
            state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== deadId)
            state.visibleUnitIds.delete(deadId)
            state.visibleBuildingIds.delete(deadId)
            return state
          })
        },
      })

      // 4) AI: enqueue production, then decide targets for idle AI combat units
      aiSystem.enqueueProduction(prev.entitiesById)
      aiSystem.tick(prev.entitiesById)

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
            get().addUnit({
              unitType: (item.unitTypeId ?? 'warrior') as Unit['unitType'],
              faction: b.faction,
              position: spawnPos,
              baseId: b.id,
            })
          }
        }
        b.productionQueue = b.productionQueue.filter((i) => i.completedAt === undefined)
      }

      // 6) Win condition
      const result = winConditionSystem.evaluate(get().entitiesById)
      if (result.winner) {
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

/** Singleton store instance used by the app + game loop */
export const gameStore = createGameStore()
