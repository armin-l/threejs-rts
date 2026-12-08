// ============================================================
// Entity type definitions for Three.js RTS game world
// ============================================================

import type { BuildingTypeValue } from './index'

/** Position vector (XZ plane) */
export interface Vec2 {
  x: number;
  z: number;
}

/** UnitEntity – rendered as a blue cylinder */
export interface IUnitEntity {
  id: string;
  position: Vec2;
  name?: string;
}

/** BuildingEntity – composed from the per-type silhouette recipe (#23) */
export interface IBuildingEntity {
  id: string;
  position: Vec2;
  name?: string;
  /** Silhouette recipe key; scaffolding defaults to a keep. */
  buildingType?: BuildingTypeValue;
}

/** ResourceNode – rendered as a gold sphere */
export interface IResourceNode {
  id: string;
  position: Vec2;
  resourceType?: ResourceType;
  amount?: number;
}

export enum ResourceType {
  Gold = 'gold',
  Crystal = 'crystal',
  Oil = 'oil',
}

/** Ground tile info for GridMap cells */
export interface IGTileInfo {
  row: number;       // Y grid line index (0..GRID_SIZE-1)
  col: number;       // X grid line index (0..GRID_SIZE-1)
  occupiedBy?: string; // entity ID occupying this cell
}
