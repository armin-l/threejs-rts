# Three.js RTS Game — Task Tracker & TODOs

## Phase P0: Projekt-Setup & Infrastruktur [ ]

### Aufgabe 1: Vite + React TS Template initialisieren
- [ ] `npm create vite@latest rts-game -- --template react-ts` ausführen
- [ ] Dependencies installieren (`three`, `@react-three/fiber`, `@react-three/drei`, `zustand`)
- [ ] Basis-Three.js Scene aufsetzen (Camera, Renderer, Ground Plane)
- [ ] Test: Browser zeigt leere 3D-Welt mit Bodenraster und Kamera-Navigation
- **Status:** 🔴 Nicht begonnen | 🟡 In Arbeit | 🟢 Fertig

### Aufgabe 2: Raycasting für Maus-Eingabe
- [ ] Mouse-to-Space Raycaster implementieren
- [ ] Einheiten per Klick auswählbar machen
- [ ] Rechtsklick zum Bewegen von Einheiten
- **Verifikation:** Unit bewegt sich zu angeklicktem Punkt

---

## Version P0 — MVP Proof of Concept [ ]

### Aufgabe 3: Einheitendarstellung (UnitEntity)
- [ ] Zylinder-Geometrie als Bauer definieren
- [ ] Positionierung via Store-State steuern
- [ ] Auswählen durch Anklicken (Highlight-Marker)
- **Akzeptanz:** Einheit wird angezeigt, ausgewählt und kann bewegt werden

### Aufgabe 4: Gebäudeplatzierung (BuildingEntity)
- [ ] Quader-Geometrie als Lagerhaus
- [ ] Drag-and-Drop oder Menü-Klick Placement System
- [ ] Kollisionserkennung (keine Überlappung)
- **Akzeptanz:** Gebäude platzierbar am Grid

### Aufgabe 5: Ressourcenpunkt (ResourceNode)
- [ ] Goldmine als SphereGeometry visualisieren
- [ ] "Bei Mine stehen" = Ressource sammeln Logik
- [ ] Fortschritt-Balken über der Mine anzeigen
- **Akzeptanz:** Bauer sammelt Gold an der Mine

### Aufgabe 6: HUD Overlay
- [ ] Ressourcen-Zähler oben links (Wood/Gold Counter)
- [ ] Einheiten-Status unten (HP, Action State)
- [ ] Build-Menü rechts klickbar
- **Akzeptanz:** Alle UI-Elemente rendern korrekt im Canvas

**P0 Gesamtfortschritt:** █░░░░░░░░░ 0%

---

## Version P1 — Alpha "Vertical Slice" [ ]

### Aufgabe 7: Mehrere Einheiten-Typen
- [ ] Bauer (Gold Gatherer), Holzfäller (Wood Gatherer), Krieger (Combat)
- [ ] Jeder Typ eigene Form/Farbe/Größe
- [ ] Spawn aus Kasernen per UI Button
- **Akzeptanz:** Drei verschiedene Einheiten existieren und sind steuerbar

### Aufgabe 8: Wirtschaftskette
- [ ] Bauern → Mine → Lagerhaus = Gold +5/s
- [ ] Holzfäller → Wald → Lagerhaus = Holz +2/s
- [ ] Return-to-base Logik mit Inventar-Management
- **Akzeptanz:** Ressourcen akkumulieren sich automatisch

### Aufgabe 9: A* Pathfinding
- [ ] Grid-basierte Wegfindung implementieren
- [ ] Gebäude blockieren Wege (Hindernisse)
- [ ] Dynamische Pfadanpassung bei neuen Gebäuden
- **Verifikation:** Einheiten umgehen Hindernisse zuverlässig

### Aufgabe 10: Einfache KI-Gegner
- [ ] AI spawnt alle 60 Sek. eine Einheit
- [ ] Zufällige Bewegung auf Map-Bereich
- [ ] Keine Aggression nötig ("rumlaufen")
- **Akseptanz:** Gegner-Einheiten erscheinen und bewegen sich autonom

### Aufgabe 11: Prozedurale Map Generation
- [ ] Tile-Mapping (8x8 oder 10x10 Grid)
- [ ] Terrain-Typen: Gras, Wasser, Berg
- [ ] Verschiedene Startpositionen für Spieler/AI
- **Akzentanz:** Neue Map generiert jedes Spiel anders

**Alpha Gesamtfortschritt:** ░░░░░░░░░░ 0%

---

## Version P2 — Beta "Playtest Ready" [ ]

### Aufgabe 12: Kampfsystem
- [ ] Attack-Spielzug (Rechtsklick auf Feind)
- [ ] HP Balken über allen Einheiten/Gebäuden
- [ ] Schaden basierend auf Unit-Typ berechnen
- [ ] Tote Einheiten vom Feld entfernen
- **Akzeptanz:** Zwei Einheiten können gegeneinander kämpfen

### Aufgabe 13: Tech Tree Lite
- [ ] Tier 1 → Tier 2 Upgrades nach Forschungs-Gebäude
- [ ] Max 3 Upgrade-Pfade pro Spieler
- [ ] Prerequisite Validation im Build-Menü anzeigen
- **Akzeptanz:** Upgrades freischaltbar und wirksam

### Aufgabe 14: Win/Lose Bedingungen
- [ ] Alle feindlichen Gebäude zerstört = Sieg
- [ ] Eigene Hauptgebäude zerstört = Niederlage
- [ ] Game Over Screen mit Statistik
- **Akzeptanz:** Spiel endet korrekt bei Erfüllung der Bedingung

### Aufgabe 15: Sound & UI Polish
- [ ] WebAudio API für Building/Combat/Pickup Sounds
- [ ] Tooltips bei Hover over Buildings/Units
- [ ] Drag-to-Move Area Selection
- [ ] Zoom-Bounds Limitierung
- **Akzeptanz:** Audio Feedback + verbessertes UX

**Beta Gesamtfortschritt:** ░░░░░░░░░░ 0%

---

## Version P3 — Release Candidate v1.0 [ ]

### Aufgabe 16: Polishing Features
- [ ] Drei Schwierigkeitsgrade KI (Easy/Med/Hard)
- [ ] Achievement System (First Blood, Gold Rush etc.)
- [ ] Settings Menu mit Keybinding Customization
- [ ] Tutorial Mode interaktiv
- **Akzeptanz:** Vollständiges Feature Set vorhanden

### Aufgabe 17: Lokalisierung & Dokumentation
- [ ] Deutsch + Englisch i18n JSON Struktur
- [ ] README.md mit Installationsanleitung
- [ ] Controls Übersicht dokumentieren
- [ ] Contributing Guide schreiben
- **Akzeptanz:** Spiel ist zweisprachig und gut dokumentiert

### Aufgabe 18: CI Pipeline & Deployment
- [ ] GitHub Actions Workflow erstellen
- [ ] Automatisches Bauen + Testen
- [ ] Deployment zu GitHub Pages / Vercel
- [ ] Performance Benchmarks (<16ms Frame Time)
- **Akzentung:** Jeder Push triggert automatisiertes Testing

**RC v1.0 Gesamtfortschritt:** ░░░░░░░░░░ 0%

---

## Bug Tracker [ ]

| ID | Beschreibung | Priorität | Status | Phase |
|----|-------------|-----------|--------|-------|
| BUG-001 | Einheiten clustern an einem Punkt statt verteilt | High | 🔴 Offen | Alpha |
| BUG-002 | Pathfinding umgeht Hindernisse nicht zuverlässig | Critical | 🔴 Offen | MVP |
| BUG-003 | Ressourcen-Zähler aktualisiert sich verzögert | Medium | 🟡 In Arbeit | Beta |
| BUG-004 | Kamera ruckelt beim schnellen Pan | Low | 🔴 Offen | RC |

---

## Design Decisions Log [ ]

| # | Entscheidung | Begründung | Datum |
|---|-------------|------------|-------|
| DEC-001 | Three.js statt Babylon.js | Leichtgewichtiger, bessere React Integration via fiber | - |
| DEC-002 | Simple Geometrien als Figuren | Fokus auf Gameplay over Grafik; performant | - |
| DEC-003 | Zustand Store für State Management | Einfach, deklarativ, gute DevTools Support | - |
| DEC-004 | Grid-basierte Map | Deterministisch, einfachere Pfadfindung | - |
