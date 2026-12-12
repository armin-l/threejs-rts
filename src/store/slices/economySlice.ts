/**
 * #35: economySlice slice — resources, production queues, research.
 * Extracted verbatim from the former gameStore god object; behaviour unchanged.
 */
import type { GameState, SliceCreator, SliceDeps } from '../state'
import type { Building } from '../../types'
import { QUEUE_CAP, canAffordUnit, canProduce, canTrainUnit, refundForUnit, unitCost } from '../../systems/ProductionLogic'
import { techUiSnapshot } from '../../systems/TechTreeSystem'

export type EconomySlice = Pick<GameState, 'playerResources' | 'tech' | 'techUi' | 'gatherGold' | 'gatherWood' | 'spendGold' | 'spendWood' | 'queueProduction' | 'cancelQueueItem' | 'startResearch'>

export const createEconomySlice = (deps: SliceDeps): SliceCreator<EconomySlice> =>
  (set, get) => ({
    // ---- State ----
    playerResources: { wood: 0, gold: 0 },
    tech: deps.techSystem,
    techUi: techUiSnapshot(deps.techSystem.getState()),

    // ---- Actions ----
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

    queueProduction(buildingId, unitTypeId, buildTimeSeconds = 10) {
      const b = get().entitiesById.get(buildingId)
      if (!b || b.type !== 'building') return false
      const building = b as Building
      // #3: production costs resources — charged when queued, refused
      // (with no side effects) when the building cannot make the unit
      // or the player cannot afford it.
      // #64: a construction site can't train anything until it's done.
      if (building.state === 'site') return false
      if (!canProduce(building.buildingType, unitTypeId)) return false
      // #69: production queue cap — at most QUEUE_CAP units in training
      // per building. Refused with no side effects (like the cost gate),
      // with the 'error' cue (the #12 rejection-feedback pattern).
      if (building.productionQueue.length >= QUEUE_CAP) {
        deps.soundSystem.play('error')
        return false
      }
      // #69: population cap — training needs a free pop slot for the
      // faction (base 10 + 5 per finished house, derived from the live
      // roster). In-flight production is never reset; a dead house only
      // blocks NEW training until pop drops below the cap again.
      if (!canTrainUnit(get().entitiesById, building.faction)) {
        deps.soundSystem.play('error')
        return false
      }
      if (!canAffordUnit(get().playerResources, unitTypeId)) return false
      const cost = unitCost(unitTypeId)!
      if (cost.gold > 0 && !get().spendGold(cost.gold)) return false
      if (cost.wood > 0 && !get().spendWood(cost.wood)) return false
      building.productionQueue.push({ unitTypeId, buildTimeSeconds, elapsedSeconds: 0 })
      // Refresh subscribers (queue UI) even while the sim is paused —
      // tickTurn() early-returns when paused, so nothing else re-renders.
      set(() => ({}))
      return true
    },

    cancelQueueItem(buildingId, index) {
      const b = get().entitiesById.get(buildingId)
      if (!b || b.type !== 'building') return false
      const building = b as Building
      const item = building.productionQueue[index]
      // Already-completed items are about to be filtered out — no refund.
      if (!item || item.completedAt !== undefined) return false
      building.productionQueue.splice(index, 1)
      // Partial refund (#10) — only for the player's own buildings; the
      // AI's queues are free and must not mint resources.
      if (building.faction === 'player_1') {
        const refund = refundForUnit(item.unitTypeId ?? 'warrior')
        if (refund.gold > 0) get().gatherGold(refund.gold)
        if (refund.wood > 0) get().gatherWood(refund.wood)
      }
      set(() => ({})) // refresh the queue UI even while paused
      return true
    },

    startResearch(path) {
      const s = get()
      // Exactly one active path at a time (#2, decision (a))
      if (s.tech.getState().activePath !== null) return false
      const tier = s.tech.nextTier(path)
      if (!tier) return false
      // Cost is reserved at start (#2) — no silent drain later
      if (!s.spendGold(tier.costGold)) return false
      if (!s.tech.startResearch(path)) {
        get().gatherGold(tier.costGold) // refund on unexpected failure
        return false
      }
      set((state) => ({ techUi: techUiSnapshot(state.tech.getState()) }))
      deps.matchLogSystem.add('tech_started', 'player_1', `${path} tier ${tier.tier} started`)
      return true
    },
  })
