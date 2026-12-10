/**
 * #35: commandSlice slice — selection, orders, control groups, camera focus.
 * Extracted verbatim from the former gameStore god object; behaviour unchanged.
 */
import type { GameState, SliceCreator, SliceDeps } from '../state'
import type { Building, Unit } from '../../types'
import { resolveOrders } from '../../systems/CommandSystem'
import { PRODUCIBLE_UNITS } from '../../systems/ProductionLogic'

export type CommandSlice = Pick<GameState, 'selection' | 'controlGroups' | 'cameraFocus' | 'setTarget' | 'moveUnit' | 'clearTargets' | 'attackUnit' | 'rightClickCommand' | 'selectUnits' | 'selectUnitsInArea' | 'selectBuilding' | 'deselectAll' | 'assignControlGroup' | 'recallControlGroup' | 'gotoBase' | 'setCameraFocus' | 'clearCameraFocus' | 'spawnSelected'>

export const createCommandSlice = (deps: SliceDeps): SliceCreator<CommandSlice> =>
  (set, get) => ({
    // ---- State ----
    selection: { selectedUnitIds: [] },
    controlGroups: {},
    cameraFocus: null,

    // ---- Actions ----
    setTarget(unitId, target) {
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (!e || !('target' in e)) return state

        const u = e as Unit
        u.target = target ? { ...target } : null
        u.path = target ? deps.basePathfinder.findPath(u.position, target) : []
        u.action = 'moving'
        return { ...state } // #33: fresh root reference
      })
    },

    moveUnit(unitId, target, targetNodeId) {
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (!e || !('target' in e)) return state
        const u = e as Unit
        u.target = { ...target }
        u.targetNodeId = targetNodeId
        // #8: an explicit ground move (no node) must not be undone by the
        // #5 auto-gather pass once the unit arrives and goes idle.
        u.noAutoGather = targetNodeId === undefined
        u.path = deps.basePathfinder.findPath(u.position, target)
        u.action = 'moving'
        return { ...state } // #33: fresh root reference
      })
      deps.soundSystem.play('move')
    },

    clearTargets() {
      set((state) => {
        for (const raw of state.entitiesById.values()) {
          if ('type' in raw && raw.type === 'unit') {
            const u = raw as Unit
            u.target = null
            u.action = 'idle'
            u.path = []
          }
        }
        return { ...state } // #33: fresh root reference
      })
    },

    attackUnit(unitId, targetId) {
      const source = get().entitiesById.get(unitId)
      const target = get().entitiesById.get(targetId)
      if (!source || !('target' in source) || !target) return false
      if (target.faction === source.faction) {
        // #12: allies cannot be attacked — reject with feedback sound.
        deps.soundSystem.play('error')
        return false
      }
      set((state) => {
        const e = state.entitiesById.get(unitId)
        if (!e || !('target' in e)) return state
        const u = e as Unit
        const t = state.entitiesById.get(targetId)
        if (!t) return state
        u.target = { ...t.position }
        u.targetId = targetId
        u.path = deps.basePathfinder.findPath(u.position, t.position)
        u.action = 'attacking'
        return { ...state } // #33: fresh root reference
      })
      return true
    },

    rightClickCommand(target) {
      const orders = resolveOrders(get().selection.selectedUnitIds, get().entitiesById, target)
      for (const o of orders) {
        if (o.kind === 'attack') get().attackUnit(o.unitId, o.targetId)
        else if (o.kind === 'gather') get().moveUnit(o.unitId, o.position, o.nodeId)
        else get().moveUnit(o.unitId, o.position)
      }
      if (orders.length === 0 && target.kind === 'ground') {
        // #10: right-clicking the ground with a building selected (and no
        // units ordered) sets that building's rally point — classic RTS.
        const selB = get().selection.selectedBuildingId
        if (selB) {
          get().setRallyPoint(selB, { x: target.position.x, y: 0, z: target.position.z })
        }
      }
      return orders.length
    },

    selectUnits(ids, additive = false) {
      // #7: shift-click adds to the current selection instead of replacing.
      const prev = additive ? get().selection.selectedUnitIds : []
      const merged = [...prev]
      for (const id of ids) if (!merged.includes(id)) merged.push(id)
      set({ selection: { selectedUnitIds: merged, selectedBuildingId: undefined } })
      if (merged.length > 0) deps.soundSystem.play('select')
    },

    selectUnitsInArea(center, radius, additive = false, faction) {
      const ids: string[] = []
      for (const e of get().entitiesById.values()) {
        if (e.type !== 'unit') continue
        // #7/#9: area selection can be restricted to one faction so the
        // player never accidentally commands enemy units.
        if (faction && e.faction !== faction) continue
        const d = Math.hypot(e.position.x - center.x, e.position.z - center.z)
        if (d <= radius) ids.push(e.id)
      }
      const prev = additive ? get().selection.selectedUnitIds : []
      const merged = [...prev]
      for (const id of ids) if (!merged.includes(id)) merged.push(id)
      set({ selection: { selectedUnitIds: merged, selectedBuildingId: undefined } })
      if (merged.length > 0) deps.soundSystem.play('select')
      return merged
    },

    selectBuilding(id) {
      const e = get().entitiesById.get(id)
      if (!e || e.type !== 'building') return
      set({ selection: { selectedUnitIds: [], selectedBuildingId: id } })
      deps.soundSystem.play('select')
    },

    deselectAll() {
      set({ selection: { selectedUnitIds: [], selectedBuildingId: undefined }, rallyMode: null })
    },

    assignControlGroup(n) {
      // Only the player's own units can be grouped.
      const ids = get().selection.selectedUnitIds.filter((id) => {
        const e = get().entitiesById.get(id)
        return e !== undefined && e.type === 'unit' && e.faction === 'player_1'
      })
      set((state) => ({ controlGroups: { ...state.controlGroups, [n]: ids } }))
    },

    recallControlGroup(n) {
      const ids = (get().controlGroups[n] ?? []).filter((id) => {
        const e = get().entitiesById.get(id)
        return (
          e !== undefined && e.type === 'unit' && e.faction === 'player_1' && e.hp > 0
        )
      })
      if (ids.length > 0) {
        get().selectUnits(ids)
        // Camera jumps to the group centroid.
        let sx = 0
        let sz = 0
        for (const id of ids) {
          const e = get().entitiesById.get(id)
          if (e) {
            sx += e.position.x
            sz += e.position.z
          }
        }
        get().setCameraFocus({ x: sx / ids.length, z: sz / ids.length })
      }
      return ids
    },

    gotoBase() {
      const tc = [...get().entitiesById.values()].find(
        (e) =>
          e.type === 'building' &&
          e.faction === 'player_1' &&
          (e as Building).buildingType === 'towncenter',
      )
      if (!tc) return
      get().selectBuilding(tc.id)
      get().setCameraFocus({ x: tc.position.x, z: tc.position.z })
    },

    setCameraFocus(pos) {
      set(() => ({ cameraFocus: { ...pos } }))
    },

    clearCameraFocus() {
      set(() => ({ cameraFocus: null }))
    },

    spawnSelected(index) {
      const bId = get().selection.selectedBuildingId
      if (!bId) return null
      const b = get().entitiesById.get(bId)
      if (!b || b.type !== 'building') return null
      const options = PRODUCIBLE_UNITS[(b as Building).buildingType]
      if (!options || index < 0 || index >= options.length) return null
      const unitType = options[index]
      return get().queueProduction(bId, unitType) ? unitType : null
    },
  })
