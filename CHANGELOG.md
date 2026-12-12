# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Instanced unit rendering above the DEC-008 threshold (#70): above 100 visible units (`shouldUseInstancedUnits`), unit bodies switch from one React mesh tree per unit to pooled `InstancedMesh` batches — one batch per silhouette kind × part (`src/systems/InstancedUnits.ts` + `src/components/InstancedUnitsLayer.tsx`), matrices and instance colours written by a single per-frame driver. Below the threshold the classic `LiveUnit` path runs unchanged (no risk for short matches); the selector architecture (#36) is untouched. The React overlays that dominated large-army cost — selection ring, HP bar and gathering progress bar (three drei `<Html>` nodes) — mount only for units whose overlays carry information (selected / damaged / gathering; `needsBarOverlay`), via a stable membership signature so the overlay layer re-renders on membership changes only, never per tick. Behaviour is identical to the classic path: positions, faction tints and accent tools, #28 hit flash (instance-colour whitening), #28 death fade (scale-out), click/right-click selection and commands via instanceId→unit mapping, fog filtering. 150-unit render benchmark (`tests/InstancedUnits.test.ts`): full-frame instance write avg 0.32 ms / p95 0.52 ms, membership scan 0.01 ms — far under the 16 ms frame budget. Covered by 16 new tests (threshold rule, overlay rules, store-driven membership, batch construction, writer contract, benchmark).
- Unit separation / anti-stacking (#68, DEC-022): groups no longer collapse into a single cell — every tick, overlapping units are softly pushed apart to a minimum centre distance of 0.75 world units (max 0.2 per side per tick, so arrival behaviour is untouched). The rule lives in a pure module (`src/systems/SeparationSystem.ts` → `separateUnits`) using grid buckets with a 3×3 neighbourhood scan — O(n·neighbours), not O(n²) — and runs as a `separationPhase` right after `movementPhase`. Deterministic: pair order and exact-overlap resolution derive from entity ids, never map-iteration luck. `attacking` units are exempt (CombatSystem re-paths them into range every tick — a push would oscillate against the chase logic); melee clusters on a target read as a fight, not a stack bug. `dying` corpses are never pushed. Gatherers now spread around a node within gather range instead of stacking on one point, and the minimap shows a formation instead of a single dot. Benchmark impact measured: 45u avg 0.97 ms / 150u 1.6 ms / 120-unit chase 1.97 ms per tick — far under the 16 ms budget. Covered by the new `SeparationTests` suite (8 tests: rule matrix + sim invariants for group-move spread and gatherer distribution).
- Idle HP regeneration (#65): damaged units recover 1 HP/s while idle (dt-scaled, capped at `maxHp`) — camping/regeneration becomes real gameplay instead of every wound being permanent. The rule lives in a pure module (`src/systems/RegenLogic.ts` → `isRegenEligible`/`regenHealAmount`) and runs as a `regenPhase` between the tech and combat phases; it is faction-agnostic so the AI regenerates symmetrically. Wired through the existing (previously unused) `entitySlice.heal()`. Covered by the new `RegenTests` suite (9 tests); win rates documented before/after via `npm run sim` (100 seeds).
- Aggro & retaliation (#66): units that take a hit no longer stand there and die — combat-capable units retaliate against their attacker (via the existing `attackUnit` path, faction guard #12 intact), while gatherers flee toward their base (reusing the `returning` branch). The rule lives in a pure function (`src/systems/AggroLogic.ts` → `decideAggro`) and is wired into BOTH hit paths (melee `onHit` + projectile impacts), so it is symmetric for player and AI. Busy units keep their course: units with a live combat target or an explicit move order are not pulled off it (no aggro ping-pong); only idle/gathering units and auto-gather commuters react. Covered by the new `AggroTests` suite (9 tests incl. a sim-harness scenario: an AI wave vs. an idle army).
- Construction sites (#64, DEC-013): freshly placed buildings are now construction sites — 25 % HP (attackable counter-play), no production, no mill bonus, no base function — and rise to full HP after per-type `BUILD_SECONDS` (10–30 sim seconds). Sites show a blue construction bar + tooltip countdown; the spawn panel offers cancel with 50 % refund; starting bases are seeded pre-built (`instant: true`). Covered by a new `ConstructionTests` suite (13 tests).
- Playwright E2E suite: **13 specs / 41 tests** (`gameplay`, `menu`, `minimap`, `gameover`, `camera`, `ghost`, `layout`, `labels`, `building-silhouettes`, `faction-colors`, `hit-feedback`, `resource-visuals`, `unit-silhouettes`) with a `window.__rts` test bridge (store access + world→screen projection). Run locally with `npm run test:e2e`; CI runs it in the `e2e` job.
- Accessibility: UI scaling up to 200% (Settings → Accessibility → UI Scale: 100/125/150/200%), applied to all DOM overlays (HUD, Build menu, Settings panel, Match log panel) via CSS zoom so layout and pointer hit-testing stay correct.
- Accessibility: colorblind-safe status bar palette (Okabe-Ito: blue/orange/vermillion) for HP bars and gathering progress bars, toggleable in Settings → Accessibility.
- Settings persistence for the new accessibility options (clamped/normalized through the existing `sanitizeSettings` storage seam).
- Tests: accessibility settings, palette logic, panel rendering, win-condition regression, `toPublic` live-view regression — **344 unit tests total** (40 files).
- Repo hygiene: `node_modules` removed from git tracking (17k files committed before `.gitignore` existed).
- Deterministic sim harness: fake clock, world seeder and tick loop (`tests/helpers/simClock.ts`) plus a bot-vs-bot balancing benchmark (`npm run sim`, #41) — the regression backbone for economy/AI fixes.
- Economy (Epic 1, #1–#6): gatherers no longer freeze after the first deposit; gather yield is per-second and dt-scaled; tick dt clamped to [16ms, 100ms] so stalls cannot fast-forward the sim; manual single-path research with cost reserved at start + TechPanel progress UI; unit production costs; town center produces gatherers; workers respawn at the town center to restart the economy.
- Controls (Epic 2, #7–#11): precise unit click selection with shift-add; right-click smart commands (move / attack / gather); box-select drag with selection rings; rally point + production-queue cancel with refund; control groups (1–9), build/spawn hotkeys and goto-base.
- Combat / AI (#12–#15): combat respects faction boundaries; type-specific building HP; AI build cycle so the AI expands; placement connectivity guard + unreachable-target give-up; balancing report.
- Win / menu / UX (#16–#20): win-condition tiebreak (draw + optional time limit); build menu repositioned to the right edge; viewport-fixed game-over banner with restart; main menu with difficulty + seed selection; central label map (no raw type keys in UI).
- Visuals (Epic 5, #21–#26): build ghost preview with validity feedback; Canvas-2D minimap with click-to-focus; 7 distinct building silhouettes; faction colours with a colour-blind-safe palette toggle; resource-node visuals (wood tree clusters, gold crystal prisms); 4 unit silhouette recipes (prism bodies + accent tools).
- Game feel (Epic 6, #28–#30): camera centred on the map at start + arrow-key panning; hit flash + death fade combat feedback; WebAudio gain envelopes (no clicks/pops) with 4 new sound events (rally, place_invalid, tech_researched, gameover).
- The sapper is producible again (#63): the fortress queues sappers (50 wood / 70 gold) — the unit was a dead design object (combat stats + visuals existed, but no cost and no producer). Spawn panel, hotkeys and tooltips pick it up automatically.

### Fixed
- Units no longer walk through freshly placed buildings (#67): the pathfinder grid was updated when a building landed, but (a) cached paths survived the grid change and (b) units already mid-path kept consuming waypoints through the new building's cell. The cache is now invalidated on every `blockCells`/`unblockCells`, and the movement phase validates each moving unit's next waypoint against the live grid — a blocked waypoint triggers exactly one re-path (A* only returns passable cells, so one repair per grid change suffices, no repath spam). A unit that ended up inside a newly blocked cell (placement does not check units) is nudged out to the nearest passable cell — the nudge sweep now also runs at the END of every tick, because construction/AI/production phases can block cells mid-tick after the movement-phase validation, so the invariant "no unit stands in a wall" holds at every observable tick boundary (mid-tick spawns included). Invariant covered by the new `PathInvalidationTests` suite (5 tests).
- Chase combat no longer runs A* every tick (#67): out-of-range attackers re-path only when their path ran out or the target's approach cell changed after a 250 ms cooldown (`COMBAT_REPATH_COOLDOWN_MS`) — while following a live path, combat makes zero pathfinder calls. The extended `PerformanceBenchmark` chases 120 units through a building wall with mid-run placements: avg 0.8 ms / p95 2.0 ms per tick, far under the 16 ms budget.
- E2E suite hardened against flakiness (#73): the settings-panel hotkey tests now retry the ',' key press while polling the store (a single keydown can be lost before the listener/first frame is up), the text-input guard asserts `toBeFocused()` before typing, the mill-placement assertions poll instead of reading the store once right after the click, and CI gets `retries: 2` (local runs stay fail-fast). Verified: all four affected specs pass against real Chromium.
- Spawn no longer breaks on random terrain (#77): the seeder hardcoded TC (16,16), barracks (32,24), nodes (12,28)/(28,12) and workers (8,8)/(24,16) — while the seeded terrain makes ~15 % of every cell impassable. On unlucky seeds the player base silently failed to place (addBuilding → null, return value ignored), nodes could land on water and workers inside mountains. Placements now treat their preferred spots as hints: nearest-valid-cell fallbacks (ring/range scans), nodes and workers seeded inside the TC's reachable component (BFS), and building placement retries down the candidate list against the connectivity guard. The test harness (`seedSimWorld`) delegates to the real `seedWorld` instead of duplicating the fragile coordinates. Covered by the new `SeedWorldTests` suite (8 tests, incl. adversarial seeds where the preferred spots are blocked).
- The mill did nothing (#61, DEC-012): each mill a faction owns now adds +5 inventory capacity to that faction's gatherers, applied dynamically from the mill count (destroying a mill removes the bonus again). The effect is visible in the worker tooltip (`Carry: X/Y`) and in the gathering progress bar; the mill's own tooltip states the bonus.
- Tech bonuses were faction-blind (#62): the AI received the player's HP and gather-rate bonuses even though it never researches. Boni now apply to `player_1` entities only, and completed tiers grow existing player units/buildings retroactively (+1 maxHp per tier).
- Gatherers credited the wrong resource pool (#82): the resource was derived from the unit type (worker → gold, lumberjack → wood), so a worker ordered onto a wood node produced gold and drained the wrong node. The gathered resource now comes from the target node's `resourceType`; the `lumberjack` unit type is removed — workers gather wood and gold at the same rate, and auto-assign picks the nearest node of any type (DEC-011).
- White screen on WebGL-less browsers: a failed WebGL context creation crashed the React tree (blank page). The app now probes WebGL support and renders a fallback screen with actionable hints (enable hardware acceleration, check `chrome://gpu`, update driver / try another browser), plus an error boundary around the canvas for late failures. Covered by a new E2E test that stubs `getContext`.
- Instant game-over on match start: the AI faction spawned with no buildings, so the win condition ("all enemy buildings destroyed") triggered on tick 1. Win condition now tracks factions that ever had a building, and the AI gets a deterministic starting base (towncenter + barracks) in the seeded terrain.
- Ground click plane was centered at the world origin but only half-covered the 0..50 map — clicks on the far half (building placement, area selection) did nothing. Plane re-centered on the map.
- `AStarPathfinder.toPublic()` returned an object whose `grid` getter lost `this`, so `pathGrid.grid` was always `undefined`.
- Game phase initialized to `'menu'` although no menu screen exists — the pause keybinding was dead code. Now starts in `'playing'`.
- Keybinding handler swallowed keys while non-text inputs (checkboxes etc.) had focus — the settings panel could not be closed with `,` after toggling an option.
- AI pacing rebalance: build times easy/normal/hard 30/20/10s (was 20/10/5s) — the old cadence let the AI rush the player before any defense could be queued.
- CI Pages deploy: split the pages build/upload from the deploy into separate jobs to avoid the same-job artifact-lookup race (actions/deploy-pages#451) that made deploys fail with "No artifacts named github-pages".
- E2E flake: world-anchored drei `Html` overlays are now pointer-transparent so they no longer swallow clicks meant for the canvas (#8).
- Archer silhouette colour: bow switched from teal to hot pink because teal collided with lit body faces (#30 follow-up).

## [0.1.0] - Beta / Release Candidate track

### Added
- Match Log & Replay: last match recorded to localStorage (200-event cap) via `MatchLogSystem`, surfaced in `MatchLogPanel`.
- Zoom bounds: `CameraBounds` (min 8 / max 120) with real drei `OrbitControls` (min/maxDistance, maxPolarAngle).
- Performance benchmark: 45 units tick at avg 0.04 ms / p95 0.07 ms per tick (verified against the 16 ms budget for 60 FPS).
- Sound effects (WebAudio) gated behind a real user gesture (`unlock()`), hover tooltips.
- AI difficulty levels: easy/normal/hard via build-time and combat-damage multipliers (0.7/1.0/1.3).
- Settings menu: graphics quality presets (low/medium/high) with antialias/shadows/grid/HP-bar flags, keybindings (with conflict detection), sound volume/mute; persisted through a mockable `StorageLike` seam.
- README with installation instructions, scripts, and controls; one-command launcher (`start.sh` / `npm start`).
- CI: GitHub Actions workflow (lint, typecheck, test, build, GitHub Pages deploy).

### Changed
- Real game loop wired store-driven rendering; gathering/production progress bars share pure `ProgressLogic` thresholds.

## [0.1.0-alpha] - Alpha "Vertical Slice"

### Added
- A* pathfinding on a grid with buildings as obstacles; dynamic path updates when buildings are placed or destroyed.
- Five unit types (worker, lumberjack, warrior, archer, sapper) and seven building types (towncenter plus six buildable).
- Economy chain: gather → inventory → return-to-base → deposit.
- Spawn UI: building selection and production queues per building type.
- Procedural terrain: seeded generator (grass/water/mountain), impassable cells blocked in the pathfinder.
- AI opponent: barracks produce warriors, idle units attack the nearest player target.
- Tech Tree (lite): 3 paths × 3 tiers with passive bonuses, gold costs, and research ticks.
- Win/lose conditions driven by town-center destruction.

## [0.1.0-mvp] - MVP Proof of Concept

### Added
- Vite + React + TypeScript scaffold with Three.js (react-three-fiber, drei), Zustand store.
- Base scene: camera, ground plane, grid, orbit camera.
- Entities: units (cylinders), buildings (boxes), resource nodes (spheres).
- Zustand gameStore: entities, inventory, economy rates, production queue.
- HUD overlay with wood/gold counters.
- Placement system with collision detection and blocked-cell bookkeeping.
- Gathering system driven by the turn loop.
- Clickable build menu: arm build mode, ground-click placement, cost deduction, refund on collision.