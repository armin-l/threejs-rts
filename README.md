# threejs-rts

Browserbasiertes RTS-Spiel in Three.js – von MVP bis v1.0. Solo gegen die KI: Einheiten sammeln Ressourcen, Gebäude produzieren Truppen, die KI greift an.

## Features

- **Gameplay**: A\*-Pathfinding, Gathering-Wirtschaftskette (Gather → Inventar → Return-to-base → Deposit), Kampfsystem mit Attack/Cooldown/Range, Idle-HP-Regeneration (#65: beschädigte Einheiten heilen 1 HP/s, wenn sie idle sind — Cap auf maxHp, KI symmetrisch), Unit-Separation (#68: überlappende Einheiten werden weich auseinandergedrückt — Gruppen stehen als Formation statt als ein Klumpen), Tech Tree Lite (economy/military/defense), Win/Lose-Bedingung
- **KI-Gegner**: 3 Schwierigkeitsgrade (easy/normal/hard) über Build-Time und Kampf-Damage-Multiplier
- **Prozedurale Map**: Terrain-Typen Gras/Wasser/Berg (seeded, deterministisch), Wasser/Berg impassable
- **Settings Menu**: Grafik-Optionen (Quality-Presets, Antialias, Shadows, Grid, HP-Balken), Keybindings, Sound (Volume/Mute), persistiert via `localStorage`
- **UI**: HUD (Wood/Gold), Spawn-Panel, Build-Menü (klickbare Gebäudeplatzierung + Geister-Vorschau #21), Minimap (#22), Tooltips per Hover, HP-Balken, Fortschritts-Balken (Gather + Produktion)
- **Kamera**: fixierte Top-Down-Ansicht, Pan (Rechts-Drag / Pfeiltasten) + Zoom mit Bounds, Start-zentriert auf die Map (#30)
- **Kampffeedback**: Treffer-Flash + Death-Fade (#28), Fraktionsfarben (#24), eindeutige Einheiten-/Gebäude-Silhouetten (#23/#26), Ressource-Visuals als Bäume/Kristalle (#25)
- **Audio**: WebAudio-Synth-SFX mit Gain-Hüllkurven (keine Klicks/Pops), 11 Event-Töne (#29)

## Voraussetzungen

- Node.js ≥ 18 (getestet mit v22.x) und npm

## Installation

```bash
git clone https://github.com/armin-l/threejs-rts.git
cd threejs-rts
```

**One-command start** (installs dependencies if missing, then starts the dev server):

```bash
./start.sh
```

Öffne die angezeigte URL (Standard: `http://localhost:5173`). Alternativ per npm:

```bash
npm start
```

Details: `./start.sh --check` zeigt, was das Script tun würde (Node-Version, Installationsbedarf), ohne den Server zu starten. Manuell: `npm install` + `npm run dev`.

## Scripts

| Script | Aktion |
|--------|--------|
| `./start.sh` | One-Command-Start: installiert ggf. Dependencies und startet den Dev-Server (`--check` = nur anzeigen) |
| `npm start` | Alias für `./start.sh` |
| `npm run dev` | Vite-Dev-Server |
| `npm run build` | `tsc` + `vite build` (Production-Bundle) |
| `npm run preview` | Production-Bundle lokal serven |
| `npm run test` | Vitest einmal ausführen |
| `npm run test:watch` | Vitest im Watch-Modus |
| `npm run lint` | ESLint (ts/tsx, max-warnings 0) |

## Steuerung

### Maus

| Aktion | Eingabe |
|--------|---------|
| Einheit / Gebäude auswählen | Linksklick (Shift-Klick fügt zur Auswahl hinzu) |
| Mehrere Einheiten wählen | Linksklick-Ziehen = Box-Select (#9) |
| Bewegen / Angreifen / Sammeln | Rechtsklick: Boden =.moveTo (Pathfinding); Feind = Angriff; Ressource = gather (#8) |
| Rally-Point setzen | Gebäude auswählen + Rechtsklick auf Boden (#10) |
| Kamera schwenken (Pan) | Rechte-Taste halten + ziehen, oder Pfeiltasten (#30) |
| Zoom | Mausrad / mittlerer Button ziehen (Bounds min 8 / max 120) |
| Truppen produzieren | Gebäude auswählen → Spawn-Panel rechts, oder Spawn-Hotkeys `a`/`z`/`x`/`c` |
| Info zu Einheit/Gebäude/Ressource | Hover (Tooltip) |

Die Kamera ist eine fixierte Top-Down-Ansicht (Pan + Zoom, **keine Rotation**) — die linke Maustaste ist Box-Select, deshalb rotiert kein Button die Kamera.

### Tastatur (Default-Keybindings, im Settings Menu änderbar)

| Aktion | Taste |
|--------|-------|
| Pause / Resume | `p` |
| Auswahl aufheben | `Escape` |
| Settings öffnen/schließen | `,` |
| Settings speichern | `s` |
| Zur Basis springen | `b` |
| Build-Mode: Kaserne / Mühle / Bogenkaserne | `q` / `w` / `e` |
| Build-Mode: Wachturm / Festung / Bergfestung | `r` / `t` / `y` |
| n-te Einheit des gewählten Gebäudes einreihen | `a` / `z` / `x` / `c` |
| Kontrollgruppe aufrufen | `1`–`9` |
| Kontrollgruppe zuweisen | `Ctrl`+`1`–`9` |
| Kamera pan | Pfeiltasten |

Tasten sind case-insensitive; Konflikte (doppelte Belegung) werden im Settings Menu rot markiert. Während Eingaben in Panel-Feldern werden Tasten nicht abgefangen.

## Settings Menu

Öffnen mit `,`. Optionen:

- **Grafik**: Quality-Presets `low`/`medium`/`high` (Antialias, Shadows, DPR) + Einzelschalter Antialias, Shadows, Grid, HP-Balken
- **Keybindings**: `pause`, `deselect`, `settings`, `save` frei belegbar
- **Sound**: Volume (0–1) und Mute (WebAudio-Synth, keine Audio-Assets)
- **Save** persistiert nach `localStorage` (`rts-settings`), **Reset** stellt Defaults wieder her

## Tests

```bash
npm run test
```

Aktuell **491 Unit-Tests** (Vitest, 56 Dateien) + **44 E2E-Tests** über 15 Specs (Playwright/Chromium). Unit-Tests decken ab: Rendering, Combat, AISystem, Sound (inkl. Gain-Hüllkurven + Wiring, #29), Hit-Feedback (#28), Camera-Pan (#30), Tooltips, Settings (Store-Wiring mit mockbarer Storage-Seam), Build-Menü, Progress-Logik, Performance-Benchmarks. E2E-Tests decken Gameplay, Box-Select (#9), Rally (#10), Kontrollgruppen/Hotkeys (#11), Geister-Vorschau (#21), Labels (#20), Minimap (#22), Silhouetten (#23/#26), Fraktionsfarben (#24), Ressource-Visuals (#25), Kamera (#30), Game-Over, Menü, Layout, Fog of War (#80) und Projectiles ab. Baseline: `npm run lint`, `npx tsc --noEmit`, `npm run test` und `npx playwright test` müssen grün sein.

### Performance-Benchmarks

`tests/PerformanceBenchmark.test.ts` misst `tickTurn()` direkt (ohne Rendering):

- **45 Units** — Sim-Tick-Budget; die p95 liegt bei ~0.07 ms und bleibt die Referenz-Baseline.
- **150 Units** — der DEC-008-Schwellenwert: erst oberhalb von 100 Einheiten rechnet sich ECS/InstancedMesh. Der Test hält den 60-FPS-Budget (16.7 ms) auch bei 150 Units ein und dokumentiert die Sim-Skalierung an genau dieser Schwelle.

### Render-Perf (#36)

Die Scene abonniert den Store nicht mehr als Gesamt-Subscribe (das hätte bei jedem Tick ~60×/s den kompletten React-Baum reconciliert). Stattdessen: schmale Selektoren für phase/Resources/Settings, `entityVersion` als Roster-Counter (entitiesById wird in place mutiert), und Position/Hit-Flash (#28)/Death-Fade laufen imperativ über `useFrame` in `LiveUnit` — React rendert eine Einheit nie pro Tick neu. HP-Bars, Progress-Bar, Spawn-Panel und Tooltip haben eigene Selektor-Subscriptions.

### Instanced Units (#70, DEC-008)

Oberhalb von 100 sichtbaren Einheiten (`shouldUseInstancedUnits`) rendert `UnitsLayer` die Unit-Bodies nicht mehr als React-Mesh-Baum pro Einheit, sondern in gepoolten `InstancedMesh`-Batches — einer pro Silhouette-Typ × Teil, geschrieben von einem einzigen Per-Frame-Driver (`src/systems/InstancedUnits.ts` + `src/components/InstancedUnitsLayer.tsx`). Die React-Overlays, die den Kosten treiber bei großen Armeen waren — Selektionsring, HP-Balken und Sammel-Progress-Balken (drei `<Html>`-Nodes) — mounten nur für Units, deren Overlays Information tragen: selektiert / beschädigt / am Sammeln (`needsBarOverlay`); gesunde Idle-Units mounten nichts. Die Membership ist eine stabile Zeichen-Signatur, der Overlay-Layer rendert also nur bei Membership-Änderungen neu — nie pro Tick (#36 bleibt unberührt). Unterhalb der Schwelle läuft der klassische `LiveUnit`-Pfad unverändert. Verhalten ist identisch: Positionen, Fraktions-Tints und Werkzeug-Akzente, Hit-Flash (#28, als Instance-Colour) und Death-Fade (#28, als Scale-out), Klick/Rechtsklick-Selektion und -Kommandos über instanceId→Unit-Zuordnung, Fog-Filter. 150-Unit-Render-Benchmark (`tests/InstancedUnits.test.ts`): Full-Frame-Instance-Write avg 0.32 ms / p95 0.52 ms — weit unter dem 16-ms-Frame-Budget.

## CI

GitHub Actions Workflow (`.github/workflows/ci.yml`): lint + test + build + Pages-Deploy. Push des Workflows erfordert ein PAT mit `workflow`-Scope.

## Projektstatus

Fortschritt und offene Aufgaben siehe [TODO.md](TODO.md).
