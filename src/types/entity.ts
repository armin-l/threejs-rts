// ============================================================
// Entity type definitions for Three.js RTS game world
// ============================================================

import type { BuildingTypeValue } from './index'

/** Position vector (XZ plane) */
export interface Vec2 {
  x: number;
  z: number;
}

/** UnitEntity – rendered from the unit silhouette recipe (#26) */
export interface IUnitEntity {
  id: string;
  position: Vec2;
  name?: string;
  /** Silhouette kind (#26); defaults to 'worker' when absent. */
  unitType?: 'worker' | 'lumberjack' | 'warrior' | 'archer' | 'sapper';
}

/** BuildingEntity – composed from the per-type silhouette recipe (#23) */
export interface IBuildingEntity {
  id: string;
  position: Vec2;
  name?: string;
  /** Silhouette recipe key; scaffolding defaults to a keep. */
  buildingType?: BuildingTypeValue;
}

/** ResourceNode – #25: tree cluster (wood) or golden crystals (gold) */
export interface IResourceNode {
  id: string;
  position: Vec2;
  /** Matches the store's ResourceNode.resourceType ('gold' | 'wood'). */
  resourceType?: 'gold' | 'wood';
  amount?: number;
}

/** Ground tile info for GridMap cells */
export interface IGTileInfo {
  row: number;       // Y grid line index (0..GRID_SIZE-1)
  col: number;       // X grid line index (0..GRID_SIZE-1)
  occupiedBy?: string; // entity ID occupying this cell
}
