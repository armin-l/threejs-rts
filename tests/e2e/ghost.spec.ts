// #21: build ghost preview — the translucent validity box must appear on
// hover (green on placeable cells, red on blocked ones), a rejected click
// must flash + keep build mode armed, and a successful click must place
// the building and deduct the cost.
import { expect, test, type Page } from '@playwright/test'
import { gotoAndStart } from '../helpers/appSession'

type Ghost = { cell: { x: number; y: number; z: number }; ok: boolean; reason: string | null }

/** Project a world position to viewport coordinates via the test bridge. */
async function project(page: Page, x: number, y: number, z: number) {
  await page.waitForFunction(() => !!(window as unknown as { __rts?: unknown }).__rts, undefined, { timeout: 20_000 })
  return page.evaluate(
    ([px, py, pz]) => {
      const w = window as unknown as { __rts?: { project(x: number, y: number, z: number): { x: number; y: number } } }
      if (!w.__rts) throw new Error('test bridge (window.__rts) missing')
      return w.__rts.project(px, py, pz)
    },
    [x, y, z] as const,
  )
}

/** Read the pathfinding grid snapshot through the bridge. */
async function gridOf(page: Page): Promise<boolean[][]> {
  return page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { pathGrid: { grid: boolean[][] } } } } }
    return w.__rts!.store.getState().pathGrid.grid
  })
}

/** Current ghost state through the bridge. */
async function ghostOf(page: Page): Promise<Ghost | null> {
  return page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { buildGhost: Ghost | null } } } }
    return w.__rts!.store.getState().buildGhost
  })
}

/** Poll the ghost until it matches the predicate (pointermove → R3F → store). */
async function pollGhost(page: Page, pred: (g: Ghost | null) => boolean, timeoutMs = 3_000): Promise<Ghost | null> {
  const t0 = Date.now()
  for (;;) {
    const g = await ghostOf(page)
    if (pred(g)) return g
    if (Date.now() - t0 > timeoutMs) return g
    await page.waitForTimeout(100)
  }
}

/** Ring-scan candidate cells around map centre (callers filter on the grid). */
function candidates(limit = 240): { r: number; c: number }[] {
  const out: { r: number; c: number }[] = []
  const n = 50
  const mid = 25
  outer: for (let radius = 0; radius < n; radius++) {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== radius) continue
        const r = mid + dr
        const c = mid + dc
        if (r < 0 || r >= n || c < 0 || c >= n) continue
        out.push({ r, c })
        if (out.length >= limit) break outer
      }
    }
  }
  return out
}

/** Move the mouse onto a cell and return its projected viewport point, if inside a
 *  safe window (away from HUD panels at the edges). */
async function moveToCell(page: Page, r: number, c: number) {
  const pt = await project(page, c + 0.5, 0.75, r + 0.5)
  const box = await page.getByTestId('rts-canvas').boundingBox()
  if (!box) throw new Error('canvas not found')
  const x = box.x + pt.x
  const y = box.y + pt.y
  if (pt.x < 120 || pt.x > 780 || pt.y < 120 || pt.y > 580) return null
  await page.mouse.move(x, y)
  return { x, y, pt }
}

/** First hovered cell whose ghost verdict is ok (green). */
async function hoverForValidCell(page: Page, grid: boolean[][]): Promise<{ r: number; c: number; at: { x: number; y: number } } | null> {
  for (const { r, c } of candidates()) {
    if (!grid[r][c]) continue
    const at = await moveToCell(page, r, c)
    if (!at) continue
    const g = await pollGhost(page, (gg) => gg !== null)
    if (g?.ok) return { r, c, at: { x: at.x, y: at.y } }
  }
  return null
}

test.beforeEach(async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { setState(p: unknown): void } } }
    w.__rts!.store.setState({ playerResources: { wood: 500, gold: 500 } })
  })
  // Freeze the sim so screenshots and store reads are deterministic.
  await page.keyboard.press('p')
  await expect
    .poll(async () => page.evaluate(() => {
      const w = window as unknown as { __rts?: { store: { getState(): { phaseConfig: { phase: string } } } } }
      return w.__rts!.store.getState().phaseConfig.phase
    }))
    .toBe('paused')
})

test('ghost turns green on a placeable cell — visible in the screenshot (#21)', async ({ page }) => {
  await page.getByRole('button', { name: /^Mill/ }).click()

  const grid = await gridOf(page)
  const found = await hoverForValidCell(page, grid)
  expect(found, 'a placeable cell must exist near the map centre').toBeTruthy()

  const g = await pollGhost(page, (gg) => gg !== null && gg.ok)
  expect(g!.ok).toBe(true)
  expect(g!.reason).toBeNull()
  // cell snapped to the centre of (r, c)
  expect(g!.cell).toEqual({ x: found!.c + 0.5, y: 0, z: found!.r + 0.5 })

  // Screenshot proof: hide the ghost, capture, hover a NEIGHBOURING cell and
  // then the target again — the pixels around the cell must change (the ghost
  // box is rendered). The offset guarantees a cell change so pointermove
  // republishes the ghost after the manual reset.
  const clip = { x: found!.at.x - 40, y: found!.at.y - 40, width: 80, height: 80 }
  await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { setState(p: unknown): void } } }
    w.__rts!.store.setState({ buildGhost: null })
  })
  await page.waitForTimeout(150)
  const before = await page.screenshot({ clip })
  await page.mouse.move(found!.at.x + 45, found!.at.y)
  await page.mouse.move(found!.at.x, found!.at.y)
  const after = await page.screenshot({ clip })
  expect(after.equals(before), 'ghost must change the rendered pixels').toBe(false)
  const g2 = await pollGhost(page, (gg) => gg !== null && gg.ok)
  expect(g2!.ok).toBe(true)
})

test('ghost turns red on a blocked cell; a rejected click flashes and keeps build mode (#21)', async ({ page }) => {
  await page.getByRole('button', { name: /^Mill/ }).click()

  const grid = await gridOf(page)
  let blocked: { r: number; c: number; at: { x: number; y: number } } | null = null
  for (const { r, c } of candidates()) {
    if (grid[r][c]) continue
    const at = await moveToCell(page, r, c)
    if (!at) continue
    blocked = { r, c, at }
    break
  }
  expect(blocked, 'the map must contain an impassable cell in view').toBeTruthy()

  const g = await pollGhost(page, (gg) => gg !== null && gg.ok === false)
  expect(g!.ok).toBe(false)
  expect(g!.reason).toBe('blocked')
  expect(g!.cell).toEqual({ x: blocked!.c + 0.5, y: 0, z: blocked!.r + 0.5 })

  // Clicking the red cell must NOT place anything…
  const countBefore = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { entitiesById: Map<string, { type: string }> } } } }
    let n = 0
    for (const e of w.__rts!.store.getState().entitiesById.values()) if (e.type === 'building') n++
    return n
  })
  await page.mouse.click(blocked!.at.x, blocked!.at.y)
  await page.waitForTimeout(300)
  const countAfter = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { entitiesById: Map<string, { type: string }> } } } }
    let n = 0
    for (const e of w.__rts!.store.getState().entitiesById.values()) if (e.type === 'building') n++
    return n
  })
  expect(countAfter).toBe(countBefore)

  // …but must record a reject marker (drives the red flash) and keep the mode armed.
  const s = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { lastPlacementReject: { cell: { x: number; z: number } } | null; buildMode: string | null } } } }
    const st = w.__rts!.store.getState()
    return { reject: st.lastPlacementReject, buildMode: st.buildMode }
  })
  expect(s.reject).not.toBeNull()
  // reject.cell stores the raw click point — it must fall inside the same cell
  expect(Math.abs(s.reject!.cell.x - (blocked!.c + 0.5))).toBeLessThan(0.6)
  expect(Math.abs(s.reject!.cell.z - (blocked!.r + 0.5))).toBeLessThan(0.6)
  expect(s.buildMode).toBe('mill')

  // Right-click on the ground cancels build mode and clears the ghost.
  await page.mouse.click(blocked!.at.x, blocked!.at.y, { button: 'right' })
  const after = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { buildMode: string | null; buildGhost: Ghost | null } } } }
    const st = w.__rts!.store.getState()
    return { buildMode: st.buildMode, buildGhost: st.buildGhost }
  })
  expect(after.buildMode).toBeNull()
  expect(after.buildGhost).toBeNull()
})

test('clicking a green ghost cell places the building and deducts the cost (#21)', async ({ page }) => {
  await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { setState(p: unknown): void } } }
    w.__rts!.store.setState({ playerResources: { wood: 100, gold: 100 } })
  })

  const before = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { playerResources: { wood: number; gold: number }; entitiesById: Map<string, { type: string }> } } } }
    const st = w.__rts!.store.getState()
    let n = 0
    for (const e of st.entitiesById.values()) if (e.type === 'building') n++
    return { wood: st.playerResources.wood, gold: st.playerResources.gold, buildings: n }
  })

  await page.getByRole('button', { name: /^Mill/ }).click()
  const grid = await gridOf(page)
  const found = await hoverForValidCell(page, grid)
  expect(found, 'a placeable cell must exist near the map centre').toBeTruthy()

  await page.mouse.click(found!.at.x, found!.at.y)

  await expect
    .poll(async () => page.evaluate(() => {
      const w = window as unknown as { __rts?: { store: { getState(): { playerResources: { wood: number; gold: number }; entitiesById: Map<string, { type: string; buildingType?: string }> } } } }
      const st = w.__rts!.store.getState()
      let mill = 0
      for (const e of st.entitiesById.values()) if (e.type === 'building' && e.buildingType === 'mill') mill++
      return { wood: st.playerResources.wood, gold: st.playerResources.gold, mill }
    }), { timeout: 15_000, message: 'mill placed, cost deducted exactly' })
    .toEqual({ wood: before.wood - 25, gold: before.gold - 15, mill: 1 })

  // Successful placement disarms the mode and clears ghost + reject marker.
  const after = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): { buildMode: string | null; buildGhost: Ghost | null; lastPlacementReject: unknown } } } }
    const st = w.__rts!.store.getState()
    return { buildMode: st.buildMode, buildGhost: st.buildGhost, reject: st.lastPlacementReject }
  })
  expect(after.buildMode).toBeNull()
  expect(after.buildGhost).toBeNull()
  expect(after.reject).toBeNull()
})