/**
 * GAME STORE — composition root (#35).
 *
 * The former god object is split into slices under ./slices/:
 *   entitySlice     — entities, damage/heal, win evaluation
 *   commandSlice    — selection, orders, control groups, camera focus
 *   economySlice    — resources, production queues, research
 *   settingsSlice   — settings / match-log / sound systems + UI toggles
 *   buildSlice      — build mode, ghost, rally points, placement
 *   matchSlice      — match lifecycle (reset/start), phase, AI roster, hotkeys
 *   simulationSlice — tickTurn orchestration (phases in sim*Phases.ts)
 *
 * createGameStore keeps the exact public shape: ReturnType<typeof createGameStore>
 * is unchanged, so the app and all tests keep working without import changes.
 */
import { create } from 'zustand'
import { AStarPathfinder } from '../systems/AStarPathfinder'
import { GatheringSystem } from '../systems/GatheringSystem'
import { PlacementSystem } from '../systems/PlacementSystem'
import { CombatSystem } from '../systems/CombatSystem'
import { WinConditionSystem } from '../systems/WinConditionSystem'
import { AISystem } from '../systems/AISystem'
import { TerrainGenerator } from '../systems/TerrainGenerator'
import { TechTreeSystem } from '../systems/TechTreeSystem'
import { SoundSystem } from '../systems/SoundSystem'
import { SettingsSystem } from '../systems/SettingsSystem'
import { MatchLogSystem } from '../systems/MatchLogSystem'
import { VisibilityTracker } from '../systems/VisibilitySystem'
import type { StorageLike } from '../systems/SettingsSystem'
import type { GameState, SliceDeps, WorldHandles, StoreOptions } from './state'
import { createEntitySlice } from './slices/entitySlice'
import { createCommandSlice } from './slices/commandSlice'
import { createEconomySlice } from './slices/economySlice'
import { createSettingsSlice } from './slices/settingsSlice'
import { createBuildSlice } from './slices/buildSlice'
import { createMatchSlice } from './slices/matchSlice'
import { createSimulationSlice } from './slices/simulationSlice'

export function createGameStore(storage?: StorageLike, options?: StoreOptions) {
  // #79: map size is a store option (default 50 — historical size the tests
  // and the sim harness are calibrated against; the main menu passes the
  // 64/96/128 presets through startMatch).
  const mapSize = options?.mapSize ?? 50
  const basePathfinder = new AStarPathfinder({ gridSize: mapSize, cellSize: 1 })
  const world: WorldHandles = {
    terrain: new TerrainGenerator(mapSize, 1, options?.terrainSeed ?? 1337),
    aiSystems: options?.aiSystems ?? [new AISystem('normal')],
  }
  world.terrain.applyToPathfinder(basePathfinder)
  const gatheringSystem = new GatheringSystem()
  const placementSystem = new PlacementSystem(basePathfinder)
  const combatSystem = new CombatSystem()
  const winConditionSystem = new WinConditionSystem({ timeLimitSeconds: options?.timeLimitSeconds })
  const techSystem = new TechTreeSystem()
  const soundSystem = new SoundSystem()
  const settingsSystem = new SettingsSystem(storage)
  const matchLogSystem = new MatchLogSystem(storage)
  // #80: fog-of-war visibility tracker — one per store (test isolation).
  const visibilityTracker = new VisibilityTracker()
  // Keep the sound system in sync with loaded settings
  soundSystem.muted = settingsSystem.settings.sound.muted
  soundSystem.volume = settingsSystem.settings.sound.volume

  const deps: SliceDeps = {
    basePathfinder,
    gatheringSystem,
    placementSystem,
    combatSystem,
    winConditionSystem,
    techSystem,
    soundSystem,
    settingsSystem,
    matchLogSystem,
    visibilityTracker,
    hasCustomAi: options?.aiSystems !== undefined,
    startInMenu: options?.startInMenu ?? false,
  }

  return create<GameState>((set, get) => ({
    ...createEntitySlice(deps)(set, get),
    ...createCommandSlice(deps)(set, get),
    ...createEconomySlice(deps)(set, get),
    ...createSettingsSlice(deps)(set, get),
    ...createBuildSlice(deps)(set, get),
    ...createMatchSlice(deps, world)(set, get),
    ...createSimulationSlice(deps, world)(set, get),
  }))
}

/** Singleton store instance used by the app + game loop.
 *  #19: the app boots into the main menu; the simulation stays frozen
 *  until the player clicks Start. Bare stores (tests, sim harness) keep
 *  the instant 'playing' start. */
export const gameStore = createGameStore(undefined, { startInMenu: true })

export type { GameState, StoreOptions } from './state'
