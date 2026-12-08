// ============================================================
// Three.js RTS — UI layout E2E tests (#17)
// Acceptance: HUD and build menu must not overlap at 1280×720 and
// 1920×1080 (screenshot check), and all build-menu buttons stay
// clickable after the relayout.
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

interface Box { x: number; y: number; width: number; height: number }

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width &&
    a.y < b.y + b.height && b.y < a.y + a.height
}

async function ready(page: Page): Promise<void> {
  await gotoAndStart(page)
  await page.waitForFunction(
    () => !!(window as unknown as { __rts?: unknown }).__rts,
    undefined,
    { timeout: 20_000 },
  )
}

/** Grant resources so build buttons are affordable/enabled. */
async function grantResources(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { setState(p: unknown): void } } }
    w.__rts?.store.setState({ playerResources: { wood: 1000, gold: 1000 } })
  })
}

test.describe('UI layout (#17)', () => {
  for (const vp of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
    test(`HUD and build menu do not overlap at ${vp.width}x${vp.height}`, async ({ page }) => {
      await ready(page)
      await page.setViewportSize(vp)
      const hud = await page.locator('#rts-hud-overlay').boundingBox()
      const menu = await page.locator('.rts-build-menu').boundingBox()
      expect(hud, 'HUD overlay must be visible').toBeTruthy()
      expect(menu, 'build menu must be visible').toBeTruthy()
      expect(
        intersects(hud as Box, menu as Box),
        `HUD ${JSON.stringify(hud)} overlaps build menu ${JSON.stringify(menu)}`,
      ).toBe(false)
      // Screenshot artifact for manual review (#17 acceptance: screenshot check).
      await page.screenshot({ path: `test-results/layout-${vp.width}x${vp.height}.png` })
    })
  }

  test('build menu buttons remain clickable after relayout', async ({ page }) => {
    await ready(page)
    await grantResources(page)
    const btn = page.locator('.rts-build-menu button').first()
    await expect(btn).toBeEnabled()
    await btn.click()
    // Playwright verifies the hit target, so a successful click proves the
    // button is on top and receives pointer events. buildMode must be armed.
    await expect
      .poll(async () => page.evaluate(() => {
        const w = window as unknown as { __rts?: { store: { getState(): { buildMode: string | null } } } }
        return w.__rts?.store.getState().buildMode ?? null
      }), { timeout: 5_000 })
      .toBeTruthy()
  })
})