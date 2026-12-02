# 03 — Mockup-Evaluation (Varianten M1, M2, M3) & Empfohlene Hybrid-Architektur

## 1. Prototyping-Methodik & visuelle Prüf-Iteration (`read_file`)

Zur systematischen Exploration des Design-Raums für **Versions-/Branch-Verwaltung**, **Variabilitäts-/Variantenmanagement (Three-Tier UVR)** und **Merging** wurden **8 eigenständige HTML/CSS/SVG-Prototypen** auf dem realistischen CADdrive-Beispiel **`FPV-Drohne Baukasten`** erstellt ([`./mockups/`](./mockups/)) und mittels Headless Chromium über die drei Ziel-Viewports (`1440×900` Desktop, `390×844` Smartphone Portrait, `844×390` Smartphone Landscape) in **13 PNGs** gerastert ([`./figures/mockups/`](./figures/mockups/)).

Alle 13 PNGs wurden sowohl automatisiert (`overflowX == 0`, `topbarOverflow == 0`, `clipped == []`) als auch **individuell visuell per `read_file`** auf Überlappungen, Clipping, Kontrast, Touch-Flächen (`>= 44 px`), vollständige Jargonfreiheit und 3D-Verständlichkeit geprüft.

> **Empirische Erkenntnisse aus dem visuellen Prüf-Loop (Analog zu `STEP-2`):**
> Die erste Rasterung deckte fünf konkrete Layout- und Beschriftungs-Engpässe auf, die erst in der Pixel-Inspektion sichtbar wurden:
> 1. **`M1-merge-mobile-portrait.png` (`390×844`):** Fehlende `min-width: 0`-Schranken im CSS-Grid ließen `nowrap`-Optionstexte die linke Spalte über `390 px` aufweiten (`410–433 px`) und schnitten das rechte `Verlassen`-Badge ab.
> 2. **`M1-versions-mobile-portrait.png` (`390×844`):** Der lange Projektname truncierte unnötig (`FPV-Drohne Bauk...`).
> 3. **`M1-variants` / `M2-versions-compare` / `M2-merge-spatial`:** Einzelne SVG-Callout-Boxen berührten mit den äußeren Zeichen die Rechteckränder; in `M2-versions-compare` kreuzte das Label `Stand 2 · GPS-Träger` die orangene Swimlane-Linie.
> 4. **`M3-versions-variants-desktop.png`:** In der schmalen Tabellenspalte `Varianten-Status` brach das Häkchen (`✓`) in `3 / 3 Varianten gültig ✓` um.
> 5. **`M3-merge-wizard-mobile-portrait.png` (`390×844`):** `display: flex` auf einem inline-Span im mobilen Stepper brach `3. Sichern` zweizeilig um.
>
> Nach gezieltem CSS-/SVG-Feinschliff und vollständiger Neugenerierung wurden **sämtliche 13 PNGs** mit `overflowX = 0`, `clipped = []` und sauberer visueller Lesbarkeit bestätigt.

---

## 2. Detailauswertung der drei Architekturvarianten

### 2.1 Variante M1 — „Unified Split-Workbench & Entscheidungs-Karten“

**Leitidee:** Konsequente Evolution des bewährten CADdrive-Split-Workspaces (`Liste/Cockpit links | Live-3D rechts` auf Desktop; permanenter `35–40 % / 60–65 %`-Split auf `390×844` Portrait ohne blinden `#model`-Tab-Wechsel). Fokus auf maximale Alltagstauglichkeit für **Konstrukteure** bei minimalem Migrationsrisiko auf die bestehende Codebasis.

| `M1-versions-desktop.png` (`1440×900`) | `M1-versions-mobile-portrait.png` (`390×844`) |
| :---: | :---: |
| ![M1 Versionen Desktop](./figures/mockups/M1-versions-desktop.png) | ![M1 Versionen Mobile Portrait](./figures/mockups/M1-versions-mobile-portrait.png) |

| `M1-variants-desktop.png` (`1440×900`) | `M1-variants-mobile-portrait.png` (`390×844`) |
| :---: | :---: |
| ![M1 Varianten Desktop](./figures/mockups/M1-variants-desktop.png) | ![M1 Varianten Mobile Portrait](./figures/mockups/M1-variants-mobile-portrait.png) |

| `M1-merge-desktop.png` (`1440×900`) | `M1-merge-mobile-portrait.png` (`390×844`) |
| :---: | :---: |
| ![M1 Merge Desktop](./figures/mockups/M1-merge-desktop.png) | ![M1 Merge Mobile Portrait](./figures/mockups/M1-merge-mobile-portrait.png) |

- **Stärken (Vorteile):**
  - **Nahtlose Migration in CADdrive:** Harmonisiert direkt mit `ProductVersion`, `ProductVersionVariant` und `ProductVersionMerge` und eliminiert doch sämtliche Ist-Defekte (`ist-01`, `cur-04`, `cur-05`, `ist-04`).
  - **Klartext-Ideenpfade & benannte Aktionen:** Keine abgeschnittenen Autornamen vor 5 stummen Icons; Suche & Typ-Filter-Pills (`Produktfamilien`, `Abgelegte Varianten`, `Ideenpfade`); dauerhafte Mini-Thumbnails auch bei `390 px` Breite; geführte 2-Stand-Aktionsleiste (`Vergleichen` & `Zusammenführen`).
  - **Selbstheilendes Varianten-Studio:** Ersetzt `ct_*`/`ft_*`/`pt_*` und `MA·XOR` vollständig durch `Produkt-Vorlagen`, `Genau 1 wählen`, aktive Regel-Hinweise (`✨ Passenden großen Rahmen wählen`) und echte halbtransparente Geister-Optionen.
  - **Sicheres Baugruppen-Merge:** Gruppiert nach Baugruppen (`Kameragehäuse-Fliese 2×2 — Farbe unterschiedlich`) statt `shortid`-Listen; erzwingt das Review-Gate vor `Sichern`, zeigt live `3 / 3 Produktvarianten gültig ✓`, bietet `Undo`/`Redo` und schützt das Verlassen gegen versehentlichen Verlust.
- **Schwächen (Nachteile):**
  - Kein räumlicher Side-by-Side-Slider (`A ⇄ B`) beim Versionsvergleich wie in M2 (erfordert Wechsel in die Compare-Ansicht).
  - Auf Desktop nehmen die Baugruppen-Karten links ~40–50 % der Breite ein, sodass die 3D-Bühne etwas kompakter ausfällt als bei M2.
  - Für erstmalige Gelegenheitsnutzer etwas höhere Informationsdichte als der lineare 3-Schritt-Assistent von M3.

---

### 2.2 Variante M2 — „Spatial 3D Diff & Direct Canvas Resolver“

**Leitidee:** 3D-Bühne im Mittelpunkt (`65–80 %` Fläche) für **Reviewer & konstruktionsnahe Nutzer**. Vergleiche, Regelabhängigkeiten und Merge-Entscheidungen werden direkt im Raum sichtbar gemacht — einschließlich der vollständigen Beseitigung des Smartphone-Landscape-Kollapses (`ist-05`).

| `M2-versions-compare-desktop.png` (`1440×900`) | `M2-variants-spatial-desktop.png` (`1440×900`) |
| :---: | :---: |
| ![M2 Vergleich Desktop](./figures/mockups/M2-versions-compare-desktop.png) | ![M2 Varianten Spatial Desktop](./figures/mockups/M2-variants-spatial-desktop.png) |

| `M2-merge-spatial-desktop.png` (`1440×900`) | `M2-merge-mobile-landscape.png` (`844×390`) |
| :---: | :---: |
| ![M2 Merge Spatial Desktop](./figures/mockups/M2-merge-spatial-desktop.png) | ![M2 Merge Landscape 844x390](./figures/mockups/M2-merge-mobile-landscape.png) |

- **Stärken (Vorteile):**
  - **Überragende räumliche Erklärbarkeit:** Der interaktive `⇄` 3D-Split-Diff (`Stand 4 ⇄ Stand 5`) mit kompakten horizontalen Branch-Swimlanes macht Bauunterschiede in Sekunden erfassbar.
  - **Räumliche Regel-Konnektoren statt Boolean-Formeln:** Blaue `Erfordert →`-Pfeile und rote `Schließt aus ✕`-Verbindungen direkt zwischen Geister-Baugruppen erklären `REQ`/`EXCL`-Constraints ohne jeglichen Code (`! & | ->`).
  - **Fokus auf das Wesentliche im Merge:** Kompatible Baugruppen erscheinen bereits grün im Modell; die Konflikt-Entscheidung schwebt per Führungslinie direkt am betroffenen Bauteil.
  - **Vorbildliche Smartphone-Landscape-Ergonomie (`844×390`):** Behebt `ist-05` vollständig durch `0 px` Top-Header und ein striktes **3-Spalten-Grid** (`60 px` beschriftete Daumen-Rail | `1fr` 3D-Bühne | `296 px` Entscheidungs-Panel).
- **Schwächen (Nachteile):**
  - Bei vielen gleichzeitigen Konflikten (z. B. `> 5` geänderte Baugruppen) oder größeren Baugruppen-Bäumen werden schwebende Canvas-Karten schnell unübersichtlich und benötigen doch wieder eine scrollbare Liste (wie M1/M3).
  - Horizontale Swimlanes werden ab `> 6` parallelen Ideenpfaden oder auf schmalen Portrait-Displays vertikal eng.
  - Höherer Implementierungsaufwand im WebGL-Renderer (Split-Viewport-Clipping, 3D-Leader-Anker).

---

### 2.3 Variante M3 — „Guided Step-Wizard & Matrix-Cockpit“

**Leitidee:** Maximale Führung, niedrigste Einstiegshürde für **Gelegenheitsnutzer** und höchste **Revisionssicherheit** für formale Freigaben durch explizite Produktkarten, tabellarische Auswirkungsmatrix und 3-Schritt-Assistenten mit Abnahme-Checkliste.

| `M3-versions-variants-desktop.png` (`1440×900`) |
| :---: |
| ![M3 Übersicht Desktop](./figures/mockups/M3-versions-variants-desktop.png) |

| `M3-merge-wizard-desktop.png` (`1440×900`) | `M3-merge-wizard-mobile-portrait.png` (`390×844`) |
| :---: | :---: |
| ![M3 Merge Wizard Desktop](./figures/mockups/M3-merge-wizard-desktop.png) | ![M3 Merge Wizard Mobile Portrait](./figures/mockups/M3-merge-wizard-mobile-portrait.png) |

- **Stärken (Vorteile):**
  - **Sofort-Einstieg ohne Sackgasse:** Fertige Produktvarianten (`Leichtgewicht`, `Freestyle`, `Langstrecke`) stehen direkt über der Versionsmatrix — Gelegenheitsnutzer starten mit einem Klick im Viewer statt in einer leeren `No Three-Tier UVR Structure Found`-Meldung (`cur-05`) zu landen.
  - **Klare Matrix statt 5 stummer Icons:** Explizite Tabellenspalten (`Stand & Ideenpfad`, `Vorschau`, `Änderung & Auswirkung`, `Autor & Zeitpunkt`, `Varianten-Status`, `Aktionen`) beseitigen das abgeschnittene Icon-Gedränge aus `ist-01`.
  - **Formale Nachvollziehbarkeit im 3-Schritt-Merge:** Trennt `1. Kompatibles prüfen → 2. Konflikte entscheiden → 3. Ergebnis & Varianten-Freigabe sichern` sauber auf; die A/B-Auswirkungsmatrix zeigt pro Zeile sofort die Konsequenz für alle Produktvarianten (`+18 g in Freestyle & Langstrecke ✓`); die Endabnahme-Checkliste verhindert unbedachte Klicks.
- **Schwächen (Vorteile vs. Tempo):**
  - Für erfahrene Konstrukteure bei Routine-Merges etwas langsamer (höherer Klick-/KLM-Aufwand durch feste Wizard-Schritte).
  - Die 2-Block-Übersicht (Varianten-Karten + Matrix) zeigt keine DAG-Verzweigungslinien auf den ersten Blick (Verzweigungsstruktur ist nur als Tag sichtbar).
  - Breite Vergleichstabellen erfordern auf Smartphone Portrait (`390×844`) den Umschalt-Fallback auf kompakte A/B-Karten.

---

## 3. Vergleichende 10-Kriterien-Evaluationsmatrix

| Bewertungskriterium | Ist-Stand (`a83e1e1b`) | M1 (*Unified Split-Workbench*) | M2 (*Spatial 3D Diff & Resolver*) | M3 (*Guided Wizard & Matrix*) | Empfohlener Hybrid (`M1+M2+M3`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Jargonfreiheit (0 Git/SPL/shortid)** | Gering (`ct_*`, `MA·XOR`, `shortid`) | **Sehr hoch** | **Sehr hoch** | **Sehr hoch** | **Sehr hoch (100 % Klartext)** |
| **2. Persona-Fit: Gelegenheitsnutzer** | Gering (`cur-05` Sackgasse) | Hoch | Hoch | **Maximal** (Karten + 3-Step-Wizard) | **Maximal (M3-Einstieg + M1/M3-Hilfe)** |
| **3. Persona-Fit: Konstrukteur** | Mittel (`ist-01` abgeschnitten) | **Maximal** (Filter, DAG, Gruppen) | Sehr hoch (3D-Fokus, Swimlanes) | Mittel (Wizard bei Routine langsam) | **Maximal (M1-Workbench)** |
| **4. Persona-Fit: Reviewer** | Gering (kein Diff, ungeschützt) | Sehr hoch (Live-UVR + Gate) | **Maximal** (`⇄` Split-Diff + Delta) | Sehr hoch (Auswirkungsmatrix) | **Maximal (M2 `⇄` + M1/M3-Gate)** |
| **5. KLM-Effizienz & Klickpfad** | Mittel (Suchen im Baum nötig) | **Sehr gut** (1-Klick-Auswahl + Dock) | **Sehr gut** (direkt am Konflikt) | Mittel (3-Schritt-Führung) | **Adaptiv (M1/M2 direkt, M3 optional)** |
| **6. Fehlerrisiko & Datenschutz** | **Kritisch** (`Save` ohne Gate, rotes `X`) | **Minimal** (Gate + Guard + Undo) | **Minimal** (Gate + Guard) | **Minimal** (Checkliste + Gate) | **Minimal (Gate + Guard + Undo)** |
| **7. UVR-Regelverständlichkeit** | Gering (`! & | ->`, grünes Ghost) | Sehr hoch (Auto-Heilung + Geister) | **Maximal** (3D-Regelpfeile + Geister) | Hoch (Status- & Delta-Transparenz) | **Maximal (M1-Banner + M2-3D-Pfeile)** |
| **8. Mobile Portrait (`390×844`)** | Mangelhaft (Thumbnails/3D versteckt) | **Sehr gut** (Split + Karten) | Gut (Karten über 3D kompakter) | **Sehr gut** (Split + Checkliste) | **Sehr gut (M1/M3 Portrait-Split)** |
| **9. Mobile Landscape (`844×390`)** | **Totalausfall** (`ist-02`, `ist-05`) | Gut (benötigt Rail-Erweiterung) | **Herausragend** (3-Spalten-Grid) | Gut (benötigt Rail-Erweiterung) | **Herausragend (M2 3-Spalten-Grid)** |
| **10. Migrationsaufwand in CADdrive** | Basis vorhanden (`ProductVersion*`) | **Gering–Mittel** (inkrementell) | Hoch (WebGL-Split + 3D-Anker) | Mittel (Karten + Step-State) | **Stufenweise (Phase 1: M1+M3, Phase 2: M2)** |

---

## 4. Empfohlene Hybrid-Zielarchitektur (`M1 + M2 + M3`)

Für CADdrive und das ICED-27-Zielkonzept liefert **keine Einzelvariante allein**, sondern die gezielte Kombination **`M1 + M2 + M3`** das Optimum über alle drei Personas und alle Geräteklassen:

1. **Verbindliches Arbeitsgerüst & Alltagseffizienz aus M1 (*Unified Split-Workbench*):**
   - Split-Layout für Versionen, Varianten und Merge inklusive Suche, Filter, benannten Ideenpfaden, Baugruppen-Gruppierung (`Kameragehäuse-Fliese 2×2`), `Undo`/`Redo`, geschütztem Verlassen (`confirm`/`beforeunload`), blockiertem `Sichern`-Gate und permanenter **`Live-Varianten-Prüfung (Merge × UVR)`**.
   - Aktives **Selbstheilungs-Banner** (`✨ Passenden großen Rahmen wählen`) und echte halbtransparente Geister-Baugruppen ohne `goBack()`-Sprung.
2. **Räumlicher Durchblick & Landscape-Rettung aus M2 (*Spatial 3D Diff & Resolver*):**
   - Integration des **interaktiven `⇄` 3D-Split-Vergleichs** (`Compare`) beim Vergleichen zweier Stände oder Varianten (`A vs. B`) inklusive Stücklisten-Delta.
   - Zuschaltbare **3D-Regelpfeile** (`Erfordert →`, `Schließt aus ✕`) zwischen Geister-Baugruppen im Varianten-Studio.
   - Verbindliche Übernahme des **M2-3-Spalten-Landscape-Grids** (`60 px` beschriftete Daumen-Rail | `1fr` 3D | `296 px` Panel, `0 px` Top-Header) für alle Ansichten unter `max-height: 500px`, um `ist-02` und `ist-05` vollständig zu eliminieren.
3. **Niedrigschwelliger Einstieg & Abnahme-Sicherheit aus M3 (*Guided Wizard & Matrix*):**
   - Vorgeschaltete **Produktvarianten-Karten** im Projekt-Header bzw. Varianten-Einstieg (sofortiger Viewer-/Konfigurator-Start statt Sackgasse `cur-05`).
   - Zuschaltbarer **„Geführter Modus“ (3-Schritt-Wizard + Checkliste)** für Gelegenheitsnutzer und formale Review-Abnahmen bei komplexen Merges.
