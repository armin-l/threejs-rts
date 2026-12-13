/**
 * #35: entitySlice slice — entities, damage/heal, win evaluation.
 * Extracted verbatim from the former gameStore god object; behaviour unchanged.
 */
import type { GameState, SliceCreator, SliceDeps } from '../state'
import { defaultInventory, DEFAULT_NODE_AMOUNT, MAX_INVENTORY_CAPACITY, MOVE_SPEED, uid } from '../state'
import type { Building, FactionValue, ResourceNode, Unit } from '../../types'
import { BUILDING_HP, BUILD_SECONDS, SITE_HP_FRACTION } from '../../systems/BuildMenuLogic'

export type EntitySlice = Pick<GameState, 'entitiesById' | 'entityVersion' | 'addUnit' | 'addBuilding' | 'addResourceNode' | 'removeUnit' | 'updatePosition' | 'takeDamage' | 'heal' | 'evaluateWin'>

export const createEntitySlice = (deps: SliceDeps): SliceCreator<EntitySlice> =>
  (set, get) => ({
    // ---- State ----
    entitiesById: new Map(),
    entityVersion: 0, // #36: roster-change counter (see state.ts)

    // ---- Actions ----
    addUnit(opts = {}) {
      const id = uid()
      const unitType = opts.unitType || 'worker'
      const faction: FactionValue = opts.faction || 'player_1'
      const position = opts.position ?? { x: 0, y: 0, z: 0 }

      // #62: tech bonuses belong to player_1 only — the AI never researches,
      // so it must not receive free HP from the player's tech tree.
      const techBonus = faction === 'player_1' ? deps.techSystem.bonuses().unitHpBonus : 0

      const unit: Unit = {
        id,
        type: 'unit',
        unitType,
        faction,
        position: { ...position },
        hp: opts.hp ?? 100,
        maxHp: (opts.maxHp ?? 100) + techBonus,
        action: 'idle',
        inventory: defaultInventory(),
        target: null,
        path: [],
        moveSpeed: MOVE_SPEED,
        attackDamage: opts.attackDamage,
        attackRange: opts.attackRange,
        baseId: opts.baseId,
        maxInventoryCapacity: MAX_INVENTORY_CAPACITY,
        gatherRate: opts.gatherRate,
      }

      set((state) => {
        const next = { ...state }
        next.entitiesById.set(id, unit)
        next.entityVersion = next.entityVersion + 1 // #36
        return next
      })
      return id
    },

    addBuilding(opts) {
      const id = uid()
      if (!deps.placementSystem.place(id, opts.position)) return null

      const faction = opts.faction ?? 'player_1'
      // #62: defense-tech bonus is player_1-only (see addUnit).
      const techBonus = faction === 'player_1' ? deps.techSystem.bonuses().buildingHpBonus : 0

      const maxHp = BUILDING_HP[opts.buildingType] + techBonus
      // #64: freshly placed buildings are construction sites — 25 % HP
      // (attackable) and no function until construction finishes. The
      // seeder passes `instant: true` for starting bases (they predate
      // the match; no ghost-building window on load).
      const instant = opts.instant === true
      const building: Building = {
        id,
        type: 'building',
        buildingType: opts.buildingType,
        faction,
        position: { ...opts.position },
        hp: instant ? maxHp : Math.max(1, Math.round(maxHp * SITE_HP_FRACTION)),
        maxHp,
        productionQueue: [],
        researchProgress: {},
        state: instant ? 'done' : 'site',
        buildRemaining: instant ? 0 : BUILD_SECONDS[opts.buildingType],
      }

      set((state) => {
        state.entitiesById.set(id, building)
        if (opts.buildingType === 'towncenter') {
          deps.winConditionSystem.markTownCenterOwned(faction)
        }
        deps.matchLogSystem.addEntityEvent('building_placed', building, opts.buildingType)
        return { ...state, entityVersion: state.entityVersion + 1 } // #33 + #36
      })
      return id
    },

    addResourceNode(opts) {
      const id = uid()
      // #46: nodes carry finite reserves (maxAmount feeds the renderer's
      // depletion scale); the gathering pass drains `amount` and removes
      // the node once it hits zero.
      const amount = opts.amount ?? DEFAULT_NODE_AMOUNT
      const node: ResourceNode = {
        id,
        type: 'resource_node',
        resourceType: opts.resourceType,
        amount,
        maxAmount: amount,
        position: { ...opts.position },
        faction: 'neutral_ai',
        hp: 1,
        maxHp: 1,
        ratePerSecond: opts.resourceType === 'gold' ? 5 : 2,
      }
      set((state) => {
        state.entitiesById.set(id, node)
        return { ...state, entityVersion: state.entityVersion + 1 } // #33 + #36
      })
      return id
    },

    removeUnit(id) {
      set((state) => {
        // #33: mutations stay in place — tickTurn's `prev` snapshot shares
        // these objects — but the action now returns a NEW root reference,
        // so subscribers (Scene, panels) update immediately instead of
        // relying on tickTurn's final set({turnState}). Every other
        // mutating action below follows the same pattern.
        state.entitiesById.delete(id)
        state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== id)
        return { ...state, entityVersion: state.entityVersion + 1 } // #33 + #36
      })
    },

    updatePosition(unitId, pos) {
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (e && 'target' in e) {
          (e as Unit).position = { ...pos }
          return { ...state } // #33: fresh root reference
        }
        return state
      })
    },

    takeDamage(id, amount) {
      let dead = false
      set((state) => {
        const e = state.entitiesById.get(id)
        if (!e) return state
        e.hp = Math.max(e.hp - amount, 0)
        dead = e.hp <= 0
        if (dead) {
          state.entitiesById.delete(id)
          state.selection.selectedUnitIds = state.selection.selectedUnitIds.filter((x) => x !== id)
          return { ...state, entityVersion: state.entityVersion + 1 } // #33 + #36
        }
        return { ...state } // #33: fresh root reference
      })
      return dead
    },

    heal(id, amount) {
      set((state) => {
        const e = state.entitiesById.get(id)
        if (!e) return state
        e.hp = Math.min(e.hp + amount, e.maxHp)
        return { ...state } // #33: fresh root reference
      })
    },

    evaluateWin() {
      const s = get()
      // #75: the #16 resource tiebreak now sees the AI pools too — on
      // equal scores the richer faction (player or AI) wins the third.
      const resourcesByFaction: Partial<Record<FactionValue, number>> = {
        player_1: s.playerResources.wood + s.playerResources.gold,
      }
      for (const [f, r] of Object.entries(s.aiResources)) {
        if (r) resourcesByFaction[f as FactionValue] = r.wood + r.gold
      }
      return deps.winConditionSystem.evaluate(s.entitiesById, undefined, {
        elapsedSeconds: s.matchElapsedSeconds,
        resourcesByFaction,
      })
    },
  })
