// ============================================================
// Three.js RTS Game — Core Type Definitions
// ============================================================

export interface Vec2 { x: number; z: number }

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
