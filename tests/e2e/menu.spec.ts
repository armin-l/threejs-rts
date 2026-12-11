// ============================================================
// Issue #19 — E2E: Hauptmenü + Schwierigkeitswahl
// Page load shows the main menu, the sim is frozen until Start,
// Start seeds the world and switches to phase 'playing', and the
// chosen difficulty reaches the AISystem roster.
// ============================================================

import { expect, test, type Page } from '@playwright/test'

interface BridgeState {
  phaseConfig: { phase: string }
  matchElapsedSeconds: number
  aiSystems?: { difficulty: string }[]
  terrain: { seed: number; gridSize: number }
  entitiesById: Map<string, { type: string; buildingType?: string }>
}

interface Bridge {
  store: { getState: () => BridgeState }
  project: (x: number, y: number, z: number) => { x: number; y: number }
  getCameraTarget: () => { x: number; z: number } | null
}

declare global {
  interface Window {
    __rts?: Bridge
  }
}

async function waitForBridge(page: Page) {
  await page.waitForFunction(() => Boolean(window.__rts), undefined, { timeout: 20_000 })
}

test('page loads into the main menu; Start launches a running match', async ({ page }) => {
  await page.goto('/')
  const menu = page.getByTestId('rts-main-menu')
  await expect(menu).toBeVisible()
  await expect(page.getByTestId('menu-start')).toBeVisible()

  await page.getByTestId('menu-start').click()
  await expect(menu).toBeHidden()
  await expect(page.locator('#rts-hud-overlay')).toBeVisible()

  await waitForBridge(page)
  const s = await page.evaluate(() => {
    const state = window.__rts!.store.getState()
    const tcs = [...state.entitiesById.values()].filter(
      (e) => e.type === 'building' && e.buildingType === 'towncenter',
    )
    return { phase: state.phaseConfig.phase, townCenters: tcs.length }
  })
  expect(s.phase).toBe('playing')
  expect(s.townCenters).toBeGreaterThanOrEqual(2)
})

test('the simulation is frozen while the menu is open', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('rts-main-menu')).toBeVisible()
  await waitForBridge(page)

  const before = await page.evaluate(() => window.__rts!.store.getState().matchElapsedSeconds)
  await page.waitForTimeout(1200)
  const after = await page.evaluate(() => window.__rts!.store.getState().matchElapsedSeconds)
  expect(after).toBe(before)
  expect(after).toBe(0)
})

test('the chosen difficulty reaches the AI roster', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('menu-difficulty-hard').click()
  await page.getByTestId('menu-start').click()
  await expect(page.getByTestId('rts-main-menu')).toBeHidden()
  await waitForBridge(page)

  const difficulties = await page.evaluate(
    () => window.__rts!.store.getState().aiSystems?.map((a) => a.difficulty) ?? [],
  )
  expect(difficulties).toEqual(['hard'])
})

test('an optional seed regenerates the terrain', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('menu-seed-input').fill('4242')
  await page.getByTestId('menu-start').click()
  await expect(page.getByTestId('rts-main-menu')).toBeHidden()
  await waitForBridge(page)

  const seed = await page.evaluate(() => window.__rts!.store.getState().terrain.seed)
  expect(seed).toBe(4242)
})

// #79 — configurable map sizes in the menu.
test('map size presets are offered and 96×96 is the default', async ({ page }) => {
  await page.goto('/')
  for (const size of [64, 96, 128]) {
    await expect(page.getByTestId(`menu-mapsize-${size}`)).toBeVisible()
  }
  await expect(page.getByTestId('menu-mapsize-96')).toHaveAttribute('aria-pressed', 'true')
})

test('the chosen map size reaches the world', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('menu-mapsize-64').click()
  await page.getByTestId('menu-start').click()
  await expect(page.getByTestId('rts-main-menu')).toBeHidden()
  await waitForBridge(page)

  const gridSize = await page.evaluate(() => window.__rts!.store.getState().terrain.gridSize)
  expect(gridSize).toBe(64)
  // #79: the camera re-centres on the new map — target at span/2 = 32.
  await page.waitForFunction(
    () => {
      const t = window.__rts?.getCameraTarget?.()
      return t != null && Math.abs(t.x - 32) < 0.5 && Math.abs(t.z - 32) < 0.5
    },
    undefined,
    { timeout: 5_000 },
  )
})