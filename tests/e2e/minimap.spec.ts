// ============================================================
// Three.js RTS Game — Minimap E2E tests (#22)
// Acceptance: the minimap renders terrain + entity dots (pixel
// probe + screenshot) and click/drag moves the camera orbit
// target (verified through the __rts bridge).
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

interface BridgeLike {
  getCameraTarget: () => { x: number; z: number } | null
}

const getCameraTarget = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __rts?: BridgeLike }).__rts?.getCameraTarget() ?? null,
  )

test.describe('minimap (#22)', () => {
  test('renders terrain, entity dots and the viewport rectangle', async ({ page }) => {
    await gotoAndStart(page)
    // #80: fog filters enemy dots off the minimap. This test asserts the
    // faction dot colours of the full roster, so fog goes off first (the
    // fog gate itself is covered by fog-of-war.spec.ts).
    await page.evaluate(() => {
      const w = window as unknown as {
        __rts?: { store: { getState: () => { setGraphics: (p: Record<string, unknown>) => void } } }
      }
      w.__rts?.store.getState().setGraphics({ fogOfWar: false })
    })
    const minimap = page.getByTestId('rts-minimap')
    await expect(minimap).toBeVisible()
    // Let a couple of ~10 Hz draw ticks land.
    await page.waitForTimeout(250)

    const colorCounts = await minimap.evaluate((canvas) => {
      const c = canvas as HTMLCanvasElement
      const ctx = c.getContext('2d')
      if (!ctx) return null
      const { data } = ctx.getImageData(0, 0, c.width, c.height)
      const counts: Record<string, number> = {}
      for (let i = 0; i < data.length; i += 4) {
        const key = `${data[i]},${data[i + 1]},${data[i + 2]}`
        counts[key] = (counts[key] ?? 0) + 1
      }
      return counts
    })
    expect(colorCounts).not.toBeNull()
    const counts = colorCounts as Record<string, number>

    // Terrain (default seed 1337): grass dominates, water/mountain patches exist.
    expect(counts['46,139,87']).toBeGreaterThan(100) // grass  #2E8B57
    expect(counts['58,110,165']).toBeGreaterThan(5) // water   #3A6EA5
    expect(counts['138,138,138']).toBeGreaterThan(5) // mountain #8A8A8A

    // Entity dots: player blue (town centre + workers), enemy red, resources gold.
    // #24: dot colours derive from FACTION_COLORS — player_1 is now the
    // shared #4A90D9 faction blue (was the minimap-only #3B82F6).
    expect(counts['74,144,217']).toBeGreaterThan(0) // player_1  #4A90D9
    expect(counts['239,68,68']).toBeGreaterThan(0) // neutral_ai #EF4444
    expect(counts['255,215,0']).toBeGreaterThan(0) // resources  #FFD700

    // Screenshot artifact per acceptance criteria.
    const shot = await minimap.screenshot()
    expect(shot.length).toBeGreaterThan(0)
  })

  test('clicking the minimap moves the camera orbit target', async ({ page }) => {
    await gotoAndStart(page)
    const minimap = page.getByTestId('rts-minimap')
    await expect(minimap).toBeVisible()

    const box = await minimap.boundingBox()
    expect(box).not.toBeNull()
    // 75%/75% of the minimap → cell (37,37) → world (37.5, 37.5)
    await page.mouse.click(box!.x + box!.width * 0.75, box!.y + box!.height * 0.75)

    await expect
      .poll(async () => getCameraTarget(page), { timeout: 3_000 })
      .toEqual({ x: 37.5, z: 37.5 })
  })

  test('dragging the minimap keeps re-centring the camera target', async ({ page }) => {
    await gotoAndStart(page)
    const minimap = page.getByTestId('rts-minimap')
    await expect(minimap).toBeVisible()

    const box = await minimap.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.move(box!.x + box!.width * 0.25, box!.y + box!.height * 0.25)
    await page.mouse.down()
    // Drag to 60%/70% in steps — the final target must be the last cell:
    // 0.6 → px 30 → world 30.5; 0.7 → px 35 → world 35.5.
    for (const [fx, fy] of [[0.4, 0.4], [0.55, 0.6], [0.6, 0.7]] as const) {
      await page.mouse.move(box!.x + box!.width * fx, box!.y + box!.height * fy, { steps: 3 })
      await page.waitForTimeout(60)
    }
    await page.mouse.up()

    await expect
      .poll(async () => getCameraTarget(page), { timeout: 3_000 })
      .toEqual({ x: 30.5, z: 35.5 })
  })
})