import { describe, it, expect, beforeEach } from 'vitest'
import * as React from 'react'
import { render, cleanup } from '@testing-library/react'
import {
  BUILDABLE_TYPES,
  BUILD_COST,
  canAfford,
  isBuildable,
} from '../src/systems/BuildMenuLogic'
import { createGameStore, gameStore } from '../src/store/gameStore'
import { BuildMenu } from '../src/components/BuildMenu'
import { buildingLabel } from '../src/systems/Labels'

const pos = (x: number, z: number) => ({ x, y: 0, z })

describe('BuildMenuLogic (pure)', () => {
  it('towncenter is NOT buildable from scratch', () => {
    expect(isBuildable('towncenter')).toBe(false)
    expect(BUILDABLE_TYPES).not.toContain('towncenter')
  })

  it('every buildable type has a positive cost', () => {
    for (const t of BUILDABLE_TYPES) {
      const c = BUILD_COST[t]
      expect(c.wood + c.gold).toBeGreaterThan(0)
    }
  })

  it('canAfford is true only when both resources cover the cost', () => {
    const barracks = BUILD_COST.barracks
    expect(canAfford({ wood: barracks.wood, gold: barracks.gold }, 'barracks')).toBe(true)
    expect(canAfford({ wood: barracks.wood - 1, gold: barracks.gold }, 'barracks')).toBe(false)
    expect(canAfford({ wood: barracks.wood, gold: barracks.gold - 1 }, 'barracks')).toBe(false)
  })
})

describe('Build menu store wiring', () => {
  let store: ReturnType<typeof createGameStore>
  beforeEach(() => {
    store = createGameStore()
  })

  it('setBuildMode arms and clears build mode', () => {
    store.getState().setBuildMode('barracks')
    expect(store.getState().buildMode).toBe('barracks')
    store.getState().setBuildMode(null)
    expect(store.getState().buildMode).toBeNull()
  })

  it('placeBuilding charges the cost and adds the building', () => {
    store.setState({ playerResources: { wood: 100, gold: 100 } })
    const cost = BUILD_COST.barracks
    const id = store.getState().placeBuilding('barracks', pos(10, 10))
    expect(id).not.toBeNull()
    expect(store.getState().entitiesById.get(id!)).toBeDefined()
    expect(store.getState().playerResources.wood).toBe(100 - cost.wood)
    expect(store.getState().playerResources.gold).toBe(100 - cost.gold)
  })

  it('placeBuilding refuses when unaffordable (no charge, no building)', () => {
    store.setState({ playerResources: { wood: 0, gold: 0 } })
    const id = store.getState().placeBuilding('barracks', pos(10, 10))
    expect(id).toBeNull()
    expect(store.getState().playerResources).toEqual({ wood: 0, gold: 0 })
    expect([...store.getState().entitiesById.values()].some((e) => e.type === 'building')).toBe(false)
  })

  it('placeBuilding refuses non-buildable types', () => {
    store.setState({ playerResources: { wood: 100, gold: 100 } })
    const id = store.getState().placeBuilding('towncenter', pos(10, 10))
    expect(id).toBeNull()
    expect(store.getState().playerResources).toEqual({ wood: 100, gold: 100 })
  })

  it('refunds the cost when placement collides with an occupied cell', () => {
    store.setState({ playerResources: { wood: 100, gold: 100 } })
    const first = store.getState().placeBuilding('barracks', pos(10, 10))
    expect(first).not.toBeNull()
    const before = { ...store.getState().playerResources }
    const second = store.getState().placeBuilding('barracks', pos(10, 10)) // same cell → collision
    expect(second).toBeNull()
    expect(store.getState().playerResources).toEqual(before) // refunded
  })
})

describe('BuildMenu rendering', () => {
  // #59: client-side render instead of renderToString — the menu is now
  // reactive (subscribes to playerResources/buildMode/uiScale); zustand's
  // useStore serves the store-creation state under SSR, so setState would
  // be invisible to renderToString.
  it('renders buildable types with human labels and costs (#20)', () => {
    gameStore.setState({ playerResources: { wood: 100, gold: 100 }, buildMode: null })
    const { container } = render(<BuildMenu />)
    expect(container.querySelector('.rts-build-menu')).not.toBeNull()
    const text = container.textContent ?? ''
    expect(text).toContain('Build')
    for (const t of BUILDABLE_TYPES) expect(text).toContain(buildingLabel(t))
    // no raw type keys may leak into the markup (#20)
    for (const t of BUILDABLE_TYPES) expect(container.innerHTML).not.toContain(`>${t}<`)
    cleanup()
  })

  it('shows the active placement hint when build mode is armed', () => {
    gameStore.setState({ playerResources: { wood: 100, gold: 100 }, buildMode: 'barracks' })
    const { container } = render(<BuildMenu />)
    const text = container.textContent ?? ''
    expect(text).toContain('Placing')
    expect(text).toContain(buildingLabel('barracks'))
    gameStore.setState({ buildMode: null })
    cleanup()
  })
})
