# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Playwright E2E suite: `tests/e2e/gameplay.spec.ts` (6 tests — economy, settings panel, build-menu placement, spawn panel, pause, WebGL fallback) with a `window.__rts` test bridge (store access + world→screen projection). Run locally with `npm run test:e2e`; CI runs it in the `e2e` job.
- Accessibility: UI scaling up to 200% (Settings → Accessibility → UI Scale: 100/125/150/200%), applied to all DOM overlays (HUD, Build menu, Settings panel, Match log panel) via CSS zoom so layout and pointer hit-testing stay correct.
- Accessibility: colorblind-safe status bar palette (Okabe-Ito: blue/orange/vermillion) for HP bars and gathering progress bars, toggleable in Settings → Accessibility.
- Settings persistence for the new accessibility options (clamped/normalized through the existing `sanitizeSettings` storage seam).
- Tests: accessibility settings, palette logic, panel rendering, win-condition regression, `toPublic` live-view regression (141 total).
- Repo hygiene: `node_modules` removed from git tracking (17k files committed before `.gitignore` existed).

### Fixed
- White screen on WebGL-less browsers: a failed WebGL context creation crashed the React tree (blank page). The app now probes WebGL support and renders a fallback screen with actionable hints (enable hardware acceleration, check `chrome://gpu`, update driver / try another browser), plus an error boundary around the canvas for late failures. Covered by a new E2E test that stubs `getContext`.
- Instant game-over on match start: the AI faction spawned with no buildings, so the win condition ("all enemy buildings destroyed") triggered on tick 1. Win condition now tracks factions that ever had a building, and the AI gets a deterministic starting base (towncenter + barracks) in the seeded terrain.
- Ground click plane was centered at the world origin but only half-covered the 0..50 map — clicks on the far half (building placement, area selection) did nothing. Plane re-centered on the map.
- `AStarPathfinder.toPublic()` returned an object whose `grid` getter lost `this`, so `pathGrid.grid` was always `undefined`.
- Game phase initialized to `'menu'` although no menu screen exists — the pause keybinding was dead code. Now starts in `'playing'`.
- Keybinding handler swallowed keys while non-text inputs (checkboxes etc.) had focus — the settings panel could not be closed with `,` after toggling an option.
- AI pacing rebalance: build times easy/normal/hard 30/20/10s (was 20/10/5s) — the old cadence let the AI rush the player before any defense could be queued.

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