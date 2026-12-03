# Three.js RTS Game — Task Tracker & TODOs

> Status synced with actual code on 2026-12-01. Scope reduced for solo project:
> local multiplayer, map editor, achievements, tutorial and i18n dropped.

## Phase P0: Projekt-Setup & Infrastruktur [🟢 done]

- [x] Vite + React TS template, deps installed (three, fiber, drei, zustand, uuid)
- [x] Basis-Scene: Camera, Ground Plane, Grid, OrbitControls
- [x] Raycaster utils + PointerEvents (select / move via lerp)

## Version P0 — MVP Proof of Concept [🟡 80%]

- [x] UnitEntity (Zylinder), BuildingEntity (Quader), ResourceNode (Kugel)
- [x] Zustand gameStore: entities, inventory, economy rates, production queue
- [x] HUD Overlay: Wood/Gold Counter + Unit-Status
- [x] PlacementSystem: Kollisionserkennung + blockCells in gameStore verdrahtet
- [x] GatheringSystem: läuft im tickTurn-Loop (worker→gold, lumberjack→wood); Fortschritts-Balken ✓ (ProgressLogic pure + ProgressBar-Komponente über drei Html; 11 Tests)
- [x] Build-Menü rechts klickbar ✓ (BuildMenu-Komponente + buildMode im Store; Ground-Click platziert Gebäude, Kosten werden abgebucht, Refund bei Kollision; 12 Tests)

**P0 Gesamtfortschritt:** █████████░ 90%

## Version P1 — Alpha "Vertical Slice" [🟡 60%]

- [x] A* Pathfinding (Grid, Gebäude als Hindernisse) — implemented
- [x] Dynamische Pfadanpassung bei neuen Gebäuden (`PlacementSystem.place` → `blockCells` in `addBuilding` verdrahtet); `unblockCells` row/col-Bug gefixt, Zellen werden beim Gebäudetod befreit
- [x] Mehrere Einheiten-Typen (worker/lumberjack/warrior/archer/sapper); Spawn-UI ✓ (`SpawnPanel.tsx`: Gebäude per Klick auswählbar, Spawn-Buttons pro Kasernen-Typ, Queue-Anzeige); 3 Tests ✓
- [x] Wirtschaftskette: Gather → Inventar → Return-to-base → Deposit verdrahtet (`gameStore.tickTurn`); E2E-Test ✓
- [x] KI-Gegner rudimentär (`src/systems/AISystem.ts`: Barracks produzieren Krieger, idle Einheiten greifen nächstes Spielerziel an; E2E-Test ✓)
- [x] Prozedurale Map (Terrain-Typen Gras/Wasser/Berg): `TerrainGenerator` (seeded mulberry32, deterministisch), Wasser/Berg impassable im Pathfinder-Grid, Spawn-Mitte garantiert Gras; Rendering `TerrainTiles`; 5 Tests ✓

**Alpha Gesamtfortschritt:** ██████████ 100%

## Version P2 — Beta "Playtest Ready" [🔴 0%] (Scope reduziert)

- [x] Kampfsystem: Attack/Cooldown/Range pro Unit-Typ, Tote entfernen (`src/systems/CombatSystem.ts`, in tickTurn verdrahtet); HP-Balken ✓ (`src/components/HPBar.tsx`, grün/orange/rot, nur bei Schaden)
- [x] Tech Tree Lite (`TechTreeSystem.ts`: 3 Pfade economy/military/defense, je 3 Tiers; Boni: Gather-Rate/Unit-HP/Building-HP; Gold-Abzug bei Tier-Fertigstellung; in tickTurn verdrahtet; 4 Tests ✓)
- [x] Win/Lose: feindliche Gebäude zerstört = Sieg (`src/systems/WinConditionSystem.ts`, per-tick evaluation, HUD banner)
- [x] Area Selection (`selectUnitsInArea` im Store, Ground-Click wählt Einheiten im Radius 4); 2 Tests ✓
- [x] Soundeffekte (WebAudio) + Tooltips (`SoundSystem.ts`: synthetische Tones pro Event select/move/hit/kill/deposit/production, kein AudioContext-Asset nötig, im Store verdrahtet; `TooltipSystem.ts` + `Tooltip.tsx`: Hover-Info für Einheiten/Gebäude/Ressourcen via onPointerOver; 4+4 Tests ✓)

~~Lokaler 2-Spieler-Modus~~ — DROPPED (Solo vs. AI reicht)

**Beta Gesamtfortschritt:** █████████░ 90%

## Version P3 — Release Candidate v1.0 [🟡 30%] (Scope reduziert)

- [x] 3 KI-Schwierigkeitsgrade (`AISystem` easy/normal/hard via Build-Time **und Kampf-Damage-Multiplier 0.7/1.0/1.3** — `DAMAGE_MULT` wird beim Targeting auf `attackDamage` angewandt; Tests ✓)
- [x] Settings Menu (Grafik + Keybindings) — `src/systems/SettingsSystem.ts` (pure logic + mockable `StorageLike` seam: quality presets, graphics flags antialias/shadows/showGrid/showHPBars, keybindings, sound volume/mute, `normalizeKey`/`clampVolume`/`effectiveGraphics`/`sanitizeSettings`/`resolveBinding`/`keybindingConflicts`); thin React panel `src/components/SettingsPanel.tsx`; wired into `gameStore` (settings actions + `handleKey` + paused-phase guard in `tickTurn`); `main.tsx` keydown listener + graphics flags applied to Canvas/GridMap/HPBar. 21 Tests ✓ (`tests/SettingsTests.test.tsx`)
- [x] README mit Installationsanleitung + Controls ✓ (committed + pushed 2026-12-02, commit 724aa96b)
- [~] CI: GitHub Actions (`ci.yml`: lint + typecheck + test + build + Pages-Deploy) am 2026-12-02 neu erstellt (Datei fehlte im Working Copy — alter Stand-Eintrag war stale), mit js-yaml validiert, lokal committed ✓; PUSH BLOCKIERT — PAT ohne `workflow`-Scope, GitHub verweigert Workflow-Dateien. Commit liegt lokal (HEAD), muss mit workflow-scoped Token gepusht werden; alle späteren Pushes bleiben blockiert, bis dieser Commit durch ist
- ~~Map Editor, Achievements, Tutorial, i18n~~ — DROPPED

**RC Gesamtfortschritt:** ███░░░░░░░ 30%

## Bug Tracker (nur reale, verifizierte Bugs)

| ID | Beschreibung | Priorität | Status | Phase |
|----|-------------|-----------|--------|-------|
| BUG-001 | GatheringSystem.ts fehlte im Repo (Import im Store) | Critical | 🟢 Fixed 2026-12-01 | MVP |
| BUG-002 | uuid in gameStore importiert, fehlte in package.json | Critical | 🟢 Fixed 2026-12-01 | MVP |
| BUG-003 | A* Tippfehler `tentativeG+gh` → undefined Variable | Critical | 🟢 Fixed 2026-12-01 | MVP |
| BUG-004 | GameWorld: Y-Position nutzte z-Koordinate (Einheiten schweben falsch) | High | 🟢 Fixed 2026-12-01 | MVP |
| BUG-005 | Canvas-Import in GameWorld fehlte | High | 🟢 Fixed 2026-12-01 | MVP |
| BUG-006 | Duplicate OrbitControls-Dateien (identisch) | Low | 🟢 Fixed 2026-12-01 | MVP |
| BUG-007 | Tests testen nur Rendering (renderToString), keine Pathfinding-/Store-Tests | Medium | 🟢 Fixed 2026-12-02 — `tests/SystemsTests.test.ts` deckt A*, Placement, Movement, Gathering, TechTree, Terrain, Selection ab (29 Tests); zusätzlich CombatTests (10), AISystemTests (8), SoundTests (4), TooltipTests (4) | Alpha |

## Design Decisions Log

| # | Entscheidung | Begründung | Datum |
|---|-------------|------------|-------|
| DEC-001 | Three.js statt Babylon.js | Leichtgewicht, React-Integration via fiber | - |
| DEC-002 | Simple Geometrien als Figuren | Fokus Gameplay, performant | - |
| DEC-003 | Zustand Store für State | Einfach, deklarativ, DevTools | - |
| DEC-004 | Grid-basierte Map | Deterministisch, einfache Pfadfindung | - |
| DEC-005 | Vite statt Webpack | bereits im Repo; Plan korrigiert | 2026-12-01 |
| DEC-006 | Vitest statt Jest | bereits installiert; Playwright erst für E2E in Beta | 2026-12-01 |
| DEC-007 | Kein lokaler Multiplayer / Map Editor / Achievements | Solo-Scope, Timeline ~80-90d → ~40-50d | 2026-12-01 |
| DEC-008 | ECS nur ab >100 Einheiten via InstancedMesh einführen | aktueller Store-Ansatz reicht für Alpha | 2026-12-01 |
