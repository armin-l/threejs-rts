# threejs-rts

Browserbasiertes RTS-Spiel in Three.js – von MVP bis v1.0. Solo gegen die KI: Einheiten sammeln Ressourcen, Gebäude produzieren Truppen, die KI greift an.

## Features

- **Gameplay**: A\*-Pathfinding, Gathering-Wirtschaftskette (Gather → Inventar → Return-to-base → Deposit), Kampfsystem mit Attack/Cooldown/Range, Tech Tree Lite (economy/military/defense), Win/Lose-Bedingung
- **KI-Gegner**: 3 Schwierigkeitsgrade (easy/normal/hard) über Build-Time und Kampf-Damage-Multiplier
- **Prozedurale Map**: Terrain-Typen Gras/Wasser/Berg (seeded, deterministisch), Wasser/Berg impassable
- **Settings Menu**: Grafik-Optionen (Quality-Presets, Antialias, Shadows, Grid, HP-Balken), Keybindings, Sound (Volume/Mute), persistiert via `localStorage`
- **UI**: HUD (Wood/Gold), Spawn-Panel, Build-Menü (klickbare Gebäudeplatzierung), Tooltips per Hover, HP-Balken, Fortschritts-Balken (Gather + Produktion)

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
| Kamera drehen/zoomen | OrbitControls (Drag / Scroll) |
| Einheiten auswählen | Klick auf Einheit, oder Klick auf Boden wählt Einheiten im Radius 4 |
| Gebäude auswählen | Klick auf Gebäude |
| Bewegung / Auftrag | Ausgewählte Einheit + Ziel anklicken (Pathfinding, lerp-Bewegung) |
| Truppen produzieren | Gebäude auswählen → Spawn-Panel rechts |
| Info zu Einheit/Gebäude/Ressource | Hover (Tooltip) |

### Tastatur (Default-Keybindings, im Settings Menu änderbar)

| Aktion | Taste |
|--------|-------|
| Pause / Resume | `p` |
| Auswahl aufheben | `Escape` |
| Settings Menu öffnen/schließen | `,` |
| Settings speichern | `s` |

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

Aktuell 114 Tests (Vitest): Rendering, Combat, AISystem, Sound, Tooltips, Settings (inkl. Store-Wiring mit mockbarer Storage-Seam), Build-Menü, Progress-Logik. Baseline: `npm run lint`, `npx tsc --noEmit` und `npm run test` müssen grün sein.

## CI

GitHub Actions Workflow (`.github/workflows/ci.yml`): lint + test + build + Pages-Deploy. Push des Workflows erfordert ein PAT mit `workflow`-Scope.

## Projektstatus

Fortschritt und offene Aufgaben siehe [TODO.md](TODO.md).
