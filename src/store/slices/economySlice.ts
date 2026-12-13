/**
 * #35: economySlice slice — resources, production queues, research.
 * Extracted verbatim from the former gameStore god object; behaviour unchanged.
 */
import type { GameState, SliceCreator, SliceDeps } from '../state'
import type { Building } from '../../types'
import { QUEUE_CAP, canAffordUnit, canProduce, canTrainUnit, refundForUnit, unitCost } from '../../systems/ProductionLogic'
import { techUiSnapshot } from '../../systems/TechTreeSystem'

export type EconomySlice = Pick<GameState, 'playerResources' | 'aiResources' | 'tech' | 'techUi' | 'gatherGold' | 'gatherWood' | 'creditFaction' | 'payForFaction' | 'spendGold' | 'spendWood' | 'queueProduction' | 'cancelQueueItem' | 'startResearch'>

export const createEconomySlice = (deps: SliceDeps): SliceCreator<EconomySlice> =>
  (set, get) => ({
    // ---- State ----
    playerResources: { wood: 0, gold: 0 },
    // #75: AI-owned resource pools (faction → balance), lazily created on
    // first credit. seedWorld()/resetMatch() manage the starting purse.
    aiResources: {},
    tech: deps.techSystem,
    techUi: techUiSnapshot(deps.techSystem.getState()),

    // ---- Actions ----
    gatherGold(amount) {
      set((s) => ({ playerResources: { ...s.playerResources, gold: s.playerResources.gold + amount } }))
    },

    gatherWood(amount) {
      set((s) => ({ playerResources: { ...s.playerResources, wood: s.playerResources.wood + amount } }))
    },

    /** #75: credit resources to the pool `faction` spends from — routes
     *  player_1 to playerResources (gatherGold/gatherWood, unchanged) and
     *  AI factions to their aiResources entry. Used by gatherer deposits
     *  (any faction) and the match-starting grants. */
    creditFaction(faction, wood, gold) {
      if (faction === 'player_1') {
        if (wood > 0) get().gatherWood(wood)
        if (gold > 0) get().gatherGold(gold)
        return
      }
      set((s) => {
        const cur = s.aiResources[faction] ?? { wood: 0, gold: 0 }
        return { aiResources: { ...s.aiResources, [faction]: { wood: cur.wood + wood, gold: cur.gold + gold } } }
      })
    },

    /** #75: check-and-deduct a unit cost for `faction` — the same checks
     *  queueProduction applies to the player (canProduce + canAffordUnit).
     *  Returns false (nothing deducted) when unaffordable; the AI's
     *  production wallet (AISystem.enqueueProduction) is built on this. */
    payForFaction(faction, unitTypeId, buildingType) {
      if (buildingType !== undefined && !canProduce(buildingType, unitTypeId)) return false
      const cost = unitCost(unitTypeId)
      if (!cost) return false
      if (faction === 'player_1') {
        if (!canAffordUnit(get().playerResources, unitTypeId)) return false
        if (cost.gold > 0 && !get().spendGold(cost.gold)) return false
        if (cost.wood > 0 && !get().spendWood(cost.wood)) return false
        return true
      }
      const res = get().aiResources[faction] ?? { wood: 0, gold: 0 }
      if (!canAffordUnit(res, unitTypeId)) return false
      set((s) => {
        const cur = s.aiResources[faction] ?? { wood: 0, gold: 0 }
        return { aiResources: { ...s.aiResources, [faction]: { wood: cur.wood - cost.wood, gold: cur.gold - cost.gold } } }
      })
      return true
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
      // Partial refund (#10) — #75: symmetric. The refund goes to the pool
      // of the faction that owns the building (player_1 → playerResources,
      // AI → aiResources); AI cancels no longer mint player resources.
      const refund = refundForUnit(item.unitTypeId ?? 'warrior')
      if (refund.gold > 0 || refund.wood > 0) {
        get().creditFaction(building.faction, refund.wood, refund.gold)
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
