// ============================================================
// Three.js RTS Game — Core Type Definitions
// ============================================================

export interface Vec2 { x: number; z: number }

/** Entity type discriminator used by the store */
export type EntityTypeValue = 'unit' | 'building' | 'resource_node'

/** Base entity shared by units, buildings, resource nodes */
export interface BaseEntity {
  id: string
  type: EntityTypeValue
  position: Vector3
  faction: FactionValue
  hp: number
  maxHp: number
}

/** Unit as used by gameStore (grid path + gather rate included) */
export interface Unit extends BaseEntity {
  type: 'unit'
  unitType: 'worker' | 'warrior' | 'archer' | 'sapper'
  action: UnitActionType
  inventory: Inventory
  target: Vector3 | null
  targetNodeId?: string
  targetId?: string
  /** Set when the player moved this unit explicitly; suppresses the
   *  #5 auto-gather pass so the worker stays put until re-ordered. */
  noAutoGather?: boolean
  /** #88: resource nodes this worker proved unreachable (empty path short
   *  of the gather radius). The auto-gather scan skips them so the worker
   *  tries a reachable alternative instead of re-issuing the same
   *  impossible move every tick. */
  failedNodeIds?: string[]
  path: Vector3[]
  moveSpeed: number
  attackDamage?: number
  attackRange?: number
  baseId?: string
  maxInventoryCapacity: number
  gatherRate?: number
  /** #28: death fade — set by the store's onKill when hp hits 0; the corpse
   *  is swept after DEATH_FADE_MS of sim time so the renderer can fade it. */
  dying?: boolean
  /** Sim time (matchElapsedSeconds) at which the unit started dying. */
  dyingAt?: number
}

/** Building as used by gameStore */
export interface Building extends BaseEntity {
  type: 'building'
  buildingType: BuildingTypeValue
  productionQueue: ProductionItem[]
  researchProgress: Record<string, number>
  /** #64: construction state — 'site' = under construction (attackable,
   *  not functional), 'done' = finished. Undefined counts as 'done' so
   *  hand-built fixtures and test entities stay complete buildings. */
  state?: 'site' | 'done'
  /** #64: seconds of construction left (only meaningful while 'site'). */
  buildRemaining?: number
}

/** Resource node as used by gameStore */
export interface ResourceNode extends BaseEntity {
  type: 'resource_node'
  resourceType: 'gold' | 'wood'
  amount: number
  /** #46: reserves the node started with — the renderer scales the mesh
   *  by amount/maxAmount (100 % → 30 %). Optional for backwards compat. */
  maxAmount?: number
  ratePerSecond: number
}

/** #47: in-flight projectile — ranged attacks no longer deal instant
 *  damage: the arrow flies for `durationMs` and the impact is resolved by
 *  projectilePhase. Time base is matchElapsedSeconds (sim time), so the
 *  flight freezes while the sim is paused and survives the dt clamp. */
export interface Projectile {
  id: string
  sourceId: string
  targetId: string
  /** Launch position (shooter at fire time). */
  from: Vector3
  /** Impact point (target position at fire time — ballistic, no homing). */
  to: Vector3
  /** matchElapsedSeconds when the shot was fired. */
  launchedAtS: number
  durationMs: number
  damage: number
}

/** Store helper shapes */
export interface Resources { wood: number; gold: number }
export interface UnitSelection { selectedUnitIds: string[]; selectedBuildingId?: string }
export interface TurnState { turnCount: number; tickTimestampMs: number }
export interface PhaseConfig { phase: 'menu' | 'playing' | 'paused' | 'gameover'; winner?: FactionValue | 'draw'; reason?: string }

export interface PathfindingGrid {
  grid: boolean[][]
  gridSize: number
  cellSize: number
  obstacles: Map<string, Vector3[]>
}


/** 3D position (Y = height) */
export interface Vector3 extends Vec2 { y: number }

/** Faction enum for units/buildings */
export type FactionValue = 'player_1' | 'player_2' | 'neutral_ai'

/* ---- Unit --------------------------------------------------- */

export type UnitActionType = 
  | 'idle'        // waiting for orders
  | 'moving'      // traveling toward target
  | 'gathering'   // at resource node, collecting
  | 'returning'   // carrying inventory back to base
  | 'attacking'   // engaged in combat
  | 'building'    // constructing a building

export interface Inventory { wood: number; gold: number }

export interface ProductionItem {
  unitTypeId?: string
  buildTimeSeconds: number
  elapsedSeconds: number
  completedAt?: number
}

export interface UnitEntityData {
  id: string
  unitType: 'worker' | 'warrior' | 'archer' | 'sapper'
  faction: FactionValue
  position: Vec2       // XZ plane only for rendering
  hp: number
  maxHp: number
  action: UnitActionType
  inventory: Inventory
  /** Target destination or null = idle */
  target: Vec2 | null
  moveSpeed: number         // world-units per second
  attackDamage?: number     // optional melee damage
  attackRange?: number      // optional range
  baseId?: string           // home/base building ID
  color: string             // visual color override
}

/* ---- Building ----------------------------------------------- */

export type BuildingTypeValue = 
  | 'towncenter'   // main HQ / town center
  | 'barracks'     // spawns warriors
  | 'bow_caserne' // spawns archers  
  | 'mine_fortress' // auto-gathers from mine
  | 'watchtower'   // defensive tower
  | 'fortress'     // advanced defense
  | 'mill'         // processing mill
  | 'house'        // #69: +5 pop cap per finished house

export interface BuildingEntityData {
  id: string
  buildingType: BuildingTypeValue
  faction: FactionValue
  position: Vec2
  hp: number
  maxHp: number
  productionQueue: ProductionItem[]
  researchProgress: Record<string, number>  // tech upgrade progress
}

/* ---- Resource Node ------------------------------------------ */

export enum ResourceTypeEnum { Gold = 'gold', Crystal = 'crystal', Oil = 'oil' }

export interface ResourceNodeData {
  id: string
  resourceType: keyof typeof ResourceTypeEnum
  amount: number              // remaining extractable amount
  position: Vec2
  ratePerSecond: number        // extraction rate at this node
}
