# Improvement Plan — Kompletter Code-Review (Dezember 2026)

> Review-Stand: Commit `1dd0dbf8` (main). Quelle: vollständige Lektüre von `src/` (~3.900 Zeilen),
> `tests/`, `docs/`, Config & CI. Alle kritischen Bugs wurden zusätzlich **empirisch per
> Store-Simulation** verifiziert (Fake-Clock, 180s Simulationslauf), nicht nur durch Code-Lesen.
>
> **Wichtigste Erkenntnis:** Der TODO.md-Status („Alpha 100 %", „Wirtschaftskette ✓ E2E ✓") ist
> irreführend. Das Spiel ist in seinem aktuellen Zustand **nicht spielbar**: Die Wirtschaft stirbt
> in der 1. Sekunde, Tech forscht sich ohne UI leer, und Einheiten können vom Spieler **überhaupt
> nicht kommandiert** werden. Die E2E-/Unit-Tests übersehen das, weil sie nur kurze Fenster bzw.
> die Store-API direkt testen — nie das Verhalten über Zeit.

---

## Legende

- **Priorität:** P0 = spiessrelevant/kaputt · P1 = deutlich spürbar · P2 = Qualität/Pflege · P3 = nice-to-have
- **Aufwand:** S < 1 h · M 1–4 h · L > 4 h
- Jeder Epic wird als GitHub-Issue mit Child-Issues geführt (diese Datei ist die Referenz).

---

## Epic 1 — 🔥 Kritische Gameplay-Bugs (P0)

### 1.1 Arbeiter sterben nach der ersten Ablieferung (Wirtschaftstod in < 1 s)
- **Befund:** `gameStore.ts:581–588` — beim `returning`-Zweig (Deposit → Rückweg zur Node) wird
  `u.targetId` **nicht gelöscht**. `targetId` zeigt auf die eigene Basis. Bei Ankunft an der Node
  (`gameStore.ts:593–594`) greift `if (u.targetId) { u.action = 'attacking' }` → der Arbeiter
  „greift" seine eigene Basis an. `CombatSystem` überspringt Worker/Lumberjack (nicht in
  `UNIT_COMBAT_STATS`), d. h. die Einheit friert für immer in `action='attacking'` ein.
  `GatheringSystem` verlangt `action='gathering'` → kein Weiterarbeiten.
- **Verifiziert:** Simulation: bei t=1 s sind beide Worker im State `attacking`, Ressourcen
  eingefroren bei wood=20/gold=20 (danach frisst Tech das Gold, → 0). Nach 180 s: keine Änderung.
- **Wirkung:** Ökonomie tot ab Sekunde 1. Kein Spielbarsein.
- **Lösung:** `u.targetId = undefined` im Returning-Zweig (Zeile ~585) setzen; alternativ
  `targetId` nur für Kampfbefehle verwenden und Gather-Ziele über `targetNodeId` lösen.
- **Akzeptanz:** Simulationslauf über 120 s: Ressourcen wachsen monoton, solange Worker leben;
  Regressionstest (Fake-Clock) als Teil von Epic 8.
- **Aufwand:** S

### 1.2 Tech forscht alle drei Pfade parallel, ohne UI, und saugt Gold leer
- **Befund:** `gameStore.ts:631–639` tickt `economy`, `military` UND `defense` gleichzeitig;
  `TechTreeSystem.tickResearch` (`TechTreeSystem.ts:38–63`) verlangt nur „Gold ≥ Kosten" und
  zieht die Kosten bei Abschluss ab (`gatherGold(-cost)`). Es gibt **keine Tech-UI-Komponente**
  und kein Start-/Stopp-Konzept. Forschung läuft automatisch, sobald Gold vorhanden ist.
- **Verifiziert:** Simulation mit 200 Gold, ohne Spieleraktion: nach 40 s
  `completed = {economy:2, military:2, defense:1}`, Gold 200 → 35.
- **Wirkung:** Der einzige Income-Quell (Worker-Deposits) wird automatisch in ein unsichtbares
  Tech-System umgewandelt. Der Spieler versteht nicht, warum sein Gold verschwindet.
- **Lösung (Entscheidung nötig):**
  a) **Empfohlen:** Echte Research-UI — ein aktiver Pfad, manuell startbar, Fortschrittsbalken,
     Kosten werden bei Start reserviert; oder
  b) Tech bis Epic „Content" entfernt/stummgeschaltet (Scope-Entscheidung wie DEC-007).
- **Akzeptanz:** Kein Goldverlust ohne explizite Spieleraktion; Test deckt „kein Auto-Research" ab.
- **Aufwand:** M (a) / S (b)

### 1.3 Produktion kostet keine Ressourcen — Einheiten sind gratis
- **Befund:** `gameStore.ts:343–349` (`queueProduction`) prüft weder Kosten noch Kapazität;
  `SpawnPanel.tsx:34` reicht den Unit-Typ blind weiter. `BUILD_COST` existiert nur für Gebäude.
- **Wirkung:** Keine Ökonomie-Entscheidungen; spam ist gratis (nur Zeit limitiert). Balancing
  illusorisch.
- **Lösung:** `UNIT_COSTS`-Tabelle (wood/gold) einführen, in `queueProduction` prüfen + abbuchen,
  Refund/Cancel mit Teilrückerstattung. Kosten im SpawnPanel anzeigen.
- **Akzeptanz:** Unit-Spawn ohne genug Ressourcen unmöglich (UI disabled + Store-Guard); Test.
- **Aufwand:** M

### 1.4 Gathering-Rate ist frameabhängig (dt wird ignoriert)
- **Befund:** `GatheringSystem.ts:17` `GATHER_RATE = 5` wird **pro Frame** gutgeschrieben, nicht
  pro Sekunde (`tick()` erhält kein dt; `gameStore.ts:608` ruft ohne Zeitbasis auf). Bei 60 fps
  = 300/s, bei 144 fps = 720/s. Inventory (20) ist in 4 Frames (66 ms) voll.
- **Wirkung:** Auf schnellen Monitoren 2,4× schnelleres Einkommen; Zyklus (laufen→abliefern)
  dominiert die Ökonomie, die Rate ist egal.
- **Lösung:** `rate * dt` mit dt aus dem Game-Loop; Rate-Werte neu dimensionieren (z. B. 2/s pro
  Worker). Dasselbe Muster prüfen für `CombatSystem` (Cooldowns nutzen `Date.now()` — ok) und
  AI-Produktion (`BUILD_TIME` nutzt dt — ok).
- **Akzeptanz:** identicale Simulation bei dt=1/60 vs. dt=1/30 ergibt gleiche Ressourcen nach
  gleicher Spielzeit (Framerate-Unabhängigkeitstest).
- **Aufwand:** S

### 1.5 Worker können nie nachproduziert werden
- **Befund:** `SPAWNABLE_BUILDINGS`/`SpawnPanel` erlaubt nur `barracks` + `bow_caserne`
  (je warrior/archer). Town Center produziert nichts. Worker/Lumberjack sind unersetzlich.
- **Wirkung:** Verlieren alle Worker (KI greift sie an!) → Einkommen permanent 0, Spiel unrettbar.
- **Lösung:** Town Center (und später Mill) als `worker`/`lumberjack`-Producer freigeben;
  Kosten s. 1.3.
- **Akzeptanz:** Worker nach Tod within 30 s nachproduzierbar; E2E-Test.
- **Aufwand:** S

### 1.6 Kein dt-Clamp beim Tab-Wechsel (Zeitsprünge)
- **Befund:** Game-Loop (`main.tsx`, `const dt = (now - last) / 1000`) clamped nicht nach oben.
  Nach 60 s im Hintergrundtab: ein Tick mit dt=60 → Units teleportieren, Produktions-Queues
  springen, Combat-Cooldowns überspringen. (`tickTurn` clampet nur nach *unten* auf 0.016.)
- **Lösung:** `dt = Math.min(dt, 0.1)` im Loop (oder Fixed-Timestep mit Accumulator).
- **Akzeptanz:** Tab verbergen 30 s → beim Zurückkommen kein Sprung (manuell testbar; Unit-Test
  für Clamp-Helfer).
- **Aufwand:** S

---

## Epic 2 — 🕹️ Befehls- & Steuerungsebene (fehlender RTS-Kern)

> **Grundsatzbefund:** `moveUnit`/`attackUnit`/`selectUnits`/`selectBuilding` werden aus **keiner**
> UI-Komponente aufgerufen (grep: 0 Hits in `src/components`). Die einzige Spielereingabe ist
> Linksklick auf den Ground → Area-Select (Radius 4, `main.tsx:177`) + Klick auf Gebäude.
> Das Spiel ist eine **Zuschauer-Simulation**, kein RTS. Die kompletten Kommando-Systeme
> (MovementSystem, CombatSystem, GatheringSystem-Befehle, `attackUnit`) sind implementiert und
> getestet — aber für den Spieler unerreichbar.

### 2.1 Einheiten per Klick selektieren
- **Befund:** Units haben keinen Click-Handler (nur Ground + Gebäude). Area-Select (R=4) ist ungenau.
- **Lösung:** Click auf `UnitEntity` → `selectUnits([id])` (mit Modifier: Shift = add, Toggle);
  Click auf Ground ohne Selection → Deselect. Right-Click-Kontext (2.2) setzt voraus.
- **Akzeptanz:** Einzel-/Mehrfachselektion per Klick funktioniert; E2E.
- **Aufwand:** M

### 2.2 Right-Click-Kommandos: Move / Attack / Gather
- **Befund:** Es gibt kein `onContextMenu`/Rechtsklick-Handling irgendwo (grep: 0 Hits).
  `moveUnit`, `attackUnit` (gameStore) sind nur aus Tests/seedWorld erreichbar.
- **Lösung:** Rechtsklick auf Ground → Move (bestehendes `moveUnit` + Pfad); Rechtsklick auf
  feindliche Unit/Gebäude → Attack (`attackUnit`); Rechtsklick auf Resource Node mit Worker →
  Gather (Node-Targeting wie in seedWorld). Kontextmenü-Alternative (AoE-Style) als Option.
  `preventDefault` gegen Kontextmenü des Browsers.
- **Akzeptanz:** Worker sammeln nach Rechtsklick auf Node; Warrior greift KI an; E2E-Test
  (Playwright: Rechtsklick via `page.mouse.click({button:'right'})`).
- **Aufwand:** M–L

### 2.3 Drag-Box-Selection + Selektions-Ring
- **Befund:** Nur Radius-4-Area-Select; keine Box-Selection; selektierte Units sind **visuell
  nicht unterscheidbar** (kein Ring/Highlight — `selectUnits` ändert nur Store-State).
- **Lösung:** Links-Drag auf Ground → Auswahlbox (DOM-Overlay), bei Release alle Units in Box
  (fraktionseigen!) selektieren; Selection-Ring (flache Ring-Mesh unter Unit, Farbe nach Fraktion).
- **Akzeptanz:** Box-Selection + Ring sichtbar; Test.
- **Aufwand:** M

### 2.4 Rally Point + Queue-Cancel
- **Befund:** Gespawnte Units stehen an der Basis (`nearestPassableCell`, kein Rally). Keine
  Queue-Stornierung (`productionQueue` ist read-only für den Spieler).
- **Lösung:** Rally-Point-Modus (Rally nach Rechtsklick mit selektiertem Gebäude setzen);
  Cancel-Button pro Queue-Item (mit Teilrefund bei 1.3).
- **Aufwand:** M · **Akzeptanz:** Rally wird angesteuert; Cancel entfernt Item.

### 2.5 Control Groups & Hotkeys für Produktion
- **Befund:** Keybinding-System existiert (`SettingsSystem.resolveBinding`), aber nur
  pause/deselect/settings/save gemappt. Keine Hotkeys für Build-Menü/Spawn.
- **Lösung:** Strg+1..9 Control-Groups, Hotkeys für Build-Menü-Entries, `T` für Town Center
  (Spring zur Basis). Keybindings im SettingsPanel editierbar machen.
- **Aufwand:** M · **Akzeptanz:** Groups funktionieren; Konflikt-Prüfung vorhanden (existiert schon).

---

## Epic 3 — ⚔️ Kampf, KI & Balance

### 3.1 Keine Fraktionsprüfung im CombatSystem
- **Befund:** `CombatSystem.tick` prüft nur Distanz/Cooldown — verbündete oder eigene Einheiten
  könnten angegriffen werden (`attackUnit` ohne Fraktionscheck, `gameStore.ts:329–341`). Latent,
  wird relevant mit Epic 2 (Spieler-Kommandos) und AoE-Splash (falls später).
- **Lösung:** Target-Akzeptanz nur bei `target.faction !== attacker.faction`; Angriff auf
  Eigene/Alliierte ablehnen (+ Feedback-Sound).
- **Aufwand:** S

### 3.2 Alle Gebäude haben 100 HP — keine Typ-Differenzierung
- **Befund:** `gameStore.ts:389–390`: `hp: 100 + buildingHpBonus` für **jeden** Typ
  (Town Center = Wachturm = Festung = Mühle). `BUILD_COST` differenziert nur Preise.
- **Lösung:** `BUILDING_HP`-Tabelle (z. B. TC 1500, Barracks 800, Watchtower 600, Fortress 1200,
  Mill 500), in `addBuilding` anwenden; HP-Werte im Tooltip anzeigen.
- **Aufwand:** S

### 3.3 KI hat keine Ökonomie
- **Befund:** `AISystem` produziert nur Krieger aus bestehenden Gebäuden (`enqueueProduction`);
  die KI baut/sammelt nichts, hat keine Ressourcen. Auf hard (BUILD_TIME 10 s, Damage ×1.3)
  wird der Spieler ohne Ökonomie-Differenzierung überrannt, ohne dass die KI wirtschaftet.
- **Lösung (Schrittweise):** a) KI-Build-Cycle: TC → Barracks → weitere Gebäude via
  `PlacementSystem` (kostenlos, aber begrenzt durch Gebäude-Cap); b) später echte KI-Ressourcen.
- **Aufwand:** M (a) · **Akzeptanz:** KI baut über Zeit mindestens 1 Zusatzgebäude (Test).

### 3.4 Balancing-Pass (offener RC-Punkt aus TODO.md)
- **Befund:** TODO.md „Balancing Pass — TEILWEISE, blockiert auf Playtest-Daten". Nach Epic 1–3
  endlich machbar: Kosten (1.3), Gathering-Rates (1.4), Gebäude-HP (3.2), Damage/Range
  (`UNIT_COMBAT_STATS`: warrior 12/1.5 s, archer 8/4.0/1.5 s, sapper 20/1.5/2.5 s +3× Gebäude),
  AI-Difficulty (BUILD_TIME 30/20/10, DAMAGE_MULT 0.7/1.0/1.3).
- **Lösung:** Playtest-Runde (Menschen + Bot-vs-Bot-Simulation über `gameStore` mit Fake-Clock —
  die Repro-Infrastruktur aus Epic 8 ist das Werkzeug), dann Werte nachziehen.
- **Aufwand:** L (Kern: M, sobald Sim-Harness steht)

### 3.5 Win-Condition-Ecken
- **Befund:** `WinConditionSystem` — bei mehreren verbleibenden Opponents gewinnt beliebig
  `opponents[0]`; kein Zeitlimit/Score; Draw unmöglich.
- **Lösung:** Tiebreak (mehr Gebäude/Einheiten),optionales Zeitlimit; Grund im GameOverBanner
  wird schon übergeben — Anzeige prüfen.
- **Aufwand:** S

---

## Epic 4 — 🖥️ UI/UX

### 4.1 Build-Menü und HUD überlagern sich
- **Befund:** `BuildMenu.tsx` `PANEL_STYLE: top 12, left 12` und `HUDOverlay.tsx`
  `HUDOverlaySimple: top 12, left 12` — identische Position, beide absolute. DOM-Reihenfolge
  (`App`: SettingsPanel → BuildMenu → MatchLogPanel → HUDOverlaySimple) entscheidet, wer oben
  liegt → Resource-Anzeige und Build-Buttons kollidieren.
- **Lösung:** Layout neu planen: HUD oben links (Ressourcen), Build-Menü rechts oder unten
  (AoE-Style), Match-Log togglebar. `pointerEvents` nur auf echten Controls.
- **Aufwand:** S

### 4.2 Game-Over-Banner: Restart + Viewport-Verankerung
- **Befund:** `GameOverBanner` (`HUDOverlay.tsx`) hängt an Weltkoordinaten `[0, 12, 0]` via
  drei `<Html>` — bei away-camera **offline des Viewport**; kein Restart-Button, kein Dismiss.
  `seedWorld()` läuft nur beim Modul-Import → **Neustart nicht möglich** (kein Reset-Action im Store).
- **Lösung:** Banner als festes DOM-Overlay (wie SettingsPanel); `resetMatch()`-Action im Store
  (Entities/Resources/Tech/Queue leeren, seedWorld erneut ausführen, Phase → playing).
- **Aufwand:** M · **Akzeptanz:** E2E: Spiel verlieren → Neustart → neue Partie läuft.

### 4.3 Hauptmenü + Schwierigkeitswahl
- **Befund:** Phase startet hart in `playing` (BUG-008-Fix); keine Menü-Phase, Schwierigkeit
  fest `'normal'` in `seedWorld`.
- **Lösung:** Phase `'menu'` mit Start-Panel (Schwierigkeit easy/normal/hard, Map-Seed
  optional), Start → seedWorld + playing.
- **Aufwand:** M

### 4.4 Rohe Keys in der UI
- **Befund:** `TooltipSystem.BUILDING_LABELS` deckt nur 3 der 7 Typen ab → „mine_fortress",
  „watchtower", „fortress", „mill" erscheinen roh. SpawnPanel zeigt `buildingType`-Strings.
- **Lösung:** Labels für alle Typen (+ DE-Anzeige: „Kaserne" etc.); zentrales Label-Map.
- **Aufwand:** S

### 4.5 Build-Preview (Ghost)
- **Befund:** `buildMode` setzt nur den Cursor auf `crosshair`; es gibt keine Ghost-Vorschau,
  wo das Gebäude landet (validity nicht sichtbar). Klick auf ungültige Zelle → nichts, kein Feedback.
- **Lösung:** Halbtransparentes Ghost-Mesh folgt der Hover-Zelle (grün = valide via
  `canPlace`+`isBuildable`, rot = invalid); Klick-Feedback-Sound bei Ablehnung.
- **Aufwand:** M

### 4.6 Minimap
- **Befund:** Keine Minimap; 50×50-Map ohne Übersicht, Kamera-Panning manuell (Rechts-Drag).
- **Lösung:** Canvas-2D-Minimap (Terrain-Snapshot + Entity-Dots), Klick = Kamera-Sprung.
  Downlevel-Priorität P3, aber für RTS-Erwartung hoch.
- **Aufwand:** L

---

## Epic 5 — 🎨 Design & visuelle Differenzierung

### 5.1 Gebäudetypen sehen alle gleich aus
- **Befund:** `BuildingEntity` rendert für **alle** Typen denselben braunen Quader
  (`#8B5A2B`, Größe `bldg.buildingSize`). TC = Kaserne = Festung = Mühle visuell identisch.
- **Lösung:** Pro Typ eindeutige Silhouette aus Prismen (TC: großer Block + Flagge; Kaserne:
  niedriger Block + Tor; Wachturm: hoher schlanker Turm; Festung: broad wall; Mühle: Dach +
  Silo), Farbe pro Fraktion (→ 5.2).
- **Aufwand:** M

### 5.2 Fraktionsfarben fehlen
- **Befund:** Spieler- und KI-Gebäude/Einheiten identisch (`#8B5A2B` buildings,
  `#4A90D9` units für ALLE Fraktionen).
- **Lösung:** `FACTION_COLORS: { player_1: blau, neutral_ai: rot }` — Gebäude + Units +
  Selection-Ring; colorblind-palette-ok (Okabe-Ito, wie HPBar).
- **Aufwand:** S

### 5.3 Holz- und Gold-Nodes sehen gleich aus
- **Befund:** `ResourceNode` rendert für beide Typen eine **goldene Kugel** (`#FFD700`).
- **Lösung:** Wood: grüne/braune Baum-Prismen (Clustern), Gold: goldene Kristalle;
  Hover-Tooltip zeigt Typ + `amount`.
- **Aufwand:** S

### 5.4 Unit-Typen nicht unterscheidbar
- **Befund:** Alle Units = gleicher blauer Zylinder (`UNIT_COLOR`, `UnitEntity.tsx:20` — inkl.
  `as unknown as THREE.Color`-Hack). Worker vs. Warrior vs. Archer visuell gleich.
- **Lösung:** Silhouetten pro Typ (Worker: klein + Werkzeug; Archer: schlank + Bogen-Prisma;
  Sapper: niedrig + Fass), Größen-Scaling nach Typ.
- **Aufwand:** M

### 5.5 Fog of War / Sichtbarkeits-Sets sind Tot-State
- **Befund:** `visibleUnitIds`/`visibleBuildingIds`/`visibleResourceNodes` werdenpflegt
  (add/delete in gameStore), aber **nie für Rendering gelesen** — die Scene filtert nicht.
  Entweder ungenutzter Ballast oder halbfertiges Fog-of-War.
- **Entscheidung:** a) Fog of War bauen (Visibility-System, Shader/Maske) — L; oder
  b) Sets entfernen (Dead-Code-Bereinigung) — S. Empfehlung: b) jetzt, a) als späteres Feature.
- **Aufwand:** S (b) / L (a)

---

## Epic 6 — 📢 Game Feel, Audio & Feedback

### 6.1 Treffer-/Todes-Feedback
- **Befund:** Bei Hits/Kills passiert visuell **nichts** (nur ein Sound). HP-Balken verschwindet
  bei full HP, aber Treffer selbst sind stumm visuell.
- **Lösung:** Hit-Flash (Material emissive für 100 ms), Death-Fade (Scale/Opacity), optionale
  Damage-Numbers (drei Html, sparsam).
- **Aufwand:** M

### 6.2 Audio-Popcorns & fewer Events
- **Befund:** `SoundSystem` startet Gain hart auf `volume` (Clicks/Pops statt Hüllkurve);
  nur 6 Events; kein Music-Layer; kein Stereo/Position.
- **Lösung:** `exponentialRampToValueAtTime`-Hüllkurven; Events für build/place/tech-research/
  gameover ergänzen; Master-Volume-Fade bei Mute.
- **Aufwand:** S–M

### 6.3 Kamera: Zentrum + Tastatur-Panning
- **Befund:** OrbitControls-Target default (0,0,0), Map spannt 0..50 → **Ansicht zeigt auf die
  Map-Ecke**, nicht aufs Zentrum. Kein Tastatur-Panning, kein Edge-Scroll.
- **Lösung:** `controls.target.set(25, 0, 25)` beim Init + `camera.position` entsprechend;
  Pfeiltasten/WASD-Panning; optional Edge-Scroll.
- **Aufwand:** S

### 6.4 Bewegung:Diagonale +Facing
- **Befund:** A* nur cardinal (`DIRS` 4-Richtungen, `AStarPathfinder.ts`) → treppenförmige
  Pfade; Units rotieren nicht in Laufrichtung (Zylinder — erst mit 5.4 relevant).
- **Lösung (bewusst Scope-Entscheidung):** Diagonale nur mit Eck-Prüfung (keine Diagonalen durch
  Ecken) oder Beibehalten + leichtere Pfad-Glättung. Facing erst nach Unit-Modellen.
- **Aufwand:** M

---

## Epic 7 — 🏗️ Code-Qualität & Architektur

### 7.1 Dead Code entfernen (mit Tests aufräumen)
- **Befund (grep-verifiziert, 0 Aufrufer):**
  - `src/systems/PointerEvents.ts` — `updateUnitPosition` (Lerp-Bewegung) ungenutzt + irreführender
    Name (hat nichts mit Pointer Events zu tun); parallel zu `MovementSystem`.
  - `src/utils/Raycaster.ts` — komplett ungenutzt (R3F liefert `e.point`).
  - `src/systems/CameraBounds.ts` — `clampCameraDistance` ungenutzt (OrbitControls nutzt
    min/maxDistance direkt).
  - `HUDOverlay.tsx` → `ResourceBar` ungenutzt (`HUDOverlaySimple` ist live).
  - `gameStore.ts:456–463` `startProduction` + `:465–482` `advanceQueueTick` — doppeln die
    Inline-Logik in `tickTurn` Schritt 5 (nur Tests rufen sie auf → false confidence).
  - `src/components/GameWorld.tsx` — ungenutzter zweiter `<Canvas>` + `generateSampleEntities`
    + `GroundPlane` (nur `GridMap`-Export wird von main.tsx importiert → in eigene Datei ziehen).
- **Wirkung:** ~400 Zeilen + zugehörige Tests erzeugen Wartungslast und den Schein getesteter
  Features.
- **Akzeptanz:** `tsc`, Lint, 141 Tests grün nach Removal; keine export-Symbole ohne Verwender.
- **Aufwand:** M

### 7.2 Store-Mutationen → immutables Pattern
- **Befund:** `set((state) => { state.x = ...; return state })` mutiert direkt und gibt dieselbe
  Referenz zurück (ganz `gameStore.ts`, z. B. :228–240, :395–403, :651–657). Zustand
  Benachrichtigt Subscriber **nur** bei neuer Referenz — Updates propagateieren aktuell „zufällig"
  über das finale `set({turnState})` in `tickTurn`. Fragiles Halbtotes-Pattern.
- **Lösung:** `zustand/middleware/immer` (oder konsequente Immutable-Updates); Subscriptions
  granular per Selektor (→ 7.5).
- **Aufwand:** M

### 7.3 Typen härten
- **Befund:** `UNIT_COLOR = '#4A90D9' as unknown as THREE.Color` (`UnitEntity.tsx:20`);
  `'player_1' as FactionValue` / `'neutral_ai' as FactionValue`-Casts überall
  (gameStore:174/185/218/387/415); `Building.buildingType: string` statt Union;
  `UNIT_COMBAT_STATS: Record<string, …>` (Schlüssel untypisiert).
- **Lösung:** String-Literals als const-Union-Typen; `buildingType: BuildingTypeValue`;
  Color nur als String typen (R3F akzeptiert string) — Cast entfernen.
- **Aufwand:** S–M

### 7.4 Store-Slices (709-Zeilen-God-Object)
- **Befund:** `gameStore.ts` bündelt Entities, Ökonomie, Produktion, Tech, Settings, Match-Log,
  Input-Guards.
- **Lösung:** Slice-Pattern (`createStore((set,get)=>({...economySlice,...}))`), System-Instanzen
  bleiben Singleton-Module. Voraussetzung für 7.2-Refactor.
- **Aufwand:** M–L

### 7.5 Render-Performance: Store-Subscribe-Granularität
- **Befund:** `main.tsx` `useStoreState()` abonniert den **gesamten** Store → `Scene` re-rendert
  bei jedem Tick (60×/s) komplett; drei separaten `entities.filter`-Passen pro Render;
  `HPBar`/`ProgressBar` als drei-`<Html>`-DOM-Knoten pro Entity.
- **Lösung:** Selektoren (`useStore(s => s.entitiesById)` + `useMemo`), Filter的一次 durch
  `Map`-Iteration; HPBars erst unterhalb einer HP-Schwelle mounten (existiert) + später
  Billboard-Sprites statt Html.
- **Akzeptanz:** React-Dev-Profiler: Scene re-rendert nur bei Entity-/Selektions-Änderung, nicht
  pro Tick; Benchmark (bestehender PerformanceBenchmark) bleibt grün.
- **Aufwand:** M

### 7.6 Settings: Quality-Preset ist Tot-UI
- **Befund:** `effectiveGraphics()` (SettingsSystem:112) wird von ** nirgendwo** konsumiert;
  `main.tsx` liest roh `graphics.antialias/shadows`. Der Quality-Dropdown (low/medium/high)
  tut nichts.
- **Lösung:** `effectiveGraphics` in main.tsx anwenden (dpr, shadows, antialias); oder Preset
  entfernen.
- **Aufwand:** S

### 7.7 TestBridge absichern
- **Befund:** `window.__rts` (Store-Vollzugriff + Projektion) ist im **Produktions-Bundle** aktiv
  (main.tsx:216–241) — Cheat-Oberfläche + API-Surface.
- **Lösung:** Nur bei `import.meta.env.DEV` ODER per URL-Parameter `?testbridge=1` exponieren;
  E2E-Config setzt den Parameter.
- **Aufwand:** S

### 7.8 seedWorld als Import-Nebenwirkung
- **Befund:** `seedWorld()` läuft auf Modul-Eval-Ebene (`main.tsx` Ende) — Import-seitige Mutation,
  macht Tests/HMR empfindlich (bereits in der Debug-Session sichtbar).
- **Lösung:** Expliziter Init-Call in `App`-Mount (einmalig, idempotent) + `resetMatch()` (4.2).
- **Aufwand:** S

---

## Epic 8 — ✅ Tests, Doku & DX

### 8.1 Simulations-Regressionstests mit Fake-Clock (das fehlende Sicherheitsnetz)
- **Befund:** Die bestehenden Economy-Tests prüfen **ein** Deposit und enden — der
  Worker-Stuck-Bug (1.1) war 100 % unsichtbar. TODO.md/CHANGELOG markieren Features als ✓,
  obwohl das Spiel so nicht spielbar ist (Tracker ≠ Realität).
- **Lösung:** Wiederverwendbarer Harness: `Date.now`-Mock (+100 ms/Call), `tickTurn`-Loop über
  N Simulationssekunden, Invarianten-Assertionen (Ressourcen monoton während Worker leben;
  keine Action-State-Loops; kein Goldverlust ohne Spieler-aktion). **Vorlage: der verifizierte
  Repro-Test aus diesem Review (in Epic 1.1/1.2 dokumentiert).**
- **Akzeptanz:** Suite deckt 1.1–1.6 als Regressionen ab; CI-Lauf dauert < 30 s mehr.
- **Aufwand:** M

### 8.2 Bot-vs-Bot-Sim-Harness für Balancing (3.4)
- **Lösung:** Zwei AI-Instanzen gegen `gameStore` laufen lassen (Fake-Clock), Metriken
  (Ressourcen-Kurven, Überlebenszeit, Gebäude-Cap) als JSON → Balancing-Datenbasis.
- **Aufwand:** M

### 8.3 E2E-Ausbau nach Epic 2
- **Befund:** E2E deckt nur Store-Bridge-Tests ab (build/spawn/settings/pause), keine echten
  Mauseingaben.
- **Lösung:** Nach 2.1–2.3: Playwright-Tests für Click-Select + Right-Click-Move/Attack/Gather
  (`page.mouse.click(..., {button:'right'})`, `__rts.project()` für Koordinaten).
- **Aufwand:** M

### 8.4 Doku-Sync (TODO.md, CHANGELOG, README)
- **Befund:** TODO.md behauptet „Wirtschaftskette ✓ (E2E-Test ✓)", „Alpha 100 %" — widerlegt by
  Epic 1. Controls-Abschnitt README suggeriert Steuerung, die es nicht gibt (2.x).
- **Lösung:** Nach jedem Epic-Fix: TODO.md-Status korrigieren (echte Häkchen nur mit
  Sim-Test-Beleg), CHANGELOG-Eintrag, README-Controls aktualisieren.
- **Aufwand:** S

### 8.5 CI-Verfeinerung
- **Lösung:** (a) Bundle-Size-Budget (aktuell ~500 KB JS — drei.js dominiert; prüfen ob
  `manualChunks` für three/drei/react hilft bei Cache-Hits); (b) optional: `knip`/
  `eslint-plugin-unused-imports` für Dead-Code-Warnungen (7.1); (c) E2E-Job läuft bereits ✓.
- **Aufwand:** S

---

## Epic 9 — 🗺️ Content & Welt (later / Scope-entscheidend)

| # | Thema | Befund | Richtung | Aufwand |
|---|-------|--------|----------|---------|
| 9.1 | Mehrere Maps/Seeds | fester Seed 1337, 1 Map | Seed-Wahl im Menü (4.3), Map-Variationen (Startpositionen, Ressourcen-Layout) | M |
| 9.2 | Resource Depletion | `amount` wird nie dekrementiert (nur Tooltip zeigt ihn — Lüge) | Nodes erschöpfen sich (amount pro Deposit runter), visuell schrumpfen, neue Nodes spawnen | M |
| 9.3 | Save/Load | nur Match-Log (LocalStorage) | Scope-Entscheidung (DEC-007-Geist: eher nein) | L |
| 9.4 | More Units/Buildings | 5 Units, 7 Gebäude (Lite-Scope) | erst nach Balancing (3.4) — sonst mehr Balancing-Fläche | L |
| 9.5 | Projektile für Archer | Archer „schießt"即时 (Damage direkt) | kleine Projectile-Meshes (Line/Sphere) für Feel | M |

---

## Vorgeschlagene Abarbeitungs-Reihenfolge

1. **Epic 1** (kritische Bugs) — macht das Spiel überhaupt spielbar; 1.1+1.6 sind Tageseffort.
2. **Epic 8.1** (Sim-Tests) — parallel zu Epic 1, damit die Fixes regressionsgesichert sind.
3. **Epic 2** (Kommandoebene) — der Kern eines RTS; 2.1+2.2 zuerst.
4. **Epic 4.1/4.2/4.4** (UI-Quickwins: Overlap, Restart, Labels).
5. **Epic 3** (Kampf/KI/Balance) + **8.2** (Sim-Harness) → dann **3.4 Balancing** mit Daten.
6. **Epic 5/6** (Design & Feel) — Sichtbarkeit der Fraktionen (5.2) vor Balance-Playtests.
7. **Epic 7** (Refactors) — 7.1/7.3 sofort nebenbei, 7.2/7.4/7.5 nach Feature-Stabilisierung.
8. **Epic 9** — nach RC, falls Scope erlaubt.

> **Decision-Points für den User:**
> - 1.2: Tech-UI bauen (a) oderTech temporär deaktivieren (b)?
> - 5.5: Fog of War bauen (a) oder Sichtbarkeits-Sets löschen (b)?
> - 9.3: Save/Load — ja/nein (Scope)?

---

## Issue-Mapping (erstellt am 2026-12-07)

| Epic | Issue | Child-Issues |
|------|-------|--------------|
| Umbrella | [#58](https://github.com/armin-l/threejs-rts/issues/58) | — |
| Epic 1 — Kritische Gameplay-Bugs | [#49](https://github.com/armin-l/threejs-rts/issues/49) | #1–#6 |
| Epic 2 — Befehls- & Steuerungsebene | [#50](https://github.com/armin-l/threejs-rts/issues/50) | #7–#11 |
| Epic 3 — Kampf, KI & Balance | [#51](https://github.com/armin-l/threejs-rts/issues/51) | #12–#16 |
| Epic 4 — UI/UX | [#52](https://github.com/armin-l/threejs-rts/issues/52) | #17–#22 |
| Epic 5 — Design & visuelle Differenzierung | [#53](https://github.com/armin-l/threejs-rts/issues/53) | #23–#27 |
| Epic 6 — Game Feel, Audio & Feedback | [#54](https://github.com/armin-l/threejs-rts/issues/54) | #28–#31 |
| Epic 7 — Code-Qualität & Architektur | [#55](https://github.com/armin-l/threejs-rts/issues/55) | #32–#39 |
| Epic 8 — Tests, Doku & DX | [#56](https://github.com/armin-l/threejs-rts/issues/56) | #40–#44 |
| Epic 9 — Content & Welt | [#57](https://github.com/armin-l/threejs-rts/issues/57) | #45–#48 |

Alle Child-Issues sind als offizielle GitHub **Sub-Issues** mit ihren Epics verlinkt (48/48 verifiziert).
Nicht als Issue angelegt (bewusst, steht nur in Epic 9 dieser Datei): „More Units/Buildings" —
erst nach Balancing-Pass sinnvoll, sonst nur mehr Balancing-Fläche.
