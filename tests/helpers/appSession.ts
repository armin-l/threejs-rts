// ============================================================
// Shared E2E helper (#19): open the app and start a running match.
// Tests that assert the raw boot screen (e.g. the WebGL fallback)
// keep using a plain page.goto() instead.
//
// #79: the match is started through the test bridge at the store's
// calibrated 50×50 size. The menu now defaults to 96×96, but this
// suite is calibrated for 50 — camera framing, pixel references and
// the economy-pacing timeouts all assume the small map. The menu's
// own flow (start button, difficulty, seed, map-size presets) is
// covered by menu.spec.ts.
// ============================================================

import { expect, type Page } from '@playwright/test'

// #79: advance the simulation deterministically through the test bridge.
// tickTurn clamps dt to [16 ms, 100 ms] (TurnLoopRegression test), so in
// headless software rendering (~2 fps) one rendered frame is worth only
// ~16-100 ms of sim time — wall-clock polling became machine-speed
// dependent (the economy/production tests timed out at 2 fps). A tight
// evaluate loop advances AT LEAST 16 ms of sim time per call regardless
// of render speed; the app's own loop only adds extra time on top.
export async function driveSim(page: Page, simSeconds: number) {
  await page.waitForFunction(
    () => !!(window as unknown as { __rts?: unknown }).__rts,
    undefined,
    { timeout: 20_000 },
  )
  await page.evaluate((n) => {
    const w = window as unknown as {
      __rts?: { store: { getState(): { tickTurn(): void } } }
    }
    if (!w.__rts) throw new Error('test bridge (window.__rts) missing')
    const s = w.__rts.store.getState()
    for (let i = 0; i < n; i++) s.tickTurn()
  }, Math.ceil(simSeconds / 0.016))
}

export async function gotoAndStart(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('rts-main-menu')).toBeVisible()
  await page.waitForFunction(() => !!(window as unknown as { __rts?: unknown }).__rts, undefined, { timeout: 20_000 })
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { getState(): { startMatch(opts: { mapSize: number }): void } } }
    }
    if (!w.__rts) throw new Error('test bridge (window.__rts) missing')
    w.__rts.store.getState().startMatch({ mapSize: 50 })
  })
  await expect(page.getByTestId('rts-main-menu')).toBeHidden()
}