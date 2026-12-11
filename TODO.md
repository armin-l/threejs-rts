# Three.js RTS Game — Task Tracker & TODOs

> Status synced with actual code on 2026-12-09 (Re-Sync nach Epic 1–6 / Issues #1–#30, #40, #41).
> Scope reduced for solo project: local multiplayer, map editor, achievements, tutorial and i18n dropped.
> Test-Stand: **355 Unit-Tests** (Vitest, 41 Files) + **40 E2E-Tests** (13 Playwright-Specs).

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

## Version P2 — Beta "Playtest Ready" [🟢 done] (Scope reduziert)

- [x] 5+ Einheiten-Typen ✓ (`worker/lumberjack/warrior/archer/sapper` in `types/index.ts`)
- [x] 7+ Gebäudetypen — 6 buildable ✓ (`BuildMenuLogic.ts`: barracks, bow_caserne, mine_fortress, watchtower, fortress, mill) + towncenter als Start-HQ (nicht buildbar) = 7 Typen im Typsystem
- [x] Tech Tree (Light) ✓ — Tier-Fertigstellung via Research-Ticks; "Forschungs-Gebäude als Prerequisite" bewusst nicht umgesetzt (Lite-Scope, DEC-007-Geist)
- [x] Win/Lose ✓ (Town-Center-Defeat-Regel via `everHadTownCenter`-Historie implementiert)
- [x] **Spiel-Log & Replay:** Letzter Matchverlauf gespeichert im LocalStorage ✓ — `MatchLogSystem.ts` (StorageLike-Seam wie Settings, 200-Events-Cap) + `MatchLogPanel.tsx`; verdrahtet in gameStore (building/unit/deposit/kill/tech/gameover); 5 Tests ✓
- [x] Soundeffekte ✓, Tooltips ✓, Area Selection ✓
- [x] **Zoom-Bounds Limitierung** ✓ — `CameraBounds.ts` (min 8 / max 120) + `OrbitCameraControl.tsx` jetzt real (drei OrbitControls mit min/maxDistance, maxPolarAngle gegen Untertauchen) und in den Canvas eingebunden; 4 Tests ✓
- [x] **Performance:** Stabil 60 FPS (>40 Einheiten) ✓ — Benchmark `tests/PerformanceBenchmark.test.ts`: 45 Einheiten, avg 0.04 ms / p95 0.07 ms pro Tick (Budget 16 ms); InstancedMesh laut DEC-008 erst ab >100 Einheiten nötig
- [x] Bugfixing Round ✓ (BUG-001..007 alle fixed)

~~Lokaler 2-Spieler-Modus~~ — DROPPED (Solo vs. AI reicht)

**Beta Gesamtfortschritt:** ██████████ 100% — Spiel-Log/Replay, Zoom-Bounds und Performance-Benchmark sind umgesetzt (Playwright-E2E bleibt offen, gehört aber zu P3)

## Version P3 — Release Candidate v1.0 [🟡 90%] (Scope reduziert)

- [ ] **Balancing Pass** — TEILWEISE (KI-Pacing rebalanced: Build-Time easy/normal/hard 30/20/10s statt 20/10/5s; Win-Condition-Härtung verhindert Instant-Game-Over). Restlich blockiert auf Playtest-Daten
- [x] **Playwright E2E** ✓ — `playwright.config.ts` + **13 Specs / 41 Tests** (`gameplay` 14, `menu` 4, `minimap` 4, `gameover` 3, `camera` 3, `ghost` 3, `layout` 3, `labels` 2, `building-silhouettes`/`faction-colors`/`hit-feedback`/`resource-visuals`/`unit-silhouettes` je 1); Test-Bridge `window.__rts` (Store + world→screen-Projektion) in `main.tsx`. CI-Job `e2e` in `ci.yml` ✓. Unit-Tests: 344/344 grün.
- [x] 3 KI-Schwierigkeitsgrade (`AISystem` easy/normal/hard via Build-Time **und Kampf-Damage-Multiplier 0.7/1.0/1.3** — `DAMAGE_MULT` wird beim Targeting auf `attackDamage` angewandt; Tests ✓)
- [x] Settings Menu (Grafik + Keybindings + Accessibility) — `src/systems/SettingsSystem.ts` (pure logic + mockable `StorageLike` seam: quality presets, graphics flags antialias/shadows/showGrid/showHPBars, keybindings, sound volume/mute, accessibility uiScale/colorblindPalette, `normalizeKey`/`clampVolume`/`clampUiScale`/`normalizePalette`/`effectiveGraphics`/`sanitizeSettings`/`resolveBinding`/`keybindingConflicts`); thin React panel `src/components/SettingsPanel.tsx`; wired into `gameStore` (settings actions + `handleKey` + paused-phase guard in `tickTurn`); `main.tsx` keydown listener + graphics flags applied to Canvas/GridMap/HPBar. 28 Tests ✓ (`tests/SettingsTests.test.tsx`)
- [x] README mit Installationsanleitung + Controls ✓ (committed + pushed 2026-12-02, commit 724aa96b)
- [x] CI: GitHub Actions (`ci.yml`: lint + typecheck + test + build + Pages-Deploy) am 2026-12-03 recreated und gepusht ✓ (commit 9e39a635). Der alte PAT-Block war stale: der Git-Remote nutzt SSH, das Workflow-Datei-Verbot gilt nur für Token-Pushes. `vite.config.ts` nutzt `base: './'` (relativ), passt für Pages-Deploy aus `dist/`
- [x] **Accessibility** ✓ — UI-Scaling 100–200% (`uiScale` in Settings, CSS-zoom auf allen DOM-Overlays: HUD/BuildMenu/SettingsPanel/MatchLogPanel) + colorblind-sichere Status-Bar-Palette (Okabe-Ito, `colorblindPalette`-Setting, wired in HPBar + ProgressBar über `ProgressLogic.barColor`). Tests: +12 (SettingsTests 21→28, ProgressTests 11→16)
- [x] **Changelog & Release Notes** ✓ — `CHANGELOG.md` angelegt (Keep-a-Changelog-Format, MVP/Alpha/Beta/Unreleased-Abschnitte)
- [x] Bug Tracker Cleanup ✓ (alle BUG-001..007 triagiert als fixed)
- ~~Map Editor, Achievements, Tutorial, i18n~~ — DROPPED

**RC Gesamtfortschritt:** █████████░ 90% (offen: Balancing Pass restlich [blockiert auf Playtest-Daten]; E2E + Accessibility + CI erledigt)

## Post-Release: Epics 1–6 & Issues #1–#30, #40, #41 [🟢 done 2026-12-09]

> Sim-Harness (`tests/helpers/simClock.ts`, `npm run sim`) ist die Beleg-Basis für die ✓-Hakli unten.
> Alle Einträge durch Commits + Tests gedeckt (siehe CHANGELOG.md [Unreleased]).

- [x] **Sim-Harness + Balancing** ✓ — deterministischer Fake-Clock-Test-Harness, World-Seeder, Tick-Loop; Bot-vs-Bot-Benchmark `npm run sim` (#41); Sim-Regression #3/#5 + Wirtschaftsinvarianten (#40)
- [x] **Epic 1 Wirtschaft (#1–#6)** ✓ — Gatherer-Freeze nach erstem Deposit behoben; Yield pro Sekunde + dt-skaliert; Tick-dt geclamped [16ms,100ms]; manuelle Single-Path-Research + TechPanel; Produktionskosten; TC produziert Gatherer; Worker-Respawn am TC. E2E: „working economy" + „workers respawn"
- [x] **Epic 2 Steuerung (#7–#11)** ✓ — präzise Klick-Selektion + Shift-Add (#7); Rechtsklick-Smart-Commands move/attack/gather (#8); Box-Select-Drag (#9); Rally-Point + Queue-Cancel-Refund (#10); Kontrollgruppen + Build/Spawn-Hotkeys + goto-base (#11). E2E deckt alle ab
- [x] **Kampf/KI/AI (#12–#15)** ✓ — Combat respektiert Fraktionsgrenzen (#12); typspezifische Gebäude-HP (#13); AI-Build-Cycle — KI expandiert (#14a); Placement-Konnektivitäts-Guard + Unreachable-Give-up (#15); Balancing-Report
- [x] **Win/Menu/UX (#16–#20)** ✓ — Win-Condition-Tiebreak (Draw + optional Time-Limit, #16); Build-Menü am rechten Rand (#17); Game-Over-Banner + Restart (#18); Hauptmenü mit Schwierigkeit + Seed (#19); zentrale Label-Map, keine Roh-Type-Keys in UI (#20)
- [x] **Epic 5 Visuals (#21–#26)** ✓ — Build-Ghost mit Validity-Feedback (#21); Canvas-2D-Minimap mit Click-to-Focus (#22); 7 Gebäude-Silhouetten (#23); Fraktionsfarben + CVD-Palette (#24); Ressource-Visuals Baum/Kristall (#25); 5 Einheiten-Silhouetten (#26)
- [x] **Epic 6 Game-Feel (#28, #29, #30)** ✓ — Kamera zentriert + Pfeiltasten-Pan (#30); Treffer-Flash + Death-Fade (#28); Audio-Gain-Hüllkurven (keine Klicks/Pops) + 4 neue Events (#29)
- [x] **CI-Härtung** ✓ — Pages-Build/Deploy in getrennte Jobs gesplittet (Artifact-Lookup-Race #451 vermieden); #8-E2E-Flake (pointer-transparente Html-Overlays) behoben

## Bug Tracker (nur reale, verifizierte Bugs)

| ID | Beschreibung | Priorität | Status | Phase |
|----|-------------|-----------|--------|-------|
| BUG-001 | GatheringSystem.ts fehlte im Repo (Import im Store) | Critical | 🟢 Fixed 2026-12-01 | MVP |
| BUG-002 | uuid in gameStore importiert, fehlte in package.json | Critical | 🟢 Fixed 2026-12-01 | MVP |
| BUG-003 | A* Tippfehler `tentativeG+gh` → undefined Variable | Critical | 🟢 Fixed 2026-12-01 | MVP |
| BUG-004 | GameWorld: Y-Position nutzte z-Koordinate (Einheiten schweben falsch) | High | 🟢 Fixed 2026-12-01 | MVP |
| BUG-005 | Canvas-Import in GameWorld fehlte | High | 🟢 Fixed 2026-12-01 | MVP |
| BUG-006 | Duplicate OrbitControls-Dateien (identisch) | Low | 🟢 Fixed 2026-12-01 | MVP |
| BUG-007 | Tests testen nur Rendering (renderToString), keine Pathfinding-/Store-Tests | Medium | 🟢 Fixed 2026-12-02 — `tests/SystemsTests.test.ts` deckt A*, Placement, Movement, Gathering, TechTree, Terrain, Selection ab (29 Tests); zusätzlich CombatTests, AISystemTests, SoundTests (12, inkl. Hüllkurven #29), SoundWiringTests (6), TooltipTests | Alpha |
| BUG-008 | `phaseConfig` startete mit `'menu'`, obwohl es keinen Menü-Screen gibt → Pause-Keybinding war Dead Code | High | 🟢 Fixed 2026-12-07 — Init auf `'playing'`; E2E-Test deckt Pause ab | RC |
| BUG-009 | Instant-Game-Over: KIstartete ohne Gebäude → `WinConditionSystem` siegte auf Tick 1 ("all enemy buildings destroyed"); KI hatte zudem keine Produktionsbasis | Critical | 🟢 Fixed 2026-12-07 — `everHadBuilding`-Historie in WinCondition + KI-Basis (TC + Barracks) deterministisch im seeded Terrain gesät; Regressionstests | RC |
| BUG-010 | `AStarPathfinder.toPublic()`: Getter `grid` verlor `this` (Objekt-Literal) → `pathGrid.grid` immer `undefined` | High | 🟢 Fixed 2026-12-07 — Arrow-Closure auf Pathfinder; Regressionstest in SystemsTests | RC |
| BUG-011 | Ground-Click-Plane (50×50) im Ursprung zentriert → deckte nur World −25..+25, hintere Map-Hälfte (0..50) nicht klickbar (Platzierung + Area-Select) | High | 🟢 Fixed 2026-12-07 — Plane auf Map-Zentrum (25, 25) verschoben; E2E-Platzierungstest deckt ab | RC |
| BUG-012 | Keybinding-Guard verschluckte `,` (Settings) nach Fokus auf Checkbox → Panel ließ sich nicht mehr schließen | Medium | 🟢 Fixed 2026-12-07 — Guard blockt nur Text-Eingaben (TEXTAREA/contentEditable/text-inputs), Checkbox/Radio/Range/etc. passieren durch; E2E-Test deckt ab | RC |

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
| DEC-009 | Kein Save/Load — Solo-Scope beibehalten | DEC-007-Geist; Match-Log (LocalStorage, 200-Event-Cap) deckt Alpha ab; vollen Store serialisieren (Entities/Resources/Tech/Queue + Migrationen) wäre Aufwand L ohne geforderten Nutzen — Option (a) aus #48 | 2026-12-10 |
| DEC-010 | Tech-Boni strikt `player_1`-only + retroaktiv bei Tier-Abschluss | #62: KI forschte nie, erhielt aber gratis HP/Gather-Rate-Boni. Boni gelten nur für player_1-Entities; abgeschlossene Tiers erhöhen bestehende player_1-Units/Gebäude je +1 maxHp/hp (Spawn-only hätte späte Forschung wertlos gemacht) | 2026-12-10 |
| DEC-011 | Auto-Gather: nächste Node beliebigen Typs, kein Gold-first | #82: Gather-Resource kommt aus `node.resourceType`, nicht aus dem Unit-Typ; `lumberjack` entfällt. Idle Worker wählen die nächste Node unabhängig vom Typ (kein Gold-first) — einfachste Regel, kein Pref-Rating nötig | 2026-12-10 |
| DEC-012 | Mill-Bonus = Option (a): +5 Inventar-Kapazität pro Mühle, dynamisch aus Mühlen-Zahl | #61: Mühle war bisher reines Deko-Gebäude. Kapazitäts-Bonus (statt Rate-Erhöhung) wirkt sich nur auf Round-Trips aus → keine Wirtschaftsverzerrung, kein Capping nötig; dynamische Berechnung (`countMills`) statt retroaktiver Bonus, damit zerstörte Mühlen den Bonus sofort wieder nehmen. Wirkung sichtbar via Tooltip (`Carry: X/Y`) + Progress-Bar-Denominator | 2026-12-10 |
| DEC-013 | Gebäude werden als Baustelle platziert: 25 % HP (angreifbar), keine Funktion, bis `BUILD_SECONDS` abgelaufen sind | #64: Bauten waren sofort funktionsfähig → kein Counter-Play-Fenster, kein Risk/Reward beim Vorposten. Site-State (`state:'site'` + `buildRemaining`) statt Separat-Entity; Gates zentral (`queueProduction`, `productionPhase`, `countMills`, `findBaseFor`) statt Feature-Ifs; Cancel = 50 % Refund (analog Unit-Queue); Startbasen seeded mit `instant:true` (kein Baufenster beim Match-Load); `undefined`-State zählt als 'done' (Backwards-Compat) | 2026-12-10 |
| DEC-014 | Spawn-Koordinaten sind Hinweise, keine Garantien — der Seeder snappt jede Entität auf die nächste gültige, erreichbare Zelle | #77: hardcodierte Startkoordinaten (TC 16,16 / Kaserne 32,24 / Nodes / Worker) kollidierten mit dem Zufallsgelände (~15 % unpassierbar pro Zelle) → in ~1/7 Matches fehlte die Spieler-Basis lautlos, Nodes/Worker standen auf Wasser/Bergen. Preferred-spot-first + Ring-/Range-Scan-Fallback; Nodes + Worker nur in der BFS-Reachable-Component der TC; Gebäude-Platzierung retryt die Kandidatenliste gegen den Connectivity-Guard (#15). Test-Harness delegiert an das echte `seedWorld` (keine Koordinaten-Duplette mehr); `seedSimWorld` testet damit ab jetzt dieselbe Platzierung wie das Spiel | 2026-12-11 |
| DEC-015 | Map-Größe ist ein Match-Parameter: Menü-Presets 64/96/128 (Default 96), Store-Default bleibt 50×50 | #79: `startMatch({ mapSize })` tauscht Terrain + Pathfinder-Grid in einem Schritt; alle Render-Schichten folgen der Ausdehnung — Kamera zentriert neu (Offset bleibt erhalten, isometrischer Winkel + Pann-Richtung stabil), Sonne/Schatten/Klick-Ebene skalieren (die 50×50-Ebene ließ Klicks außerhalb tot), Fog/Grid/Minimap waren bereits terrain-getrieben. Node-Platzierung flächenproportional via `ResourcePlacer` (zuvor 2 hardcodierte Nodes = 200 Reserven — Wirtschaft starb nach wenigen Depots): 1 Gold+Holz-Paar pro 20×20 Zellen, mirror-symmetrisch um das Map-Zentrum (Fairness per Konstruktion), deterministische Mengen via mulberry32. E2E-Suite pinnt über die Test-Bridge auf die kalibrierte 50×50-Karte — ein Menü-Default darf die Kalibrierung nicht stillbrechen; Menü-Flow (Presets, Start-Button) bleibt in menu.spec abgedeckt | 2026-12-11 |
| DEC-016 | E2E-Simzeit deterministisch über die Test-Bridge (`driveSim`), Bridge-`project()` aktualisiert die Matrix vor dem Projizieren | Headless-Software-Rendering misst ~2 fps (Probe): Wall-Clock-Polling + dt-Clamp [16 ms, 100 ms] machte Economy/Production/Combat-Tests maschinengeschwindigkeitsabhängig. Der Clamp ist ausdrücklich getestet (TurnLoopRegression: Stall darf Units nicht teleportieren) — er wird NICHT erhöht; stattdessen treiben die Tests `tickTurn` in einer Schleife (≥16 ms Simzeit pro Aufruf, unabhängig von Render-fps). `v.project()` liest `matrixWorldInverse` — stale, wenn seit der letzten Kamera-Bewegung kein Frame gerendert wurde (gameover-Banner-Test lief auf die stale-Matrix); der Bridge-Projector refreshed sie jetzt. Pixel-Tests warten zusätzlich auf einen komposittierten Frame; hit-flash erzwingt zwei rAF-Ticks vor dem Screenshot (Probe 2026-12-11: der Fix ist das komposittete Frame, nicht die Emissive-Logik) | 2026-12-11 |
| DEC-017 | Zoom-Grenze ist span-proportional (`maxCameraDistanceFor`); gameover-Banner-Sanity prüft die Orbit-States statt einer Projektion; resource-visuals klassifiziert Kristallgold satte-basiert statt per Fix-Farbreferenz | (a) Der gameover-Test (#18) war auf den alten Fix-Max-Clamp geeicht und fiel durch den Span-Clamp (120 auf der gepinnten 50-Karte): Sanity jetzt `getCameraTarget() == Focuspunkt` — der Banner-Contract (viewport-fix) bleibt unverändert geprüft. (b) Die Farbreferenz (214,183,47) war nur auf GPU/hellerem Rendering erreichbar: Headless-SW-Rasterizer schattet die kleinen Kristalle dunkelgoldbraun (nur ~12 px innerhalb TOL 60, Probe-Histogramm). Klassifikation jetzt `r > g > b, (r-b)/r ≥ 0.7, r ≥ 40` — deckt helle CI-Töne UND dunkle SW-Töne ab, Stammenbraun (S ~0.4), Gras und Himmel bleiben ausgeschlossen (wood-Box gold ≤ 2 bestätigt: 0 px). Quality-Pin in resource-visuals zurückgenommen (Referenzen wurden ohne Pin kalibriert); Zoom 3→7 Wheel-Events (OrbitControls: fester 0.95-Faktor pro Event → ~24 Zellen Distanz). | 2026-12-11 |
| DEC-018 | Terrain: iid-Würfelwürfeln ersetzt durch seed-getriebene Patch-Parameter + Blob-Wachstum + 2 Majority-Glättungspasses + Einzelzell-Repair (Repair nach Center-Patch) | #78. Rein majority-CA ist bei ~8 % Coverage eine Zerfallsmaschine (Gras gewinnt immer); Survival/Growth-CA instabil (gemessen: 0 % bis 31–56 % über 5 Seeds). Stabile Form = gesäte Blobs als CA-Eingang (Parameter pro Seed: Blobanzahl flächenproportional, Größenband 4–9/3–8), CA nur zur Kantenglättung. Repair nach dem Center-5×5: der Center-Patch kann eine Einzelzelle direkt außerhalb als Insel stehen lassen (gemessen an seed 777777, Zelle (20,17)). Folge-Kalibrierung: Seed 1337/50×50 ändert sein Layout (Kasernen-Platz (32,24) jetzt Berg) → SeedWorldTests auf Seed 3 (erster Seed mit allen klassischen Plätzen als Gras, verifiziert 1–400), E2E-Barracks-Klick liest die Position aus dem Store statt fixer Koordinaten; faction-colors vergleicht nach dem Toggle Delta-Zahlen — stehendes Wasser im Crop-Fenster liegt innerhalb TOL der Default-Blue-Referenz und ist über den Toggle statisch, ein Null-Assert wäre feldabhängig, ein Delta-Assert nicht | 2026-12-11 |
| DEC-019 | Terrain-Visuals: Baked-Base-Plane bleibt 1 Draw Call; Relief/Deko laufen als gedeckelte InstancedMeshes, Wasser-Animation als maskiertes Overlay — alles rein visuell, Raycast deaktiviert | #81. Deko-Plan ist ein reiner, testbarer Planner (`TerrainDecor.ts`): seed-bar (mulberry32), Dichte-Kapps DEC-008-Budget (Tufts ≤600, Rocks ≤250), Zellentyp-Disziplin (Tufts nur Gras, Rocks/Relief nur Berg, Wasser dekoriert nie). Wasser-Animation: Wave-Tile (RepeatWrapping) + Per-Cell-Alpha-Maske — die Animation driftet nie über Biom-Grenzen, keine Sim-Kopplung (Render-Clock). Raycast auf allen neuen Layers aus, damit die Klick-Ebene Interaktionsfläche bleibt — „kein Logik-Eingriff" ist so vertraglich, nicht nur Absicht. Screenshot-Doku in `docs/screenshots/` | 2026-12-11 |
| DEC-020 | Fog of War (#27a) als CONSUMED State: `visibilitySets`/`visibilityVersion` statt der in #27(b) entfernten Dead-Sets; inkrementeller, referenzgezählter `VisibilityTracker`; ein Tracker pro Store-Instanz | #80. Die alten `visibleUnitIds`/`visibleBuildingIds`/`visibleResourceNodes` waren nie gelesen (Dead State, #27(b)) — #80 baut denselben Datenfluss neu, aber von Anfang an konsumiert: UnitsLayer/BuildingsLayer filtern über `isEntityRendered`, `FogOverlay` dimmt nicht-gesehene Zellen (Alpha-Maske, 2 Zustände), Minimap filtert Enemy-Dots (Terrain + Resource-Nodes bleiben sichtbar, klassische RTS-Konvention). Sicht-Radien pro Klasse: Unit 5, Gebäude 7, TC 8 Zellen (euklidische Scheiben, exakte Gauss-Zahlen 81/149). Zell-Keys floren statt runden — Entity-Positionen sitzen auf Zell-Zentren (col+0.5), `Math.round` würde sie eine ganze Zelle verschieben; Floor ≙ `AStarPathfinder.toGrid` und der Fog-Mask-Pixelindex. `sync()` ist inkrementell (Roster-Diff gegen den Prev-Snapshot): nur Spawn/Movement/Tod/Riss kosten Footprint-Arbeit, ein Full-Recompute läuft nie pro Tick; `visibilityVersion` steigt nur bei echter Set-Änderung (Roster-Cadence wie `entityVersion`, nie Per-Tick-Churn). Referenz-Zählung hält Zellen sichtbar, solange irgendeine Quelle sie deckt (Überlappung zweiter Gebäude). Toggle `graphics.fogOfWar` default AN, persistiert über `sanitizeSettings`; own faction + fog-aus rendern alles (Accessibility). Deterministisch + pure → Unit-Tests ohne Store (VisibilitySystemTests), E2E-Concealment-Test (fog-of-war.spec) beweist den Render-Gate. Die Layer subscribe zusätzlich `settings.graphics.fogOfWar` (setGraphics bumpet keine Version — ein Toggle auf pausiertem Match liesse sonst einen stale Filter zurück) und `tickTurn()` lässt den Tracker-Sync ganz weg, solange der Toggle aus ist: fog-aus kostet per Tick null, schwere Visual-Specs behalten ihr Frame-Budget | 2026-12-11 |
| DEC-021 | Idle-HP-Regeneration (#65): Einheiten mit `action === 'idle'` heilen 1 HP/s (dt-skaliert), nur bei `hp < maxHp` und ohne `dying`-Flag; Regel + Rate in purem `src/systems/RegenLogic.ts` (`isRegenEligible`/`regenHealAmount`), ausgeführt als `regenPhase` zwischen tech- und combat-Phase; Aufruf über das bisher ungenutzte `entitySlice.heal()` (Cap auf maxHp, frische Root-Referenz nach #33); faction-agnostisch — die KI regeneriert symmetrisch | #65: `heal()` war implementiert, aber kein System rief es auf — jeder Kampf war endgültig, Camping/Regeneration fehlte als Gameplay. Kleine Rate (1 HP/s) bewusst: Erholung als Option (zurückziehen, atmen, wieder angreifen), kein Frontline-Heil-Spam. Pure Modul wie AggroLogic → Sim-Harness testbar; Balancing vor/nachher per `npm run sim` (100 Seeds) dokumentiert | 2026-12-11 |
| DEC-022 | Unit-Separation als Soft-Repulsion im Movement-Pass: `separationPhase` nach `movementPhase`, Grid-Buckets + paarweiser Push (MIN 0.75, max 0.2/Seite/Tick), `attacking`/`dying` ausgenommen | #68: Alle Orders konvergieren auf denselben Punkt (Gruppenmove, Rally, Auto-Gather, Return-to-Base) → die ganze Gruppe stand in einer Zelle, Minimap = ein Punkt. Soft-Separation statt harter Blocker: kein Pathing-Eingriff (Waypoints bleiben gültig, der End-of-Tick-Nudge-Sweep repariert Pushes ins Blockade-Terrain), deterministisch über ID-Paare (gleiche Runs = gleiche Ergebnisse; exakte Overlaps lösen sich in eine aus beiden IDs abgeleitete, stabile Richtung auf). `attacking` bleibt ausgeschlossen: CombatSystem re-pathed Units in Reichweite — ein Push würde gegen die Chase-Logik oszillieren; Melee-Cluster auf ein Ziel lesen sich als Kampf, nicht als Stack-Bug. Bucket-Scan (3×3) hält es O(n·Nachbarn) statt O(n²) — Benchmark messbar: 45u avg 0.97 ms, 150u 1.6 ms, 120er-Chase 1.97 ms (Budget 16 ms). Nebeneffekt, korrekt per DEC-011: separation-verteilte Worker bekommen beim Auto-Gather teilweise unterschiedliche Nachbar-Nodes (nächste Node wins) — weniger contention am selben Objekt | 2026-12-11 |
