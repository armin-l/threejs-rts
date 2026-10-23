// ============================================================
// Three.js RTS Game — Core Type Definitions
// ============================================================

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/** EntityType enum mapped to numeric values for serialization */
export const EntityType = {
  UNIT: 'unit',
  BUILDING: 'building',
  RESOURCE_NODE: 'resource_node',
} as const;

export type EntityTypeValue = typeof EntityType[keyof typeof EntityType];

/** Faction ownership */
export const Faction = {
  PLAYER_1: 'player_1',
  PLAYER_2: 'player_2',
  NEUTRAL_AI: 'neutral_ai',
} as const;

export type FactionValue = typeof Faction[keyof typeof Faction];

/** Base entity shared by units, buildings, resource nodes */
export interface BaseEntity {
  id: string;
  type: EntityTypeValue;
  position: Vector3;
  faction: FactionValue;
  hp: number;
  maxHp: number;
}

// ---- Unit Types --------------------------------------------------

export const UnitType = {
  WORKER: 'worker' as const,
  WARRIOR: 'warrior' as const,
  ARCHER: 'archer' as const,
  SAPPER: 'sapper' as const,
};

export type UnitTypeValue = keyof typeof UnitType | Lowercase<keyof typeof UnitType>;

export const ActionState = {
  IDLE: 'idle',
  MOVING: 'moving',
  GATHERING: 'gathering',
  ATTACKING: 'attacking',
  RETURNING: 'returning',
} as const;

export type ActionStateValue = typeof ActionState[keyof typeof ActionState];

export interface Inventory {
  wood: number;
  gold: number;
}

export interface Unit extends BaseEntity {
  type: typeof EntityType.UNIT;
  unitType: (typeof UnitType)[keyof typeof UnitType] | string; // worker/warrier/archer/sapper
  target?: Vector3 | null;          // destination or null = idle
  action: ActionStateValue;         // current behavior state
  inventory: Inventory;              // carried resources per trip
  attackDamage?: number;             // melee/ranged damage value
  attackRange?: number;              // combat range in world units
  path?: Vector3[];                  // computed A* path waypoints
  moveSpeed?: number;                // movement speed (units/sec)
  gatherRate?: {                     // gathering config
    woodPerSecond?: number;
    goldPerSecond?: number;
  };
  /** Return-to-base depot where dropped-off resources go */
  baseId?: string;                   // building id to return to when full
  maxInventoryCapacity?: number;      // total items before returning home
}

// ---- Building Types -----------------------------------------------

export const BuildingType = {
  TOWN_CENTER: 'towncenter',
  BARRACKS: 'barracks',
  BOW_CASERNE: 'bow_caserne',
  MINE_FORTRESS: 'mine_fortress',
  WATCHTOWER: 'watchtower',
  FORTRESS: 'fortress',
  MILL: 'mill',
} as const;

export type BuildingTypeValue = typeof BuildingType[keyof typeof BuildingType];

/** An item queued for production by a building */
export interface ProductionItem {
  name: string;                      // e.g., "worker", "warrior"
  costWood: number;
  costGold: number;
  buildTimeSeconds: number;           // how long until complete
  elapsedSeconds: number;             // progress so far
  completedAt?: number;               // timestamp when finished
}

export interface Building extends BaseEntity {
  type: typeof EntityType.BUILDING;
  buildingType: BuildingTypeValue;   // town center, barracks, etc.
  productionQueue: ProductionItem[];  // things being built right now
  researchProgress: Record<string, number>;  // tech upgrade tracking (name → %)
  isUnderConstruction?: boolean;     // true while initial placement animates
}

// ---- Resource Node Types ------------------------------------------

export const ResourceType = {
  GOLD_MINE: 'gold_mine' as const,
  WOOD_FOREST: 'wood_forest' as const,
};

export type ResourceTypeValue = typeof ResourceType[keyof typeof ResourceType];

export interface ResourceNode extends BaseEntity {
  type: typeof EntityType.RESOURCE_NODE;
  resourceType: ResourceTypeValue;     // gold or wood source
  amountRemaining: number;            // depletion counter
  activeGatherers: Set<string>;       // unit ids currently harvesting here
  radius?: number;                    // interaction zone radius in world units
}

// ---- GameState Top-Level Store Interface ---------------------------

export interface Resources {
  wood: number;
  gold: number;
}

export interface TurnState {
  turnCount: number;
  tickTimestampMs: number;
}

export interface PhaseConfig {
  phase: 'menu' | 'playing' | 'paused' | 'gameover';
  winner?: FactionValue;
}

export interface UnitSelection {
  selectedUnitIds: string[];
  cursorPosition?: Vector3 | null;    // last mouse-down position on ground plane
}

export interface PathfindingGrid {
  gridSize: number;                     // NxN grid dimensions
  cellSize: number;                     // meters per cell
  obstacles: Map<string, Vector3[]>;   // building positions that block cells
  /** Cached path results keyed by startId + targetId hash */
  cachedPaths: Map<string, Vector3[]>;
}
