/**
 * #35: simulationSlice — the tickTurn orchestrator.
 * The nine simulation phases live in simulationPhases.ts /
 * simulationWarPhases.ts; tickTurn keeps guards, dt and the turn bookkeeping.
 */
import type { GameState, SliceCreator, SliceDeps, WorldHandles } from '../state'
import type { TickCtx } from './simulationPhases'
import { movementPhase, separationPhase, autoGatherPhase, gatheringPhase, techPhase, regenPhase, nudgeUnitsOutOfBlockedCells } from './simulationPhases'
import { combatPhase, projectilePhase, corpseSweepPhase, aiPhase, constructionPhase, productionPhase, winConditionPhase } from './simulationWarPhases'

export type SimulationSlice = Pick<GameState, 'unitFlashes' | 'projectiles' | 'tickTurn'>

export const createSimulationSlice = (deps: SliceDeps, world: WorldHandles): SliceCreator<SimulationSlice> =>
  (set, get) => ({
    // ---- State ----
    unitFlashes: {},
    projectiles: [], // #47

    // ---- Actions ----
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

      const ctx: TickCtx = { get, set, dt, prev, deps, world }
      movementPhase(ctx)
      // #68: soft separation on post-advance positions — groups fanning out
      // on a shared destination and gatherers spreading around a node no
      // longer collapse into one stack; the end-of-tick nudge sweep repairs
      // any push into a blocked cell.
      separationPhase(ctx)
      autoGatherPhase(ctx)
      gatheringPhase(ctx)
      techPhase(ctx)
      regenPhase(ctx) // #65: idle units recover HP — before the war phases
      combatPhase(ctx)
      projectilePhase(ctx) // #47: land arrows whose flight time elapsed
      corpseSweepPhase(ctx)
      constructionPhase(ctx) // #64: sites rise before the AI/production acts
      aiPhase(ctx)
      productionPhase(ctx)
      // #67: mid-tick placement (constructionPhase/aiPhase) can block a cell
      // under a unit AFTER movementPhase validated; this end-of-tick sweep
      // restores the invariant so no tick ever ends with a unit inside a wall.
      nudgeUnitsOutOfBlockedCells(ctx)
      winConditionPhase(ctx)

      // #80: incremental fog-of-war sync — only spawned/moved/demolished
      // entities cost footprint work; the version bump fires only when a set
      // actually changes, so render layers re-render on roster-like cadence
      // instead of per tick. Skipped entirely while the toggle is off: the
      // consumed state is then read by nobody (layers render everything,
      // the overlay returns null), so fog-off matches pay no per-tick cost.
      if (get().settings.settings.graphics.fogOfWar) {
        if (deps.visibilityTracker.sync(prev.entitiesById.values())) {
          set({
            visibilitySets: deps.visibilityTracker.snapshot(),
            visibilityVersion: get().visibilityVersion + 1,
          })
        }
      }

      set((state) => ({
        turnState: {
          turnCount: state.turnState.turnCount + 1,
          tickTimestampMs: Date.now(),
        },
      }))
    },
  })
