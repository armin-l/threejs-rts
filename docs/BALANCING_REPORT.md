# Balancing-Report — Issue #15

Stand: 2026-12-08 · Harness: `npm run sim` (Commit `332836ff`) · Matchup: **normal vs normal**
Rohdaten: `docs/balancing/balancing-report-2026-12-08T00-18-12.json` (= `latest.json`)

## 1. Methodik

- Bot-vs-Bot-Harness (#41): zwei `AISystem('normal')`, symmetrisches Setup
  (je Seite Town-Center + Kaserne, 4 Ressourcen-Knoten-Paare um die Mapmitte),
  Fake-Clock, 100-ms-Ticks, Maximum 900 s, Sampling alle 10 s.
- Aufruf: `npm run sim -- --a=normal --b=normal [--seeds=…]`
- **Hinweis:** Die KI-Produktion ist ressourcenfrei (#14b verschoben) —
  Ressourcen-Kurven im Report sind flach und ohne Aussage. Belastbar sind
  Match-Ergebnisse, -Dauern und Einheiten-/Gebäude-Bestände.
- Bot-vs-Bot ≠ Mensch-vs-KI: das Harness misst Engine-Balance, nicht
  Spielspaß oder menschliche Machbarkeits-Grenzen.

## 2. Befund vor dem Balancing: zwei Deadlocks

Der 5-Seed-Baseline-Lauf (2026-12-07) endete auf Seed 900113 mit einem
**Timeout nach 900 s bei 61 eingefrorenen KI-Units** — die KI hatte keinen
Schaden angerichtet, beide Basen waren praktisch unversehrt. Diagnose
(`scripts/probe.ts`, Wegwerf-Diagnose, inzwischen entfernt):

1. **Platzierung konnte die Map abtrennen.** `PlacementSystem.canPlace()`
   prüfte nur Zell-Passierbarkeit. Gebäude auf Nadelöhr-Zellen (Artikulations-
   punkte) oder um Basen herum trennten die walkable Map in mehrere
   Komponenten — danach fand keine Einheit mehr ihren Gegner. Auf dem Default-
   Terrain (Seed 1337, 4 natürliche Komponenten) ist Zelle (20,20) so ein
   Nadelöhr.
2. **Einheiten gaben nie auf.** `CombatSystem` setzte bei fehlgeschlagenem
   Pfad `action='moving'` mit leerem Pfad; Store-Schritt 1 flipped
   `moving`+Ziel zurück auf `attacking`; Combat pathete erneut, scheiterte
   wieder → Dauer-Oszillation `moving`↔`attacking`, kein Fortschritt,
   kein Match-Ende.

**Fix (Commit `332836ff`, TDD: `tests/PlacementConnectivity.test.ts`, 4 Tests):**

- `canPlace()`/`place()`: Komponenten-Zähl-Guard — Platzierung wird abgelehnt,
  wenn die Zahl der 4-konnekten Passablen-Komponenten steigt. Bereits
  fragmentiertes Terrain (Inseln) ist davon nicht betroffen.
- `CombatSystem`: Angriffsauftrag mit unerreichbarem Ziel wird verworfen
  (`idle`, Ziel und Folge-Order werden geleert) statt oszillierend weiterverfolgt.
- Zwei Alt-Tests platzieren Gebäude auf (20,20) — Nadelöhr auf Seed 1337 —
  und scannen jetzt die erste akzeptierte Zelle.

## 3. Ergebnis vor/nach Fix (5 Default-Seeds, normal vs normal)

| Seed   | vor Fix (`23-50-55`)        | nach Fix (`00-16-58`)        |
|--------|-----------------------------|------------------------------|
| 1337   | 259 s, `player_1`           | 701 s, `neutral_ai`          |
| 424242 | 279 s, `neutral_ai`         | 277 s, `neutral_ai`          |
| 777777 | 283 s, `neutral_ai`         | 283 s, `neutral_ai`          |
| 31337  | 238 s, `neutral_ai`         | 299 s, `player_1`            |
| 900113 | **Timeout 900 s** (61 Units)| **412 s, `player_1`**        |
| Σ      | 4/5 entschieden, 1 Timeout  | **5/5 entschieden, 0 Timeout** |

## 4. Validierung: 13 Seeds nach Fix (`00-18-12` = `latest.json`)

| Seed   | Dauer | Sieger       | Grund                    | Units p1/ki | Gebäude p1/ki |
|--------|-------|--------------|--------------------------|-------------|---------------|
| 1337   | 701 s | neutral_ai   | town_center_destroyed    | 3 / 8       | 4 / 5         |
| 424242 | 277 s | neutral_ai   | town_center_destroyed    | 1 / 4       | 5 / 6         |
| 777777 | 283 s | neutral_ai   | town_center_destroyed    | 2 / 6       | 4 / 6         |
| 31337  | 299 s | player_1     | town_center_destroyed    | 11 / 0      | 6 / 4         |
| 900113 | 412 s | player_1     | enemy_buildings_destroyed| 32 / 0      | 6 / 1         |
| 11111  | 266 s | neutral_ai   | town_center_destroyed    | 1 / 6       | 4 / 6         |
| 22222  | 372 s | player_1     | town_center_destroyed    | 10 / 1      | 6 / 2         |
| 33333  | 154 s | neutral_ai   | town_center_destroyed    | 0 / 5       | 3 / 4         |
| 44444  | 270 s | neutral_ai   | town_center_destroyed    | 1 / 6       | 4 / 6         |
| 55555  | 401 s | neutral_ai   | town_center_destroyed    | 0 / 22      | 4 / 6         |
| 66666  | 401 s | player_1     | town_center_destroyed    | 23 / 2      | 6 / 5         |
| 88888  | 385 s | neutral_ai   | town_center_destroyed    | 3 / 6       | 5 / 5         |
| 99999  | 601 s | neutral_ai   | town_center_destroyed    | 4 / 7       | 5 / 6         |

Statistik: **13/13 entschieden, 0 Timeouts** · Dauer min 154 s / median 372 s /
mittel 371 s / max 701 s · Siege `neutral_ai` 9 : 4 `player_1` ·
Endgrund 12× TC zerstört, 1× alle Gebäude.

## 5 Zielerreichung (Issue #15)

| Ziel | Ist | Bewertung |
|------|-----|-----------|
| Keine Seite > 70 % Win-Rate auf normal | 69,2 % (`neutral_ai`, 9:4 über 13 Seeds); 60 % über die 5 Default-Seeds | **erreicht**, aber knapp — Konfidenzintervall bei n=13 ist groß (≈ [41 %, 90 %]) |
| Matches 5–15 Min | Mittel/Median 6,2 min; 7/13 Seeds in 300–900 s; 6/13 darunter (schnellster 154 s) | **teilweise erfüllt** — Early-Rush-Seeds unterschreiten 5 min |

## 6 Aktuelle Werte (unverändert gelassen)

| Parameter | Wert(e) | Quelle |
|-----------|---------|--------|
| `UNIT_COMBAT_STATS` | warrior 12 dmg / 1.5 rng / 1000 ms · archer 8 / 4.0 / 1500 ms · sapper 20 / 1.5 / 2500 ms (×3 Gebäude) | `src/systems/CombatSystem.ts` |
| `BUILDING_COMBAT_STATS` (#60) | watchtower 10 dmg / 5.0 rng / 2000 ms · fortress 16 / 4.5 / 3000 ms — nur Units als Ziel | `src/systems/CombatSystem.ts` |
| `UNIT_COSTS` | worker 50g · warrior 60g · archer 25w+30g (#82: lumberjack entfernt) | `src/systems/ProductionLogic.ts` |
| `BUILD_COST` | barracks 50w/20g · bow_caserne 40w/30g · mine_fortress 30w/40g · watchtower 20w/20g · fortress 60w/60g · mill 25w/15g | `src/systems/BuildMenuLogic.ts` |
| `BUILDING_HP` (#13) | towncenter 1500 · fortress 1200 · mine_fortress 900 · barracks 800 · bow_caserne 700 · watchtower 600 · mill 500 | `src/systems/BuildMenuLogic.ts` |
| `GATHER_RATE` (#4) | worker 2/s — symmetrisch für Holz & Gold (#82: Resource kommt von der Node) | `src/systems/GatheringSystem.ts` |
| `MILL_CAPACITY_BONUS` (#61) | +5 Inventar-Kapazität pro Mühle der Fraktion (dynamisch, DEC-012) | `src/systems/ProductionLogic.ts` |
| AI `BUILD_TIME` | easy 30 s / normal 20 s / hard 10 s | `src/systems/AISystem.ts` |
| AI `DAMAGE_MULT` | easy 0.7 / normal 1.0 / hard 1.3 | `src/systems/AISystem.ts` |
| AI Expansion | Intervall 90/60/30 s, Cap 6 Gebäude | `src/systems/AISystem.ts` |

## 7 Entscheidung: keine Werte-Änderungen

1. **Das harte Gate ist erfüllt** (≤ 70 %) mit den aktuellen Werten —
   die dominierende Störung war der Deadlock (Match-Länge/Timeout), kein Wert.
2. **KI-Produktion ist gratis (#14b):** Unit-Cost-Änderungen wirkten nur auf
   der Spieler-Seite → symmetrisches Matching ist mit diesem Harness nicht
   herstellbar. Werte zu justieren, solange die Ökonomie der KI nicht zählt,
   wäre Overfitting an ein falsches Modell.
3. **Kleine Stichprobe:** 13 Terrain-Seeds; 69,2 % hat ein 95-%-KI von
   ≈ [41 %, 90 %]. Einzelne Werte-Steps wären nicht von Rauschen zu
   unterscheiden — erst nach #14b (ressourcenpflichtige KI) und mit mehr
   Seeds neu balancieren.
4. Die Dauer-Unterschreitung (6/13 Seeds < 5 min) ist ein Early-Rush-Phänomen
   (TC-Rush, Endgrund 12× `town_center_destroyed`); ein Wert-HEBEL dafür
   (z. B. TC-HP) trifft auch die langsamen Matches — Kandidat für den
   nächsten Pass, nicht für diesen.

## 8 Empfehlungen / Follow-ups

- **#14b (KI zahlt Produktionskosten):** Vorbedingung für einen Aussage-
  fähigen zweiten Balancing-Pass (Ressourcen-Kurven werden dann echt).
- **Mehr Seeds** (≥ 30) für statistisch belastbare Win-Rates.
- **Rush-Deutung:** 154-s-Match (Seed 33333) analysieren — zu wenig
  Verteidigungszeit für den Verlierer; ggf. frühe Watchtower-Belohnung oder
  Start-Units, nicht HP-/Damage-Werte.
- **Mensch-vs-KI-Playtest** bleibt offen (Harness deckt Engine-Balance ab).

## 9 Reproduktion

```bash
npm run sim                                        # 5 Default-Seeds, normal/normal
npm run sim -- --a=normal --b=normal \
  --seeds=1337,424242,777777,31337,900113,11111,22222,33333,44444,55555,66666,88888,99999
```

Reports werden unter `docs/balancing/` abgelegt, der letzte Lauf ist
`latest.json`. Verifikations-Gates vor jedem Lauf: `npx vitest run` (228 Tests),
`npx tsc --noEmit`, `npx eslint src tests --max-warnings 0`.