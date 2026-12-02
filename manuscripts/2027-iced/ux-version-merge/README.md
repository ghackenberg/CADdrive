# CADdrive UX-Analyse & Mockup-Studie: Version-Branch, Variabilität (UVR) & Merging (ICED 27)

Dieses Verzeichnis dokumentiert die unabhängige UI/UX-Ist-Analyse, das jargonfreie Zielkonzept sowie die visuell geprüfte Design-Space-Exploration (**M1**, **M2**, **M3** über **13 gerasterte Mockup-PNGs**) für **Versionskontrolle / Version-Branching**, **Variabilitäts-/Variantenmanagement (Three-Tier UVR)** und **Merging** in CADdrive — zugeschnitten auf **Konstrukteure, Gelegenheitsnutzer und Reviewer ohne Git-/PLM-Jargon**.

> **Status & Schutz-Constraint:** Alle Erkenntnisse beruhen auf statischer Code-Analyse (Stand `a83e1e1b` / `editor-2`), 5 neu aufgenommenen Live-Screenshots gegen `https://caddrive-prod.web.app` sowie isolierten HTML/CSS/SVG-Prototypen in [`./mockups/`](./mockups/). Es wurden **keine produktiven UI-Code-Änderungen** in `packages/`, `src/`, `apps/` oder `components/` vorgenommen.

---

## Abgrenzung zur Vorarbeit (`../ux-optimization/`)

- [`../ux-optimization/`](../ux-optimization/) fokussiert auf **8–14-jährige Lernende** und den **3D-Editor inklusive FEM-Stabilitätstest** (`varA`–`varC` enthalten keine dedizierten Ansichten für `ProductVersion`, `ProductVersionVariant`/`UvrEditorPanel` und `ProductVersionMerge`).
- Dieses Verzeichnis (`ux-version-merge/`) ergänzt gezielt die drei eigenständigen CADdrive-Arbeitsbereiche **Versions-/Branch-Graph**, **Variabilitäts-Studio (UVR)** und **3-Wege-Merge** um empirische Live-Funde (`ist-01`–`ist-05`), eine vollständige Jargon-Übersetzung sowie **drei eigenständige Architekturvarianten (`M1`, `M2`, `M3`)** für die anschließende ICED-27-Paper-Neufassung (`CADDRIVE-ISET27-PAPER-REWRITE-1-P2`).

---

## Inhaltsverzeichnis

| Datei | Inhalt & Zweck | Direkter Nutzen für `ICED 27` |
| :--- | :--- | :--- |
| [`01-ist-audit-versions-merge-uvr.md`](./01-ist-audit-versions-merge-uvr.md) | Code-Audit + **5 Live-Screenshots** (`ist-01`–`ist-05`) für Versions-Graph, UVR & Merge inkl. `844×390`-Landscape-Kollaps (`ist-05`). | Empirische Defizitbelege & Abgrenzung zu automatisierten `0 px`-Overflow-Checks. |
| [`02-zielkonzept-jargonfrei-version-merge-uvr.md`](./02-zielkonzept-jargonfrei-version-merge-uvr.md) | Persona-orientierte Leitprinzipien (Konstrukteure, Gelegenheitsnutzer, Reviewer), **Übersetzungstabelle Alt → Neu** und Sicherheits-/Schutzmechanismen. | Konzeptionelle Grundlage für Section 2.4 & 4.4 („Low-threshold differentiation“). |
| [`03-mockup-evaluation-vor-nachteile.md`](./03-mockup-evaluation-vor-nachteile.md) | Detailauswertung der Varianten **M1**, **M2** und **M3** mit **allen 13 visuell geprüften Mockup-PNGs**, 10-Kriterien-Matrix, Vor-/Nachteilen & empfohlener **Hybrid-Synthese (`M1 + M2 + M3`)**. | Design-Space-Exploration, Vergleichstabelle & Composite-Figure-Vorlagen. |
| [`04-iset27-rewrite-empfehlungen.md`](./04-iset27-rewrite-empfehlungen.md) | Konkrete Struktur-Inputs, englische Paper-Tabellen, Figure-Captions & Faktenabgrenzung (`Ist vs. Soll`) direkt für `CADDRIVE-ISET27-PAPER-REWRITE-1-P2`. | Copy-ready Bausteine für die Paper-Neufassung. |

---

## Verzeichnisstruktur der Artefakte

- [`./figures/current/`](./figures/current/) — **5 Live-Ist-Screenshots** (`ist-01-versions-branch-diamond-desktop.png` bis `ist-05-merge-mobile-landscape.png`).
- [`./mockups/`](./mockups/) — **8 interaktive HTML/CSS/SVG-Prototypen** (`M1-versions.html`, `M1-variants.html`, `M1-merge.html`, `M2-versions-compare.html`, `M2-variants-spatial.html`, `M2-merge-spatial.html`, `M3-versions-variants.html`, `M3-merge-wizard.html`).
- [`./figures/mockups/`](./figures/mockups/) — **13 gerasterte & per `read_file` geprüfte PNGs** über Desktop (`1440×900`), Smartphone Portrait (`390×844`) und Smartphone Landscape (`844×390`).

---

## Management-Summary der Kernergebnisse

1. **Zentrale empirische Ist-Defizite (`b7c86622` / `a83e1e1b`):**
   - **Versions-/Branch-Ansicht (`ist-01`, `ist-02`):** Fehlender `Compare`-Diff zwischen zwei Ständen; versteckte Merge-Auswahl hinter stummen Icon-Buttons mit abgeschnittenen Autornamen; fehlende Suche, Filter & explizite Ideenpfad-Namen; versteckte Mini-Thumbnails `< 45em` (`cur-04`) und `844×390`-Landscape-Überlagerung (`ist-02`).
   - **Variabilitätsmanagement (`cur-05`, `cur-15`, `cur-16`):** Massiver SPL-/LDraw-Jargon (`ct_*`, `ft_*`, `pt_*`, `MA·XOR`, `REQ`/`EXCL`, `! & | ->`); Sackgasse (`No Three-Tier UVR Structure Found`) auf Standardmodellen (`cur-05`); unerwarteter `goBack()`-Sprung nach `+ Save as Preset`; irreführendes `'150% Ghost'` (grün statt halbtransparent); fehlende Auto-Korrektur & kein `A vs. B`-Variantenvergleich.
   - **Merging-Ansicht (`ist-03`, `ist-04`, `ist-05`):** Fehlendes Review-Gate vor `Save` (`0 of 1 reviewed` trotzdem speicherbar); fehlendes `Undo`/`Redo`; ungeschütztes rotes `X` (`Abort`) direkt neben `Save`; technische `shortid`-Listen (`Parts: r1CoJA_b_`) ohne Baugruppen-Gruppierung; fehlende Sichtbarkeit von **Merge × UVR**-Variantenauswirkungen; verstecktes `#model` auf Mobile Portrait (`ist-04`) und kompletter Viewport-Kollaps (`0` Karten, `0` 3D) auf Smartphone Landscape (`ist-05`).
2. **Empfohlene Zielarchitektur: Hybrid-Synthese (`M1 + M2 + M3`):**
   - **Tagesgeschäft & Basis-Gerüst (`M1`):** Split-Workbench mit Suche/Filtern, benannten Ideenpfaden, Baugruppen-Gruppierung, Auto-Korrektur-Banner, geschütztem Verlassen, `Undo/Redo`, Live-Varianten-Check und blockiertem `Sichern`-Gate.
   - **Räumliche Inspektion & Landscape (`M2`):** Interaktiver `⇄` 3D-Split-Diff (`Compare`), halbtransparente Geister-Baugruppen mit visuellen Regel-Pfeilen (`Erfordert` / `Schließt aus`) sowie das überlagerungsfreie **3-Spalten-Landscape-Grid** (`58–60 px` beschriftete Daumen-Rail | 3D | Panel) mit `0 px` Headerverlust.
   - **Einstieg & Abnahme-Sicherheit (`M3`):** Direkte Produktvarianten-Karten am Projekteinstieg (eliminieren `cur-05`-Sackgasse) und zuschaltbare 3-Schritt-Assistenten-/Auswirkungsmatrix für Gelegenheitsnutzer und formale Review-Abnahmen.
