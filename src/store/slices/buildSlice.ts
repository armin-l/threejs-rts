/**
 * #35: buildSlice slice — build mode, ghost, rally points, placement.
 * Extracted verbatim from the former gameStore god object; behaviour unchanged.
 */
import type { GameState, SliceCreator, SliceDeps } from '../state'
import { BUILD_COST, canAfford, evaluatePlacement, isBuildable } from '../../systems/BuildMenuLogic'

export type BuildSlice = Pick<GameState, 'buildMode' | 'rallyPoints' | 'rallyMode' | 'buildGhost' | 'lastPlacementReject' | 'setBuildMode' | 'placeBuilding' | 'updateBuildGhost' | 'clearBuildGhost' | 'setRallyPoint' | 'setRallyMode'>

export const createBuildSlice = (deps: SliceDeps): SliceCreator<BuildSlice> =>
  (set, get) => ({
    // ---- State ----
    buildMode: null,
    rallyPoints: {},
    rallyMode: null,
    buildGhost: null,
    lastPlacementReject: null,

    // ---- Actions ----
    setBuildMode(type) {
      // Rally placement and build mode are mutually exclusive (#10).
      // #21: (dis)arming build mode also clears the ghost preview.
      set(() => ({ buildMode: type, rallyMode: null, buildGhost: null, lastPlacementReject: null }))
    },

    placeBuilding(type, position) {
      // #21: every rejection records a marker so the UI can flash red.
      const reject = (): null => {
        // #29: every placement rejection gets an audible thud (the red
        // flash marker stays — sound + flash together).
        deps.soundSystem.play('place_invalid')
        set(() => ({ lastPlacementReject: { cell: { ...position }, at: Date.now() } }))
        return null
      }
      if (!isBuildable(type)) return reject()
      if (!canAfford(get().playerResources, type)) return reject()

      const cost = BUILD_COST[type]
      get().spendWood(cost.wood)
      get().spendGold(cost.gold)

      const id = get().addBuilding({ buildingType: type, position })
      if (id === null) {
        // Placement failed (occupied/out of bounds) — refund the spend
        get().gatherWood(cost.wood)
        get().gatherGold(cost.gold)
        return reject()
      }
      return id
    },

    /** #21: hover tracking for the build ghost. Snaps to the cell centre and
     *  only publishes when the cell or the verdict changed — pointermove
     *  fires ~60Hz, the store must not churn on every event. */
    updateBuildGhost(position) {
      const type = get().buildMode
      if (!type) {
        if (get().buildGhost) set(() => ({ buildGhost: null }))
        return
      }
      const cell = deps.basePathfinder.toGrid(position)
      if (!cell) {
        get().clearBuildGhost()
        return
      }
      const [row, col] = cell
      const cs = deps.basePathfinder.cellSize
      const centre = { x: col * cs + cs / 2, y: 0, z: row * cs + cs / 2 }
      const prev = get().buildGhost
      if (prev && prev.cell.x === centre.x && prev.cell.z === centre.z) return
      const verdict = evaluatePlacement(type, centre, get().playerResources, (p) => deps.placementSystem.canPlace(p))
      set(() => ({ buildGhost: { cell: centre, ok: verdict.ok, reason: verdict.reason } }))
    },

    clearBuildGhost() {
      if (get().buildGhost) set(() => ({ buildGhost: null }))
    },

    setRallyPoint(buildingId, position) {
      // #29: audible confirmation that the rally point moved.
      deps.soundSystem.play('rally')
      set((state) => ({ rallyPoints: { ...state.rallyPoints, [buildingId]: { ...position } } }))
    },

    setRallyMode(buildingId) {
      // Rally placement and build mode are mutually exclusive (#10).
      set(() => ({ rallyMode: buildingId, buildMode: null }))
    },
  })
