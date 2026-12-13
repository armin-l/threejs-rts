/**
 * #35: matchSlice slice — match lifecycle, phase, AI roster, hotkey dispatch.
 * Extracted verbatim from the former gameStore god object; behaviour unchanged.
 */
import type { GameState, SliceCreator, SliceDeps, WorldHandles } from '../state'
import { BUILD_ACTION_TYPES } from '../state'
import { AISystem } from '../../systems/AISystem'
import { resolveBinding } from '../../systems/SettingsSystem'
import { techUiSnapshot } from '../../systems/TechTreeSystem'
import { TerrainGenerator } from '../../systems/TerrainGenerator'
import { seedWorld } from '../seedWorld'

export type MatchSlice = Pick<GameState, 'turnState' | 'phaseConfig' | 'matchElapsedSeconds' | 'timeLimitSeconds' | 'aiSystems' | 'aiDifficulty' | 'pathfinder' | 'pathGrid' | 'terrain' | 'visibilitySets' | 'visibilityVersion' | 'resetMatch' | 'startMatch' | 'handleKey'>

export const createMatchSlice = (deps: SliceDeps, world: WorldHandles): SliceCreator<MatchSlice> =>
  (set, get) => ({
    // ---- State ----
    matchElapsedSeconds: 0,
    // #71: mirror the system's limit at boot (harness StoreOptions path);
    // startMatch()/resetMatch() keep it in sync.
    timeLimitSeconds: deps.winConditionSystem.getTimeLimitSeconds(),
    turnState: { turnCount: 0, tickTimestampMs: Date.now() },
    // #19: The app boots into the menu phase (startInMenu); bare stores
    // (unit tests, sim harness) keep the instant 'playing' start. In the menu
    // phase tickTurn() is frozen — nothing simulates until Start is clicked.
    phaseConfig: { phase: deps.startInMenu ? ('menu' as const) : ('playing' as const) },
    pathGrid: deps.basePathfinder.toPublic(),
    terrain: world.terrain,
    aiSystems: world.aiSystems,
    aiDifficulty: world.aiSystems[0]?.difficulty ?? 'normal',
    pathfinder: deps.basePathfinder,
    // #80: fog-of-war state — published by resetMatch()/tickTurn(), consumed
    // by the render layers + minimap (visibilityVersion = re-render trigger).
    visibilitySets: new Map(),
    visibilityVersion: 0,

    // ---- Actions ----
    /** #18: Full match restart — systems forget match history, the world is
     *  re-seeded; settings and terrain (map) are kept. */
    resetMatch() {
      deps.winConditionSystem.reset()
      deps.techSystem.reset()
      deps.combatSystem.reset()
      deps.visibilityTracker.reset() // #80: fresh fog-of-war state per match
      for (const ai of world.aiSystems) ai.reset()
      // Rebuild the pathfinding grid from the (kept) terrain — stale building
      // blocks from the ended match would otherwise leak into the new one.
      deps.basePathfinder.reset()
      world.terrain.applyToPathfinder(deps.basePathfinder)
      deps.matchLogSystem.startMatch()
      set({
        entitiesById: new Map(),
        entityVersion: 0, // #36
        playerResources: { wood: 0, gold: 0 },
        matchElapsedSeconds: 0,
        // #75: AI resource pools start empty — seedWorld() below grants
        // the fresh starting purse (no carry-over across matches).
        aiResources: {},
        // #71: republish the (possibly menu-changed) limit — restarts keep it.
        timeLimitSeconds: deps.winConditionSystem.getTimeLimitSeconds(),
        unitFlashes: {},
        projectiles: [], // #47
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
        techUi: techUiSnapshot(deps.techSystem.getState()),
        // #19: roster/terrain may have been swapped by startMatch() before
        // this reset ran — publish the current closure values.
        aiSystems: world.aiSystems,
        aiDifficulty: world.aiSystems[0]?.difficulty ?? 'normal',
        pathGrid: deps.basePathfinder.toPublic(),
        terrain: world.terrain,
      })
      seedWorld(get())
      // #80: full visibility rebuild for the freshly seeded roster — the
      // tracker starts empty, so one sync() covers every entity.
      deps.visibilityTracker.sync(get().entitiesById.values())
      set({
        visibilitySets: deps.visibilityTracker.snapshot(),
        visibilityVersion: get().visibilityVersion + 1,
      })
    },

    /** #19: Start a fresh match from the main menu. Adjusts the closure
     *  roster/terrain first, then reuses the full resetMatch() machinery.
     *  Custom AI rosters (sim harness) are never replaced. */
    startMatch(opts) {
      const difficulty = opts?.difficulty
      if (difficulty && !deps.hasCustomAi) world.aiSystems = [new AISystem(difficulty)]
      // #79: seed AND/OR map size may change — regenerate the terrain and
      // resize the pathfinder grid together so both stay in lockstep.
      const seed = opts?.seed
      const mapSize = opts?.mapSize
      const nextSeed = seed !== undefined && Number.isFinite(seed) ? Math.trunc(seed) : world.terrain.seed
      const nextSize = mapSize !== undefined && Number.isFinite(mapSize) && mapSize > 0
        ? Math.trunc(mapSize)
        : world.terrain.gridSize
      if (nextSeed !== world.terrain.seed || nextSize !== world.terrain.gridSize) {
        world.terrain = new TerrainGenerator(nextSize, 1, nextSeed)
        deps.basePathfinder.resize(nextSize)
      }
      // #71: the main menu passes an explicit time limit (null = "Aus");
      // an absent option keeps the limit from store creation (harness).
      if (opts?.timeLimitSeconds !== undefined) {
        deps.winConditionSystem.setTimeLimit(opts.timeLimitSeconds ?? undefined)
      }
      get().resetMatch()
    },

    handleKey(pressedKey, mods) {
      const action = resolveBinding(get().settings.settings.keybindings, pressedKey)
      if (action === 'pause') {
        set((state) => {
          // #33: pure transition — publish a fresh root reference instead
          // of mutating the live state object and returning it unchanged.
          const phase = state.phaseConfig.phase
          if (phase === 'playing') return { ...state, phaseConfig: { ...state.phaseConfig, phase: 'paused' } }
          if (phase === 'paused') return { ...state, phaseConfig: { ...state.phaseConfig, phase: 'playing' } }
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
  })
