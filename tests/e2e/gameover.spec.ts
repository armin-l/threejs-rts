// ============================================================
// Issue #18 — Game Over: viewport-fixed DOM banner + "Neue Partie"
//
// Before: the banner was world-anchored via <Html> at [0, 12, 0] and
// vanished whenever the camera looked away; there was no restart at
// all. These tests force a game over through the test bridge and pin
// the DOM-overlay contract: visible, viewport-bound at any camera
// position, restart re-seeds the world, match-log toggle works.
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

interface BridgeState {
  phaseConfig: { phase: string; winner?: string | null; reason?: string | null }
  entitiesById: Map<string, { type: string; faction?: string; buildingType?: string }>
}

interface Bridge {
  store: {
    getState(): BridgeState
    setState(p: unknown): void
  }
  project(x: number, y: number, z: number): { x: number; y: number }
}

async function waitForBridge(page: Page) {
  await page.waitForFunction(
    () => !!(window as unknown as { __rts?: unknown }).__rts,
    undefined,
    { timeout: 20_000 },
  )
}

/** Force a game over straight through the store on window.__rts. */
async function forceGameover(page: Page) {
  await waitForBridge(page)
  await page.evaluate(() => {
    const w = window as unknown as { __rts?: Bridge }
    if (!w.__rts) throw new Error('test bridge missing')
    w.__rts.store.setState({
      phaseConfig: { phase: 'gameover', winner: 'player_1', reason: 'enemy_buildings_destroyed' },
    })
  })
}

async function worldSummary(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __rts?: Bridge }
    const s = w.__rts!.store.getState()
    let playerBuildings = 0
    let aiBuildings = 0
    let units = 0
    s.entitiesById.forEach((e) => {
      if (e.type === 'unit') units += 1
      else if (e.type === 'building') {
        if (e.faction === 'neutral_ai') aiBuildings += 1
        else playerBuildings += 1
      }
    })
    return { phase: s.phaseConfig.phase, winner: s.phaseConfig.winner ?? null, playerBuildings, aiBuildings, units }
  })
}

// ---- Tests -------------------------------------------------------

test('game-over banner shows a restart button that re-seeds the world', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await forceGameover(page)

  const banner = page.getByTestId('rts-gameover-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('VICTORY')

  await page.getByTestId('gameover-restart').click()
  await expect(banner).toHaveCount(0)

  const w = await worldSummary(page)
  expect(w.phase).toBe('playing')
  expect(w.winner).toBeNull()
  expect(w.playerBuildings).toBeGreaterThanOrEqual(2) // town center + barracks
  expect(w.aiBuildings).toBeGreaterThanOrEqual(1)
  expect(w.units).toBeGreaterThanOrEqual(2)
})

test('banner stays in the viewport when the camera looks away', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await waitForBridge(page)
  await forceGameover(page)
  const banner = page.getByTestId('rts-gameover-banner')
  await expect(banner).toBeVisible()

  // Jump the orbit target far off the map: the camera moves with the target
  // (OrbitControls keeps its offset) and now looks at (300, 0, 300). The old
  // world anchor [0,12,0] ends up BEHIND the camera — a world-anchored banner
  // would be lost; the DOM overlay must not care.
  await page.evaluate(() => {
    const w = window as unknown as { __rts?: Bridge }
    const s = w.__rts!.store.getState() as unknown as {
      setCameraFocus(p: { x: number; z: number }): void
    }
    s.setCameraFocus({ x: 300, z: 300 })
  })
  await page.waitForTimeout(400)

  // Sanity: the camera really moved. DEC-017: the old projection sanity (the
  // point above the target projects near the viewport centre) assumed the
  // camera could follow the target out to ~300 units; #79 made the zoom bound
  // span-proportional (maxCameraDistanceFor(50) = 120), so the camera now
  // STOPS at the clamp and the far world point no longer projects inside the
  // viewport. Assert the orbit state instead — the target moved to the focus
  // point, which is the fact this test actually depends on.
  const vp = page.viewportSize()!;
  const target = await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { getCameraTarget(): { x: number; y: number; z: number } };
    };
    return w.__rts!.getCameraTarget();
  });
  expect(target.x).toBeCloseTo(300, 6);
  expect(target.z).toBeCloseTo(300, 6);

  // The banner is viewport-fixed: still visible, fully on screen, and stays
  // in the middle region of the viewport (independent of the anchor).
  await expect(banner).toBeVisible()
  const box = await banner.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width)
  expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height)
  const cx = box!.x + box!.width / 2
  const cy = box!.y + box!.height / 2
  expect(cx).toBeGreaterThan(vp.width * 0.2)
  expect(cx).toBeLessThan(vp.width * 0.8)
  expect(cy).toBeGreaterThan(vp.height * 0.1)
  expect(cy).toBeLessThan(vp.height * 0.9)
})

test('match-log button in the banner toggles the log panel', async ({ page }) => {
  await gotoAndStart(page)
  await waitForBridge(page)
  await forceGameover(page)

  const log = page.getByTestId('match-log')
  await expect(log).toBeVisible()

  const toggle = page.getByTestId('gameover-matchlog')
  await toggle.click()
  await expect(log).toHaveCount(0)

  await toggle.click()
  await expect(log).toBeVisible()
})
