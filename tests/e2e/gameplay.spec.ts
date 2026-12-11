// ============================================================
// Three.js RTS Game — Playwright E2E tests
// Drives the real app (vite dev server + headless Chrome) through
// the DOM UI and the window.__rts test bridge (store + projector).
// ============================================================

import { test, expect, type Page } from '@playwright/test'
import { driveSim, gotoAndStart } from '../helpers/appSession'

// ---- Test-bridge typings (mirrors RtsDebugBridge in main.tsx) ----

interface EntityLike {
  type: string
  buildingType?: string
  unitType?: string
  faction?: string
  resourceType?: string
  position?: { x: number; y: number; z: number }
}

interface StateLike {
  playerResources: { wood: number; gold: number }
  phaseConfig: { phase: string }
  buildMode: string | null
  settingsOpen: boolean
  entitiesById: Map<string, EntityLike>
  selection?: { selectedUnitIds: string[]; selectedBuildingId?: string }
  settings: { settings: { graphics: { showGrid: boolean } } }
  pathGrid: { grid: boolean[][]; cellSize: number; gridSize: number }
  addUnit?: (u: { unitType: string; position: { x: number; y: number; z: number }; faction?: string }) => string
  selectUnits?: (ids: string[], additive?: boolean) => void
  selectBuilding?: (id: string) => void
  rallyPoints?: Record<string, { x: number; y: number; z: number }>
  controlGroups?: Record<string, string[]>
}

interface Snapshot {
  wood: number
  gold: number
  phase: string
  buildMode: string | null
  settingsOpen: boolean
  showGrid: boolean
  buildings: { id: string; type: string }[]
  unitCount: number
}

async function snapshot(page: Page): Promise<Snapshot> {
  // The R3F canvas mounts asynchronously (WebGL init); the test bridge is
  // only attached once the scene graph is up. Wait for it instead of racing.
  await page.waitForFunction(
    () => !!(window as unknown as { __rts?: unknown }).__rts,
    undefined,
    { timeout: 20_000 },
  )
  return page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { getState(): StateLike } }
    }
    const bridge = w.__rts
    if (!bridge) throw new Error('test bridge (window.__rts) missing')
    const s = bridge.store.getState()
    const buildings: { id: string; type: string }[] = []
    let unitCount = 0
    s.entitiesById.forEach((e, id) => {
      if (e.type === 'building') buildings.push({ id, type: e.buildingType ?? '' })
      else if (e.type === 'unit') unitCount += 1
    })
    return {
      wood: Math.floor(s.playerResources.wood),
      gold: Math.floor(s.playerResources.gold),
      phase: s.phaseConfig.phase,
      buildMode: s.buildMode,
      settingsOpen: s.settingsOpen,
      showGrid: s.settings.settings.graphics.showGrid,
      buildings,
      unitCount,
    }
  })
}

/** Project a world position to viewport coordinates via the test bridge. */
async function project(page: Page, x: number, y: number, z: number) {
  await page.waitForFunction(
    () => !!(window as unknown as { __rts?: unknown }).__rts,
    undefined,
    { timeout: 20_000 },
  )
  return page.evaluate(
    ([px, py, pz]) => {
      const w = window as unknown as {
        __rts?: { project(x: number, y: number, z: number): { x: number; y: number } }
      }
      if (!w.__rts) throw new Error('test bridge (window.__rts) missing')
      return w.__rts.project(px, py, pz)
    },
    [x, y, z] as const,
  )
}

/** Click a world position on the 3D canvas. */
async function clickWorld(page: Page, x: number, y: number, z: number) {
  const pt = await project(page, x, y, z)
  const box = await page.getByTestId('rts-canvas').boundingBox()
  if (!box) throw new Error('canvas not found')
  await page.mouse.click(box.x + pt.x, box.y + pt.y)
}

/** Right-click a world position on the 3D canvas (#8 commands). */
async function clickWorldRight(page: Page, x: number, y: number, z: number) {
  const pt = await project(page, x, y, z)
  const box = await page.getByTestId('rts-canvas').boundingBox()
  if (!box) throw new Error('canvas not found')
  await page.mouse.click(box.x + pt.x, box.y + pt.y, { button: 'right' })
}

/**
 * Open/close the settings panel through the ',' hotkey, with retries (#73).
 * A single keydown can be lost when it arrives before React attaches the
 * listener or before the first frame renders; polling the store state and
 * pressing again makes this deterministic instead of timing-dependent.
 */
async function setSettingsOpen(page: Page, open: boolean) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if ((await snapshot(page)).settingsOpen === open) return
    await page.keyboard.press(',')
    try {
      await expect
        .poll(async () => (await snapshot(page)).settingsOpen, {
          timeout: 3_000,
          message: `settingsOpen should become ${open}`,
        })
        .toBe(open)
      return
    } catch {
      // Key press lost or too early — retry.
    }
  }
  throw new Error(`settings panel could not be ${open ? 'opened' : 'closed'} after 3 key presses`)
}

/** Find a free (passable, unoccupied) pathfinding cell near map center. */
function findFreeCell(grid: boolean[][]): { r: number; c: number } {
  const n = grid.length
  const mid = Math.floor(n / 2)
  for (let radius = 0; radius < n; radius++) {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== radius) continue
        const r = mid + dr
        const c = mid + dc
        if (r >= 0 && r < n && c >= 0 && c < n && grid[r][c]) return { r, c }
      }
    }
  }
  throw new Error('no free cell found on pathfinding grid')
}

// ---- Tests -------------------------------------------------------

test('boots into a running match with a working economy', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()

  // Game auto-starts (no menu screen); pause would be dead code otherwise.
  const initial = await snapshot(page)
  expect(initial.phase).toBe('playing')
  expect(initial.unitCount).toBeGreaterThanOrEqual(2)
  await expect(page.locator('#rts-hud-overlay')).toBeVisible()

  // Seeded workers gather and deposit -> resources grow (#82: both types).
  // #79: drive sim time through the bridge instead of wall-clock polling —
  // headless software rendering runs ~2 fps, so the old 45 s window covered
  // only ~10 s of sim time (dt clamp!), less than one gather+deposit cycle.
  await driveSim(page, 40)
  const grown = await snapshot(page)
  expect(grown.wood + grown.gold, 'resources should accumulate from gathering').toBeGreaterThan(0)
})

test('settings panel opens via keybinding and toggles graphics', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()

  // ',' is the default settings binding. (#73: retry-aware helper — a single
  // keydown can be lost before the listener/first frame is up.)
  await setSettingsOpen(page, true)

  // Toggle the grid flag off through the labeled checkbox.
  const gridBox = page.getByLabel('showGrid')
  await expect(gridBox).toBeChecked()
  await gridBox.uncheck()
  expect((await snapshot(page)).showGrid).toBe(false)

  // Close again with the same key.
  await setSettingsOpen(page, false)
})

test('build menu places a mill once resources are affordable', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await page.waitForFunction(
    () => !!(window as unknown as { __rts?: unknown }).__rts,
    undefined,
    { timeout: 20_000 },
  )

  // Pause freezes the economy, then grant the mill cost directly through
  // the test bridge: this test verifies the build-menu/placement flow and
  // exact cost deduction, not economy pacing (gathering drift and the AI
  // rush would otherwise make resource assertions non-deterministic).
  await page.keyboard.press('p')
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { setState(p: { playerResources: { wood: number; gold: number } }): void } }
    }
    w.__rts!.store.setState({ playerResources: { wood: 100, gold: 50 } })
  })

  const before = await snapshot(page)
  expect(before.phase).toBe('paused')
  expect(before.wood).toBe(100)
  expect(before.gold).toBe(50)

  await page.getByRole('button', { name: /^Mill/ }).click()
  await expect(page.getByText(/Placing: Mill/)).toBeVisible()
  expect((await snapshot(page)).buildMode).toBe('mill')

  // Click a free cell near map center on the ground plane.
  const grid = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    return w.__rts!.store.getState().pathGrid.grid
  })
  const cell = findFreeCell(grid)
  const cellSize = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    return w.__rts!.store.getState().pathGrid.cellSize
  })
  const wx = cell.c * cellSize + cellSize / 2
  const wz = cell.r * cellSize + cellSize / 2
  await clickWorld(page, wx, 0, wz)

  // Building placed, cost deducted exactly (economy frozen), mode cleared.
  // (#73: poll instead of one direct snapshot — placement lands on the next
  // animation frame, so a single read right after the click can observe the
  // pre-placement store. The economy is paused, so the values are stable.)
  await expect
    .poll(
      async () => {
        const after = await snapshot(page)
        return {
          hasMill: after.buildings.some((b) => b.type === 'mill'),
          buildingCount: after.buildings.length,
          wood: after.wood,
          gold: after.gold,
          buildMode: after.buildMode,
        }
      },
      { timeout: 10_000, message: 'mill should be placed and costs deducted' },
    )
    .toEqual({
      hasMill: true,
      buildingCount: before.buildings.length + 1,
      wood: before.wood - 25,
      gold: before.gold - 15,
      buildMode: null,
    })
})

test('selecting the barracks opens the spawn panel; queueing a warrior spawns a unit', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()

  // Production costs resources (#3): grant gold through the test bridge so
  // the test is deterministic regardless of economy pacing (a fresh match
  // starts with 0 gold, which would leave the button disabled).
  await snapshot(page) // waits for the test bridge to attach
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { setState(p: { playerResources: { wood: number; gold: number } }): void } }
    }
    w.__rts!.store.setState({ playerResources: { wood: 100, gold: 200 } })
  })

  const unitsBefore = (await snapshot(page)).unitCount

  // #78: patch-based terrain means the seeded barracks is no longer at a
  // fixed cell for seed 1337 — read its actual position from the store.
  const barracksPos = await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { getState(): { entitiesById: Map<string, { type: string; buildingType?: string; faction: string; position: { x: number; z: number } }> } } }
    }
    const s = w.__rts!.store.getState()
    const b = [...s.entitiesById.values()].find((e) => e.type === 'building' && e.buildingType === 'barracks' && e.faction === 'player_1')
    return { x: b!.position.x, z: b!.position.z }
  })
  await clickWorld(page, barracksPos.x, 1, barracksPos.z)

  // SpawnPanel (drei <Html>) appears with the warrior button (cost shown).
  const warriorBtn = page.getByRole('button', { name: /\+Warrior/ })
  await expect(warriorBtn).toBeVisible({ timeout: 10_000 })
  await warriorBtn.click()

  // Queue shows the pending item with a cancel button (#10) …
  await expect(page.getByTestId('queue-cancel-0')).toBeVisible()

  // … and after the build time the unit actually spawns.
  // #79: drive sim time through the bridge (see economy test) — 40 s of sim
  // comfortably covers the 10 s production regardless of render fps.
  await driveSim(page, 40)
  expect(
    (await snapshot(page)).unitCount,
    'warrior should spawn after production completes',
  ).toBeGreaterThan(unitsBefore)
})

test('clicking a unit selects it; shift-click adds; ground click deselects (#7)', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await snapshot(page) // waits for the test bridge to attach

  // Pause: units keep moving otherwise and the projected click point goes stale.
  await page.keyboard.press('p')
  expect((await snapshot(page)).phase).toBe('paused')

  // Collect two player unit positions through the bridge.
  const pts = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    const out: { id: string; x: number; z: number }[] = []
    s.entitiesById.forEach((e, id) => {
      if (e.type === 'unit' && e.faction === 'player_1' && e.position) {
        out.push({ id, x: e.position.x, z: e.position.z })
      }
    })
    return out
  })
  expect(pts.length).toBeGreaterThanOrEqual(2)

  const getSelection = () =>
    page.evaluate(() => {
      const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
      return w.__rts!.store.getState().selection!.selectedUnitIds
    })

  // Left-click the first unit -> exactly that unit is selected.
  await clickWorld(page, pts[0].x, 0.4, pts[0].z)
  expect(await getSelection()).toEqual([pts[0].id])

  // Shift+click the second unit -> both are selected (additive).
  const pt2 = await project(page, pts[1].x, 0.4, pts[1].z)
  const box = await page.getByTestId('rts-canvas').boundingBox()
  await page.keyboard.down('Shift')
  await page.mouse.click(box!.x + pt2.x, box!.y + pt2.y)
  await page.keyboard.up('Shift')
  expect((await getSelection()).sort()).toEqual([pts[0].id, pts[1].id].sort())

  // Click empty ground -> deselected. Pick a candidate that (a) actually
  // receives the click (top element at the projected point is the canvas —
  // #17 moved the build menu, and a fixed world point can end up under a
  // panel button or outside the viewport) and (b) is >5 away from every
  // player unit, else the area-select radius 4 would re-select a unit
  // instead of clearing.
  const canvasBox = await page.getByTestId('rts-canvas').boundingBox()
  let clickedSafeGround = false
  for (const [wx, wz] of [[18, 30], [30, 18], [20, 20], [25, 15], [15, 25], [35, 30], [30, 35]]) {
    if (pts.some((p) => Math.hypot(p.x - wx, p.z - wz) < 5)) continue
    const pt = await project(page, wx, 0, wz)
    const sx = canvasBox!.x + pt.x
    const sy = canvasBox!.y + pt.y
    const topEl = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.tagName ?? 'NONE',
      [sx, sy],
    )
    if (topEl !== 'CANVAS') continue
    await clickWorld(page, wx, 0, wz)
    clickedSafeGround = true
    break
  }
  expect(clickedSafeGround, 'no clickable UI-free ground candidate found').toBe(true)
  expect(await getSelection()).toEqual([])

  // Resume so later tests are not affected by the pause.
  await page.keyboard.press('p')
})

test('right-click issues gather and attack orders; browser menu suppressed (#8)', async ({ page }) => {
  await gotoAndStart(page)
  await snapshot(page)
  await page.keyboard.press('p') // pause: frozen positions make clicks deterministic
  expect((await snapshot(page)).phase).toBe('paused')

  // #80: Der Attack-Order-Teil dieses Tests klickt per Entity-Raycast auf die
  // Enemy-Mesh — im Nebel wäre der Enemy unsichtbar und der Klick ein Ground-
  // Move. Das Fog-Gate selbst deckt fog-of-war.spec.ts ab, also ohne Nebel.
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { getState(): { setGraphics: (p: Record<string, unknown>) => void } } }
    }
    w.__rts?.store.getState().setGraphics({ fogOfWar: false })
  })

  // --- Gather order: select the worker, right-click the wood node ---
  const setup = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    const worker = [...s.entitiesById.entries()].find(
      ([, e]) => e.type === 'unit' && e.unitType === 'worker' && e.faction === 'player_1',
    )
    const wood = [...s.entitiesById.entries()].find(
      ([, e]) => e.type === 'resource_node' && e.resourceType === 'wood',
    )
    const workerId = worker?.[0] ?? ''
    s.selectUnits!([workerId])
    return {
      workerId,
      woodNodeId: wood?.[0] ?? '',
      woodPos: wood?.[1].position ?? null,
    }
  })
  expect(setup.workerId).toBeTruthy()
  expect(setup.woodPos).toBeTruthy()

  await clickWorldRight(page, setup.woodPos!.x, 0.4, setup.woodPos!.z)

  // Poll, don't read once: the contextmenu → store round-trip can lag the
  // mouse.click resolution, and the worker still carries its stale
  // auto-gather target (the gold node) until the order lands.
  await expect
    .poll(
      async () => page.evaluate((id) => {
        const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
        const u = w.__rts!.store.getState().entitiesById.get(id) as unknown as {
          action: string
          targetNodeId?: string
        }
        return { action: u.action, targetNodeId: u.targetNodeId }
      }, setup.workerId),
      { timeout: 5_000 },
    )
    .toEqual({ action: 'moving', targetNodeId: setup.woodNodeId })

  // Resume: the worker walks over and starts gathering at the wood node.
  // driveSim (DEC-016): walk time is sim-time — wall-clock polls only passed
  // by machine-speed margin, and the #81 overlay shifts that margin.
  await page.keyboard.press('p')
  await driveSim(page, 90)
  expect(
    await page.evaluate((id) => {
      const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
      return (w.__rts!.store.getState().entitiesById.get(id) as unknown as { action: string }).action
    }, setup.workerId),
  ).toBe('gathering')

  // --- Attack order: player warrior vs. an enemy warrior next to the base ---
  await page.keyboard.press('p') // pause again for deterministic assertions
  const combat = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    const mine = s.addUnit!({ unitType: 'warrior', position: { x: 30, y: 0, z: 22 } })
    const enemy = s.addUnit!({
      unitType: 'warrior',
      position: { x: 34, y: 0, z: 20 },
      faction: 'neutral_ai',
    })
    s.selectUnits!([mine])
    return { mine, enemy }
  })
  await clickWorldRight(page, 34, 0.4, 20)
  // Same lag guard as the gather order above: poll instead of reading once.
  await expect
    .poll(
      async () => page.evaluate((id) => {
        const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
        const u = w.__rts!.store.getState().entitiesById.get(id) as unknown as {
          action: string
          targetId?: string
        }
        return { action: u.action, targetId: u.targetId }
      }, combat.mine),
      { timeout: 5_000 },
    )
    .toEqual({ action: 'attacking', targetId: combat.enemy })

  // --- Browser context menu is suppressed ---
  const prevented = await page.evaluate(() => {
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(ev)
    return ev.defaultPrevented
  })
  expect(prevented).toBe(true)

  // Resume so later tests are not affected by the pause.
  await page.keyboard.press('p')
})

test('world-anchored display overlays are pointer-transparent (#8 root cause)', async ({ page }) => {
  // Root cause of the #8 flake: drei <Html> renders its portal child with
  // pointer-events:auto by default. The floating HP/carry bars (and the hover
  // tooltip) sit right above entities — including exactly over the wood node's
  // screen position that test #8 right-clicks. The contextmenu then targeted
  // the overlay div instead of the canvas, and R3F computed the ray from
  // offsetX/Y relative to that div, so the command was silently dropped.
  await gotoAndStart(page)
  await snapshot(page)

  // (a) Floating carry/HP bar: must not intercept pointer events.
  const bar = page.locator('[data-testid="rts-progressbar"], [data-testid="rts-hpbar"]').first()
  await expect(bar).toBeAttached({ timeout: 30_000 })
  const barHit = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="rts-progressbar"], [data-testid="rts-hpbar"]')
    if (!el) return null
    const r = el.getBoundingClientRect()
    const hitEl = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return hitEl ? hitEl.tagName : null
  })
  expect(barHit).toBe('CANVAS')

  // (b) Hover tooltip: hover the wood node → tooltip mounts → must not intercept.
  const wood = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    const node = [...s.entitiesById.values()].find(
      (e) => e.type === 'resource_node' && e.resourceType === 'wood',
    )
    return node?.position ? { x: node.position.x, z: node.position.z } : null
  })
  expect(wood).toBeTruthy()
  const pt = await project(page, wood!.x, 0.4, wood!.z)
  const box = await page.getByTestId('rts-canvas').boundingBox()
  if (!box) throw new Error('canvas not found')
  await page.mouse.move(box.x + pt.x, box.y + pt.y)
  await expect(page.locator('.rts-tooltip')).toBeAttached({ timeout: 5_000 })
  await page.waitForTimeout(200) // drei positions the portal on the next frames
  const tipHit = await page.evaluate(() => {
    const el = document.querySelector('.rts-tooltip')
    const inner = el?.firstElementChild as HTMLElement | undefined
    if (!inner) return null
    const r = inner.getBoundingClientRect()
    const hitEl = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return hitEl ? hitEl.tagName : null
  })
  expect(tipHit).toBe('CANVAS')
})

test('box-select drag selects player units in the rectangle; shift adds (#9)', async ({ page }) => {
  // Der Test saß schon vor #80 bei ~84–90 s nah am 90s-Config-Budget unter
  // SwiftShader; im #68-Volllauf hat ein einziger langsamer Frame-Zyklus
  // (Resume-`keyboard.press` am Ende) ihn über die Linie gehoben — isolated
  // gemessen 1.5 m. Gleiches Muster wie building-silhouettes (#80): lokales
  // Budget mit Margin statt globaler Erhöhung.
  test.setTimeout(150_000)
  await gotoAndStart(page)
  // #80: Der Fog-Overlay-Layer kostet auf dem Software-Rasterizer FRAME-TIME;
  // dieser Test lief schon vor #80 bei ~84s nah am 90s-Timeout. Die Selektion
  // selbst ist store-basiert und fog-neutral — das Fog-Gate deckt
  // fog-of-war.spec.ts ab, hier läuft der Test ohne Nebel.
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { getState(): { setGraphics: (p: Record<string, unknown>) => void } } }
    }
    w.__rts?.store.getState().setGraphics({ fogOfWar: false })
  })
  await snapshot(page)
  await page.keyboard.press('p') // pause: frozen unit positions
  expect((await snapshot(page)).phase).toBe('paused')

  // Two player units and their screen positions.
  const pts = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    const out: { id: string; x: number; z: number }[] = []
    s.entitiesById.forEach((e, id) => {
      if (e.type === 'unit' && e.faction === 'player_1' && e.position) {
        out.push({ id, x: e.position.x, z: e.position.z })
      }
    })
    return out
  })
  expect(pts.length).toBeGreaterThanOrEqual(2)

  const getSelection = () =>
    page.evaluate(() => {
      const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
      return w.__rts!.store.getState().selection!.selectedUnitIds
    })
  const clearSelection = () =>
    page.evaluate(() => {
      const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
      w.__rts!.store.getState().selectUnits?.([])
    })
  const overlay = page.locator('[data-testid="box-select-overlay"]')

  // --- Drag a rectangle around both units -> both selected ---
  const p1 = await project(page, pts[0].x, 0.4, pts[0].z)
  const p2 = await project(page, pts[1].x, 0.4, pts[1].z)
  const box = await page.getByTestId('rts-canvas').boundingBox()
  const rx1 = box!.x + Math.min(p1.x, p2.x) - 25
  const ry1 = box!.y + Math.min(p1.y, p2.y) - 25
  const rx2 = box!.x + Math.max(p1.x, p2.x) + 25
  const ry2 = box!.y + Math.max(p1.y, p2.y) + 25
  await page.mouse.move(rx1, ry1)
  await page.mouse.down()
  await page.mouse.move(rx2, ry2, { steps: 6 })
  await page.mouse.up()
  expect((await getSelection()).sort()).toEqual([pts[0].id, pts[1].id].sort())

  // --- Small drag (< threshold): no overlay, no box selection ---
  await clearSelection()
  // #80: "empty ground" cannot be a hardcoded point — worker positions at
  // pause time are wall-clock dependent (auto-gather), and a unit within the
  // click radius (4) is legitimately selected by the ground click. Scan
  // candidates near the base and pick one with >= 10 clearance from every
  // player unit (click radius + screen-projection slack).
  const emptyWorld = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    const units: { x: number; z: number }[] = []
    s.entitiesById.forEach((e) => {
      if (e.type === 'unit' && e.faction === 'player_1' && e.position) units.push(e.position)
    })
    const candidates: [number, number][] = [
      [25, 25],
      [30, 25],
      [25, 30],
      [30, 30],
      [20, 30],
      [30, 20],
    ]
    for (const [x, z] of candidates) {
      if (units.every((u) => Math.hypot(u.x - x, u.z - z) >= 10)) return { x, z }
    }
    return null
  })
  expect(emptyWorld, 'no empty-ground candidate with >= 10 clearance').not.toBeNull()
  const empty = await project(page, emptyWorld!.x, 0, emptyWorld!.z)
  const cx = box!.x + empty.x
  const cy = box!.y + empty.y
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 3, cy + 3)
  expect(await overlay.isVisible()).toBe(false)
  await page.mouse.up()
  expect(await getSelection()).toEqual([])

  // --- Large drag shows the overlay while dragging ---
  await clearSelection()
  await page.mouse.move(rx1, ry1)
  await page.mouse.down()
  await page.mouse.move(rx1 + 60, ry1 + 60, { steps: 4 })
  expect(await overlay.isVisible()).toBe(true)
  await page.mouse.up()
  expect(await overlay.isVisible()).toBe(false)

  // --- Shift+drag adds to the existing selection ---
  await clearSelection()
  await clickWorld(page, pts[0].x, 0.4, pts[0].z) // select unit 1
  expect(await getSelection()).toEqual([pts[0].id])
  await page.keyboard.down('Shift')
  await page.mouse.move(rx2, ry2)
  await page.mouse.down()
  await page.mouse.move(pts[1].x > pts[0].x ? rx1 : rx2, ry1, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  const sel = await getSelection()
  expect(sel).toContain(pts[0].id)
  expect(sel).toContain(pts[1].id)

  // Resume so later tests are not affected by the pause.
  await page.keyboard.press('p')
})

test('rally point routes spawned units; queue cancel refunds (#10)', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await snapshot(page) // waits for the test bridge

  // Pause: deterministic economy for the refund assertions below.
  await page.keyboard.press('p')
  await expect
    .poll(async () => (await snapshot(page)).phase, { timeout: 5_000 })
    .toBe('paused')

  // Find the player's town center and select it via the store.
  const tcId = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    let found: string | null = null
    s.entitiesById.forEach((e, id) => {
      if (e.type === 'building' && e.faction === 'player_1' && e.buildingType === 'towncenter') found = id
    })
    return found
  })
  if (!tcId) throw new Error('no player town center found')
  await page.evaluate((id) => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    w.__rts!.store.getState().selectBuilding?.(id)
  }, tcId)

  const rallyBtn = page.getByTestId('rally-button')
  await expect(rallyBtn).toBeVisible({ timeout: 10_000 })

  // Grant gold, queue a worker (50g) through the panel …
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { setState(p: { playerResources: { wood: number; gold: number } }): void } }
    }
    w.__rts!.store.setState({ playerResources: { wood: 100, gold: 500 } })
  })
  const goldBefore = (await snapshot(page)).gold
  await page.getByRole('button', { name: /\+Worker/ }).click()

  // … the queue item appears even while paused and costs 50g …
  const cancelBtn = page.getByTestId('queue-cancel-0')
  await expect(cancelBtn).toBeVisible({ timeout: 5_000 })
  expect((await snapshot(page)).gold).toBe(goldBefore - 50)

  // … cancelling removes it and refunds 50% (worker: 50g -> +25g).
  await cancelBtn.click()
  await expect(cancelBtn).toBeHidden()
  expect((await snapshot(page)).gold).toBe(goldBefore - 25)

  // Rally mode: Rally button, then a ground click at (35, 0, 15).
  await rallyBtn.click()
  await expect(rallyBtn).toContainText('Rally…')
  await clickWorld(page, 35, 0, 15)
  const rally = await page.evaluate((id) => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    return w.__rts!.store.getState().rallyPoints?.[id] ?? null
  }, tcId)
  expect(rally).not.toBeNull()
  expect(Math.abs(rally!.x - 35)).toBeLessThan(1.5)
  expect(Math.abs(rally!.z - 15)).toBeLessThan(1.5)

  // Queue another worker and resume: the fresh unit must head to the rally.
  await page.getByRole('button', { name: /\+Worker/ }).click()
  await expect(page.getByTestId('queue-cancel-0')).toBeVisible()
  await page.keyboard.press('p') // resume

  // #79: deterministic sim time via the bridge (driveSim rationale). The
  // predicate observes the walk MID-flight (action 'moving' + rally target),
  // so evaluate it after every tick and accept "was true at any tick" — same
  // semantics as the old poll, independent of render fps.
  const sawRally = await page.evaluate((id) => {
    const w = window as unknown as {
      __rts?: {
        store: {
          getState(): {
            entitiesById: Map<string, unknown>
            tickTurn(): void
          }
        }
      }
    }
    const seen = (s: { entitiesById: Map<string, unknown> }) => {
      let ok = false
      s.entitiesById.forEach((value) => {
        const u = value as unknown as {
          type?: string
          baseId?: string
          action?: string
          target?: { x: number; z: number } | null
        }
        if (u.type === 'unit' && u.baseId === id && u.action === 'moving' && u.target) {
          ok = Math.abs(u.target.x - 35) < 1.5 && Math.abs(u.target.z - 15) < 1.5
        }
      })
      return ok
    }
    for (let i = 0; i < 4000; i++) {
      const s = w.__rts!.store.getState()
      if (seen(s)) return true
      s.tickTurn()
    }
    return false
  }, tcId)
  expect(sawRally, 'spawned worker should walk to the rally point').toBe(true)
})

test('control groups and build/goto hotkeys work end to end (#11)', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await snapshot(page) // waits for the test bridge

  // Pause for determinism — hotkeys still work while paused.
  await page.keyboard.press('p')
  await expect
    .poll(async () => (await snapshot(page)).phase, { timeout: 5_000 })
    .toBe('paused')

  // Create two player warriors and select them via the bridge.
  const ids = await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    const s = w.__rts!.store.getState()
    const a = s.addUnit!({ unitType: 'warrior', position: { x: 12, y: 0, z: 12 } })
    const b = s.addUnit!({ unitType: 'warrior', position: { x: 14, y: 0, z: 12 } })
    s.selectUnits!([a, b])
    return [a, b]
  })

  // Ctrl+1 assigns the selection to control group 1.
  await page.keyboard.press('Control+1')
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
          return w.__rts!.store.getState().controlGroups?.['1']
        }),
      { timeout: 5_000 },
    )
    .toEqual(ids)

  // Deselect, then press 1: the group is recalled.
  await page.evaluate(() => {
    const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
    w.__rts!.store.getState().selectUnits!([])
  })
  await page.keyboard.press('1')
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
          return [...(w.__rts!.store.getState().selection?.selectedUnitIds ?? [])].sort()
        }),
      { timeout: 5_000 },
    )
    .toEqual([...ids].sort())

  // Build hotkey: q toggles the barracks build mode on and off.
  await page.keyboard.press('q')
  expect((await snapshot(page)).buildMode).toBe('barracks')
  await page.keyboard.press('q')
  expect((await snapshot(page)).buildMode).toBeNull()

  // goto base: b selects the player's town center.
  await page.keyboard.press('b')
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const w = window as unknown as { __rts?: { store: { getState(): StateLike } } }
          return w.__rts!.store.getState().selection?.selectedBuildingId
        }),
      { timeout: 5_000 },
    )
    .toBeTruthy()
})

test('keys typed into text inputs do not trigger hotkeys (BUG-012 guard, #11)', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await snapshot(page)

  // Open the settings panel and focus the pause keybinding input.
  // (#73: retry-aware open; explicit focus precondition — if the click did
  // not land on the input, 'p' would become a hotkey and pause the game.)
  await setSettingsOpen(page, true)
  const input = page.getByLabel('pause keybinding')
  await input.click()
  await expect(input).toBeFocused()
  await input.fill('') // clear the default binding so the value assertion is exact

  // Typing 'p' into the input must NOT pause the game: the text-entry
  // guard swallows hotkeys while a text field has focus (BUG-012).
  await input.press('p')
  expect((await snapshot(page)).phase).toBe('playing')

  // The character still reaches the input (binding captured, not eaten).
  await expect(input).toHaveValue('p')
})

test('workers respawn at the town center and restart the economy (#5)', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()
  await snapshot(page) // waits for the test bridge to attach

  // Kill every gatherer through the bridge -> the economy is fully dead.
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { getState(): StateLike & { removeUnit(id: string): void } } }
    }
    const s = w.__rts!.store.getState()
    for (const [id, e] of Array.from(s.entitiesById.entries())) {
      if (e.type === 'unit' && (e as { unitType?: string }).unitType === 'worker') {
        s.removeUnit(id)
      }
    }
  })

  // Income must be frozen now (no gatherers left).
  const frozenGold = (await snapshot(page)).gold
  await page.waitForTimeout(1500)
  expect((await snapshot(page)).gold).toBe(frozenGold)

  // Grant production gold and select the town center (seeded at 16, 16).
  await page.evaluate(() => {
    const w = window as unknown as {
      __rts?: { store: { setState(p: { playerResources: { wood: number; gold: number } }): void } }
    }
    w.__rts!.store.setState({ playerResources: { wood: 50, gold: 200 } })
  })
  await clickWorld(page, 16, 1, 16)

  // The town center's spawn panel lists gatherers with their costs (#5).
  const workerBtn = page.getByRole('button', { name: /\+Worker/ })
  await expect(workerBtn).toBeVisible({ timeout: 10_000 })
  await expect(workerBtn).toBeEnabled()
  await workerBtn.click()
  await expect(page.getByTestId('queue-cancel-0')).toBeVisible()

  // The worker spawns, gets auto-assigned to a node and deposits ->
  // income resumes above the post-cost balance (200 - 50 + deposit).
  // #79: deterministic sim time via the bridge (see economy test) — respawn
  // timer + walk + first deposit fit comfortably in 60 s of sim.
  // #82 (DEC-011): the worker harvests ANY node type — on the pinned seed
  // the nearest node is a wood node, so the assertion tracks total income,
  // not gold alone (mirrors the economy test's wood + gold check).
  await driveSim(page, 60)
  const resumed = await snapshot(page)
  expect(
    resumed.wood + resumed.gold,
    'income should resume after the worker respawns (#5)',
  ).toBeGreaterThan(150)
})

test('pause key freezes the simulation and resumes it', async ({ page }) => {
  await gotoAndStart(page)
  await expect(page.getByTestId('rts-canvas')).toBeVisible()

  await page.keyboard.press('p')
  expect((await snapshot(page)).phase).toBe('paused')

  const frozen = (await snapshot(page)).wood + (await snapshot(page)).gold
  await page.waitForTimeout(1500)
  const stillFrozen = (await snapshot(page)).wood + (await snapshot(page)).gold
  expect(stillFrozen).toBe(frozen)

  await page.keyboard.press('p')
  expect((await snapshot(page)).phase).toBe('playing')

  // Economy runs again once unpaused. driveSim (DEC-016): the deposit is a
  // sim-time fact (the dt clamp in #6 decouples sim time from wall time at
  // headless frame rates), so advance sim time deterministically instead of
  // racing a wall-clock window.
  await driveSim(page, 90)
  expect((await snapshot(page)).wood + (await snapshot(page)).gold).toBeGreaterThan(frozen)
})

test('shows a friendly fallback when WebGL is unavailable', async ({ browser }) => {
  // Simulate a browser without WebGL (disabled GPU / blocklisted driver):
  // getContext returns null for webgl*, everything else keeps working.
  const context = await browser.newContext()
  await context.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype
    const original = proto.getContext
    proto.getContext = function (this: HTMLCanvasElement, contextId: string, ...rest: unknown[]) {
      if (contextId === 'webgl' || contextId === 'webgl2') return null
      return Reflect.apply(original, this, [contextId, ...rest])
    } as unknown as typeof proto.getContext
  })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByTestId('webgl-fallback')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'WebGL is not available' })).toBeVisible()
  await context.close()
})