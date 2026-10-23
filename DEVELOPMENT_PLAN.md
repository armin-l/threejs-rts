# Three.js RTS Game — Multi-Version Development Plan

> **Goal:** Bauen eines browserbasierten Echtzeitstrategiespiels (AoE-Stil) mit einfachen geometrischen Formen als Figuren und Gebäuden. Von einem Proof-of-Concept über Alpha/Beta bis zu Release-Kandidat v1.0.
> 
> **Architecture:** WebGL-basierter 3D-Raum via Three.js + React-Drei für Rendering; Vanilla JS oder TypeScript für Spiellogik; lokaler State ohne Backend. Canvas-basiertes UI für Building Menus, Unit-Auswahl, Ressourcen-Anzeige.
> **Tech Stack:** Three.js r168+, @react-three/fiber, TypeScript, Vite, Webpack Dev Server, Jest/Vitest, Playwright (E2E), Git/GitHub Actions CI.

---

## Phase 0: Projekt-Setup & Infrastruktur

### Ziel
Lauffähiges Repository mit Build-Pipeline vor dem ersten Feature.

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `.gitignore`, `README.md`
- Modify: none yet

**Schritte:**
1. Init Vite + React + TS Template (`npm create vite@latest rts-game -- --template react-ts`)
2. Install Dependencies: `three`, `@react-three/fiber`, `@react-three/drei`, `zustand`, `uuid`
3. Basis-Three.js Scene aufsetzen: Camera, Renderer, Ground Plane, Grid Helper, OrbitControls
4. Test: Browser öffnet sich, zeigt leere 3D-Welt mit Bodenraster und Kamera-Navigation
5. Commit

---

## Version P0 — MVP / Proof of Concept

### Ziel
Minimaler funktionierender Prototyp: Ein Spieler kann Einheiten bewegen, ein Gebäude platzieren, und eine primitive Ressource sammeln sehen. Keine Gegner, keine Kämpfe, nur "es funktioniert."

**Akzeptanzkriterien:**
- [ ] Grundlegende 3D-Welt mit Top-down Perspektive renderbar
- [ ] Eine Einheit (z.B. Zylinder = Bauer) per Klick auswählbar, per Rechtsklick bewegbar
- [ ] Ein Gebäude (Quader = Lagerhaus) platziert per Drag-and-Drop oder Menü-Klick
- [ ] Ein "Ressourcenpunkt" (Kugel = Goldmine) existiert im Terrain
- [ ] Ausgewählte Einheiten können zum Ressourcenpunkt wandern und "sammeln" (einfacher Fortschritt-Balken über der Mine)
- [ ] Einfaches HUD: Ressourcen-Zähler oben links, Einheiten-Status unten
- [ ] Kamera: Pan (WASD/Rechtsklick+Ziehen) + Zoom (Mausrad) + Rotation (Shift+Rechtsklick)

**Dateistruktur:**
```
rts-game/
├── src/
│   ├── main.tsx                    # Entry, Canvas Provider
│   ├── components/
│   │   ├── GameWorld.tsx           # Three.js Scene Container
│   │   ├── UnitEntity.tsx          # Renderet einzelne Einheits-Mesh (CylinderGeometry)
│   │   ├── BuildingEntity.tsx      # Renderet einzelnes Gebäude-Mesh (BoxGeometry)
│   │   └── ResourceNode.tsx        # Ressourcen-Punkt (SphereGeometry)
│   ├── store/
│   │   └── gameStore.ts            # Zustand Store für Spiel-State
│   ├── systems/
│   │   ├── MovementSystem.ts       # Wegfindung zu Zielpunkten
│   │   ├── GatheringSystem.ts      # Primitive "bei Mine stehen = sammeln" Logik
│   │   └── PlacementSystem.ts      # Gebäude placement logic
│   ├── types/
│   │   └── index.ts                # TypeScript Interfaces
│   └── utils/
│       └── raycaster.ts             # Maus-zu-Space Raycasting
├── public/assets/                  # Platzhalter für Texturen/Materials
└── tests/
    └── movement.test.ts            # Unit test: pathfinding to target
```

---

## Version P1 — Alpha ("Vertical Slice")

### Ziel
Ein vollständiger Spielfluss von einem Ende des Maps bis zum anderen: Mehrere Einheiten, mehrere Gebäudetypen, einfache Wirtschaftskette, ein einfacher Gegner mit rudimentärer KI.

**Akzeptanzkriterien:**
- [ ] **3 Einheiten-Typen:** Bauer (Resource Gatherer), Krieger (Combat), Holzfäller (Wood Gatherer)
  - Jeder hat eigene Form/Farbe (z.B. Zylinder=Gold, Quader=Braun=Wald, Pyramide=Roter=Krieger)
- [ ] **4 Gebäudetypen:** Lagerhaus (Storage), Kasernen (Unit Spawn), Minen-Fortress (Auto-Gather), Wachturm (Defense)
- [ ] **Ressourcen:** Holz und Gold als zwei separate Werte im HUD
- [ ] **Einfache Wirtschaftskette:** 
  - Bauern → zur Mine gehen + zurück ins Lagerhaus = Gold +5/s
  - Holzfäller → zum Wald gehen + zurück ins Lagerhaus = Holz +2/s
- [ ] **Einheitenspawn aus Kasernen:** UI Button um neue Einheiten zu bauen (kostet Ressourcen)
- [ ] **Gegner-KI (rudimentär):** 
  - AI spawnt alle 60 Sekunden eine Einheit
  - AI-Einheiten bewegen sich zufällig auf dem Map-Bereich
  - Keine Aggression nötig, nur "existieren und rumlaufen"
- [ ] **Wegfindung:** A* Pathfinding über Grid-basierte Karte mit Hindernissen (Gebäude blockieren)
- [ ] **HUD erweitert:** Ressourcen-Anzeige oben, Einheiten-Auswahl unten, Build-Menü rechts klickbar
- [ ] **Map:** Prozedural generierte Tile-Mapping (8x8 oder 10x10 Grid), verschiedene Terrain-Typen (Gras, Wasser, Berg)
- [ ] **UI Framework:** React-Drei Overlay Canvas für HTML-over-WebGL Interface

**Dateistruktur Erweiterung:**
```
src/systems/
├── AISystem.ts                     # Einfache Zufallsbewegung + Periodischer Spawn
├── CombatSystem.ts                 # Noch leer in Alpha, aber existiert
├── EconomySystem.ts                # Ressource accumulation tick pro Sekunde
├── PathfindingSystem.ts            # A* Implementation
└── UnitSpawnerSystem.ts            # Gebäude-zu-Einheit Konvertierung
src/components/ui/
├── ResourceBar.tsx                  # Top-bar: Wood/Gold counters
├── SelectionPanel.tsx               # Bottom panel: selected unit info
├── BuildMenu.tsx                    # Right sidebar: build options based on buildings
└── minimap/MiniMap.tsx             # Kleine Übersichtskarte unten-rechts
tests/
├── pathfinding.test.ts              # A* correctness tests
├── economy.test.ts                  # Resource accumulation rate tests
└── ai.test.ts                       # AI spawn timing tests
```

---

## Version P2 — Beta ("Playtest Ready")

### Ziel
Spielerfähiges RTS mit vollem Spielkreislauf. Zwei Spieler können gegeneinander spielen. Kämpfe, Fortschrittsbalken, Tech Tree Lite, Win/Lose Bedingungen. Fokus auf Bugfixing und Balancing.

**Akzeptanzkriterien:**
- [ ] **Vollständiger Kampf:** 
  - Krieger haben Attack-Spielzug (Rechtsklick auf feindliche Einheit = angreifen)
  - HP Balken über allen Einheiten und Gebäuden
  - Schaden wird berechnet basierend auf Unit-Typ
  - Tote Einheiten werden vom Feld entfernt (Sterbe-Animation optional)
- [ ] **5+ Einheiten-Typen:** Bauer, Holzfäller, Krieger, Bogenschütze, Belagerungswagen
- [ ] **7+ Gebäudetypen:** Lagerhaus, Kasernen, Bogen-Kaserne, Steinbruch, Mühle, Torturm, Festung
- [ ] **Tech Tree (Light):** 
  - Tier 1 → Tier 2 Upgrades verfügbar nach "Forschungs-Gebäude" bauen
  - Max 3 Upgrade-Pfade pro Spieler
- [ ] **Win/Lose Bedingung:** 
  - Wenn alle feindlichen Gebäude zerstört = Sieg
  - Eigene Hauptgebäude (Town Center / Rathaus) Zerstörung = Niederlage
- [ ] **Multiplayer lokal:** Zwei Spieler am selben Rechner (P1= WASD + Linksklick, P2= IJKL + Numpad oder Hotkeys anders belegt)
- [ ] **Spiel-Log & Replay:** Letzter Matchverlauf gespeichert im LocalStorage
- [ ] **Soundeffekte:** Basis Audio für Building, Combat, Resource Pickup (WebAudio API)
- [ ] **UI Polish:** Tooltips bei Hover over Buildings/Units, Drag-to-Move Area Selection, Zoom-Bounds Limitierung
- [ ] **Performance:** Stabil 60 FPS auf mittlerem Laptop (>40 Einheiten gleichzeitig bewegbar)
- [ ] **Bugfixing Round:** Alle Alpha-Cards als Issues getrackt, Priorisierte Fixes vor Release

**Dateistruktur Erweiterung:**
```
src/systems/
├── CombatSystem.ts                 # Vollständige Implementierung: damage calc, cooldowns
├── TechTreeSystem.ts               # Upgrade tracking, prerequisite validation
├── WinConditionSystem.ts           # Victory/defeat detection tick
├── SoundManager.ts                 # WebAudio wrapper mit preload queue
└── InputHandler.ts                  # Multi-Key binding system
tests/
├── combat.test.ts                   # Damage calculation edge cases
├── techtree.test.ts                # Prerequisite chain validation
├── wincondition.test.ts            # All victory paths tested
└── e2e/gameplay.spec.ts             # Playwright E2E tests for full match flow
```

---

## Version P3 — Release Candidate v1.0 ("Stable")

### Ziel
Polished, dokumentiertes Spiel bereit für öffentliche Veröffentlichung und Community-Spielerei. Performance optimiert, Accessibility geprüft, Balancing finalisiert.

**Akzeptanzkriterien:**
- [ ] **Alle Beta-Funktionen stabil:** Keine Critical/Blocker Bugs offen
- [ ] **Balancing Pass:** Ressourcen-Kosten, Unit Stats, Build-Zeiten ausgeglichen über Playtest-Daten
- [ ] **Map Editor:** In-Game Map Creator zum Erstellen eigener Karten (Grid-basiert, Save/Load)
- [ ] **KI-Gegner verbessert:** 
  - Drei Schwierigkeitsgrade (Easy/Medium/Hard)
  - Hard AI baut effizientere Wirtschaftsketten und greift strategisch an
- [ ] **Achievement System:** 5+ Achievements freischaubar (First Blood, Gold Rush, etc.)
- [ ] **Settings Menu:** Grafik-Einstellungen (Shadow Quality, Anti-Aliasing), Keybinding Customization
- [ ] **Tutorial Mode:** Interaktive Einführung in die Grundlagen des Spiels
- [ ] **Lokalisierung:** Deutsch + Englisch Sprachdatei i18n JSON Struktur
- [ ] **Dokumentation:** README.md mit Installationsanleitung, Controls Übersicht, Contributing Guide
- [ ] **CI Pipeline:** GitHub Actions automatisches Bauen + Deployment zu GitHub Pages / Vercel
- [ ] **Performance Benchmarks:** <16ms Frame Time auf Target Hardware (>40 Einheiten @ 60fps)
- [ ] **Accessibility:** Colorblind-friendly palette options, UI Scaling bis 200%
- [ ] **Changelog & Release Notes:** Vollständige Versionshistorie dokumentiert
- [ ] **Bug Tracker Cleanup:** Alle offenen Issues triagated als Fixed/Won't Fix/Later

**Dateistruktur Erweiterung:**
```
src/systems/
├── MapEditorSystem.ts              # Drag-and-drop terrain editing
├── AIDifficultySystem.ts           # Easy/Med/Hard behavior trees
├── AchievementSystem.ts            # Unlock tracking with LocalStorage persistence
├── SettingsManager.ts              # Preferences save/load from localStorage
├── TutorialSystem.ts               # Guided step-by-step tutorial overlay
└── I18NManager.ts                  # Lang file loader de/en switcher
public/i18n/
├── en.json                        # English strings
└── de.json                        # German translations
docs/
├── CONTRIBUTING.md                 # How to contribute code/assets
├── CHANGELOG.md                    # Version history
└── CONTROLS.md                     # Keyboard/mouse control reference
.github/workflows/
└── deploy.yml                      # CI: build → test → gh-pages deploy
tests/
├── ai.test.ts                      # Difficulty level behavioral tests
├── mapeditor.e2e.spec.ts          # E2E for custom map creation flow
└── performance.bench.ts            # Benchmark suite for frame times
```

---

## Technische Architektur — Querschnitt aller Phasen

### Kern-Komponenten

| Komponent | Verantwortung | Technologie |
|-----------|--------------|-------------|
| GameWorld | Three.js Scene Management | `@react-three/fiber` Canvas |
| Entity System | Unit/Building Rendering | `THREE.Mesh`, Geometry Primitives |
| State Store | Spielzustand (Positionen, HP, Ressourcen) | Zustand (Zustand) |
| Input Handler | Maus/Klick/Pan/Zoom Events | PointerEvents API |
| Pathfinding | Wegfindung über Grid | Custom A* Implementation |
| AI Manager | Gegner Verhalten | Simple Behavior Trees |
| Combat Resolver | Schaden/Bewegung/Cooldown | Tick-basierte Resolution pro Frame |
| Economy Engine | Ressource Generation/Tick | setInterval + Zustand Updates |
| UI Overlay | HTML/CSS over WebGL | React-Drei `<Html>` Component |
| Save/Load | Persistenz | LocalStorage / IndexedDB |

### Design Patterns
- **Entity-Component-System (ECS):** Leichte Form für Performance bei vielen Einheiten
- **Command Pattern:** Für Undo/Redo in zukünftigen Features
- **Observer Pattern:** Event Bus für Unit Death, Building Complete, Resource Pickup etc.
- **State Machine:** Jeder Einheit und Gebäude hat einen einfachen State Machine (Idle/Move/Gather/Attack/Build)

### Render-Pipeline
```
Frame Loop (~16ms):
  1. Update Physics/Movement    (requestAnimationFrame callback)
  2. Raycast Mouse Position      (PointerDown/Up/Move handlers)
  3. Re-render Scene             (@react-three/fiber auto-renders on state change)
  4. Update HUD Overlays         (React re-renders when store changes)
  5. Audio Trigger if needed     (WebAudio playOneShot())
```

### Datenmodelle (TypeScript Interfaces)

```typescript
interface Vector3 { x: number; y: number; z: number }

enum EntityType { UNIT, BUILDING, RESOURCE_NODE }
enum Faction { PLAYER_1, PLAYER_2, NEUTRAL_AI }

interface BaseEntity {
  id: string
  type: EntityType
  position: Vector3
  faction: Faction
  hp: number
  maxHp: number
}

interface Unit extends BaseEntity {
  unitType: 'worker' | 'warrior' | 'archer' | 'sapper'
  target?: Vector3          // Zielposition oder null = idle
  action: 'idle' | 'moving' | 'gathering' | 'attacking' | 'returning'
  inventory: { wood: number; gold: number }
  attackDamage?: number
  attackRange?: number
}

interface Building extends BaseEntity {
  buildingType: 'towncenter' | 'barracks' | 'bow_caserne' | 
                 'mine_fortress' | 'watchtower' | 'fortress' | 'mill'
  productionQueue: ProductionItem[]
  researchProgress: Record<string, number>  // tech upgrades
}

interface GameState {
  entities: Map<string, BaseEntity>
  resources: Record<Faction, { wood: number; gold: number }>
  turnCount: number
  phase: 'menu' | 'playing' | 'paused' | 'gameover'
  winner?: Faction
}
```

---

## Risikobewertung & Mitigierung

| Risiko | Wahrscheinlichkeit | Auswirkung | Mitigation |
|--------|------------------|------------|------------|
| Three.js Performance bei >100 Einheiten | Hoch | Mittel | InstancedMesh für gleiche Geometrien, LOD System einführen |
| Pathfinding zu langsam auf großen Maps | Mittel | Hoch | Hierarchical A* oder Navigation Mesh statt Grid ab Beta Phase |
| Browser-Kompatibilität (iOS Safari etc.) | Mittel | Mittel | Polyfills + Feature Detection mit Fallback UI |
| Balancing schwierig ohne Playtest-Daten | Sicher | Mittel | Alpha Testing mit Freunden vor Release, Config-Dateien für easy tuning |
| Scope Creep während Entwicklung | Sicher | Hoch | Strikte Phasen-Gates — neue Features erst in nächstes Major Version |

---

## Timeline Schätzung (Richtwerte)

| Phase | Dauer | Meilenstein |
|-------|-------|-------------|
| P0 Setup | 1-2 Tage | Lauffähige leere Welt |
| MVP Proof of Concept | 5-7 Tage | Ein Bauer sammelt Gold |
| Alpha "Vertical Slice" | 14-21 Tage | Vollständiger Spielfluss möglich |
| Beta "Playtest Ready" | 21-30 Tage | Zwei Spieler können gegeneinander spielen |
| RC v1.0 "Stable" | 14-21 Tage | Polished, dokumentiert, bereit zur Veröffentlichung |
| **Gesamt** | **~80-90 Tage** | **v1.0 Release** |

*Kann parallelisiert werden durch Subagent-Delegation pro System.*
