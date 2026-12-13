// #20: no raw type keys in the UI — build menu buttons and the spawn
// panel must show human labels (costs stay visible).
import { test, expect } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

/** The seven buildable types (towncenter is the starting HQ, not buildable;
 *  house joined the menu in #69/#87 — +5 pop cap per finished house). */
const BUILDABLE_LABELS = ['Barracks', 'Bow Caserne', 'Mine Fortress', 'Watchtower', 'Fortress', 'Mill', 'House']
/** Raw type keys — case-sensitive: labels are title case, keys are not. */
const RAW_BUILDING_KEYS = ['towncenter', 'barracks', 'bow_caserne', 'mine_fortress', 'watchtower', 'fortress', 'mill', 'house']
const RAW_UNIT_KEYS = ['worker', 'warrior', 'archer', 'sapper']

type Bridge = {
  store: {
    getState(): { entitiesById: Map<string, { id: string; type: string; faction: string; buildingType?: string }> }
    setState(partial: unknown): void
  }
}

test('build menu shows human labels — never raw keys (#20)', async ({ page }) => {
  await gotoAndStart(page)
  const buttons = page.locator('.rts-build-menu button')
  await expect(buttons).toHaveCount(BUILDABLE_LABELS.length)
  const texts = await buttons.allTextContents()
  for (const text of texts) {
    for (const raw of RAW_BUILDING_KEYS) {
      expect(text, `raw key "${raw}" in "${text}"`).not.toContain(raw)
    }
    expect(BUILDABLE_LABELS.some((l) => text.startsWith(l)), text).toBe(true)
  }
  for (const label of BUILDABLE_LABELS) {
    expect(texts.some((t) => t.startsWith(label)), `missing button for ${label}`).toBe(true)
  }
})

test('spawn panel shows a human building name and unit labels (#20)', async ({ page }) => {
  await gotoAndStart(page)
  // Select the player's town center through the bridge so the SpawnPanel opens.
  const tcId = await page.evaluate(() => {
    const w = window as unknown as { __rts?: Bridge }
    const state = w!.__rts!.store.getState()
    for (const e of state.entitiesById.values()) {
      if (e.type === 'building' && e.faction === 'player_1' && e.buildingType === 'towncenter') return e.id
    }
    return null
  })
  expect(tcId, 'player town center must exist').toBeTruthy()
  await page.evaluate((id) => {
    const w = window as unknown as { __rts?: Bridge }
    w!.__rts!.store.setState({ selection: { selectedUnitIds: [], selectedBuildingId: id } })
  }, tcId)

  const panel = page.locator('[data-testid="rts-spawn-panel"]')
  await expect(panel).toBeVisible()
  await expect(panel.locator('[data-testid="rts-spawn-panel-title"]')).toHaveText('Town Center')
  const btnTexts = await panel.locator('button').allTextContents()
  expect(btnTexts.length, 'town center must offer production buttons').toBeGreaterThan(0)
  for (const text of btnTexts) {
    for (const raw of RAW_UNIT_KEYS) {
      expect(text, `raw key "${raw}" in "${text}"`).not.toContain(raw)
    }
  }
})