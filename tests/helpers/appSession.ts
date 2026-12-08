// ============================================================
// Shared E2E helper (#19): open the app and click through the
// main menu into a running match. Tests that assert the raw
// boot screen (e.g. the WebGL fallback) keep using a plain
// page.goto() instead.
// ============================================================

import { expect, type Page } from '@playwright/test'

export async function gotoAndStart(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('rts-main-menu')).toBeVisible()
  await page.getByTestId('menu-start').click()
  await expect(page.getByTestId('rts-main-menu')).toBeHidden()
}