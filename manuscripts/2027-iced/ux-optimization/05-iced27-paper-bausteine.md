# 05 — ICED-27-Paper-Bausteine & Anschlussstellen zu `main.docx`

Dieses Dokument bereitet sämtliche Befunde, Tabellen und Design-Explorationsergebnisse aus `01` bis `04` so auf, dass sie direkt in das bestehende ICED-27-Manuskript ([`../main.docx`](../main.docx) / [`../main.pdf`](../main.pdf), ConfTool-Frist: **07. Dezember 2026**, Camera-Ready: **05. März 2027**) einfließen können — inklusive sauberer Abgrenzung zwischen **verifiziertem Produktivstand** (`05034dd4` / `3ff53254`) und **evaluierten Soll-Konzepten / Prototypen**.

---

## 1. Einordnung in die bestehende Paper-Struktur (`../main.pdf`)

| Paper-Sektion in `main.pdf` | Aktueller Stand im Manuskript | Direkte Erweiterung / Evidenz durch `ux-optimization/` |
| :--- | :--- | :--- |
| **Section 2.4** (*Cognitive ergonomics, KLM, and low-threshold multi-persona governance*) | Referenziert Cognitive Load Theory (Sweller et al., 2011), Cluttered Displays (Kanaan & Moacdieh, 2021), Task-Conditioned Scaffolding (Liu & Sra, 2026) und Adaptive-UI-Risiken (Gaspar-Figueiredo et al., 2026). | Ergänzbar um konkrete *Young/Novice-Learner*-Kriterien (8–14 Jahre): Vermeidung relativer `[min, max]`-Falschfarb-Skalen (semantische Farb-Kongruenz Grün-Ampel vs. Rot-Mesh), Zero-Data-Loss-Exploration und Entkopplung von interner SPL/LDraw-Serialisierung (`ct_*`/`ft_*`/`pt_*`, LDraw-Nummern) von alltagssprachlichen Metaphern. |
| **Section 4.3** (*Task-scoped progressive disclosure, live browser UI, and cross-stack repairs*) | Beschreibt die 4 task-scoped Modi (`Inspect`, `Construct`, `Merge`, `Configure`) und `3ff53254`-Responsive-Verbesserungen. | Präzisierung anhand der **16 Live-Captures auf Stand `05034dd4`**: Zeigt empirisch, wo trotz task-scoped Refactoring im realen End-to-End-Zustand noch kritische Lücken bestehen (`cur-02` Header-Tagline-Kollision `390 px`, `cur-04` versteckte Version-Thumbnails `<45em`, `cur-05` UVR-Guard-Sackgasse, `cur-09` relative FEM-Skalierung bei `Verformung`-Default, `cur-10` abgeschnittene Mobile-Toolbar, `cur-12` `844×390` Landscape-Kollision durch Doppel-Header + `editor-toolbar` über `editor-auth-banner`). |
| **Section 4.4 & Table 2** (*Low-threshold differentiation across diverse user personas*) | Benennt am Ende explizit **4 verbleibende UX-Lücken**: (1) `UvrEditorPanel` exponiert `ct_*`/`ft_*`/`pt_*` + `! & \| ->`, (2) `PartPaletteDrawer` zeigt rohe LDraw-IDs (`3005`), (3) `.stp`/`.FCStd` view-only, (4) fehlende Human-Subject-Trials. | Das Audit (`01`) verifiziert Lücken (1) und (2) visuell (`cur-14`, `cur-15`, `cur-16`) und deckt **zusätzlich** 4 weitere praxisrelevante Barrieren auf: (a) relativen FEM-Farbskala-Widerspruch (`cur-09`), (b) fehlenden Versions-/Varianten-Vergleich (`Compare`), (c) ungeschützten `Abort`-Verlust & `slice`-Time-Travel-Cutoff, und (d) Smartphone-Landscape-Kollision (`cur-12`). Die Mockup-Studie (`04`) präsentiert mit **Variant A/B/C → Hybrid (A+B+C)** den konkreten Lösungsraum. |
| **Section 5.3 / 5.4** (*EXP-4 Ergonomics & Threats to validity*) | `EXP-4` misst automatisiert Canvas-Anteil (`74.42 %` Desktop, `53.20 %` Portrait, `53.33 %` Landscape) auf `origin/editor-2`. | **Wichtige methodische Ergänzung für Threats / Ergonomics:** Automatische `0 px`-Horizontal-Overflow-Checks reichen nicht aus — die visuelle Inspektion (`cur-10`, `cur-12`, sowie Iteration 1 in `STEP-2` auf `390×844`) zeigt, dass vertikale Banner-Überlagerungen, abgeschnittene `overflow-x: auto`-Toolbars, doppelte Header im Landscape und `z-index`-Kollisionen nur durch **kombinierte visuelle Viewport-Audits (`390×844` + `844×390`)** zuverlässig entdeckt werden. |
| **Section 6** (*Conclusion & Future Work*) | Kündigt an: *„encapsulate UVR prefix syntax behind guided chip builders“* und NASA-TLX/SUS-Trials. | Konkretisierbar mit der **Hybrid-Architektur (`A+B+C`)**: einheitliches 4-Klassen-Breakpoint-System (`min-width: 1024px`, `640–1023px`, `max-width: 639px portrait`, `max-height: 500px landscape`), Default `traffic`-Ampelfarben im FEM-Viewport, Zero-Data-Loss-Snapshots (`📸 Stand merken`) und interaktiver 3D-Split-Slider (`⇄`) für Version/Variant/Merge-Vergleiche. |

---

## 2. Direkt einfügbare englische Paper-Tabellen & -Textbausteine

### Baustein 1: Empirical UX Audit Findings on Live CADdrive (`05034dd4`, `N = 16` Captures)

> *Suggested placement:* Section 4.4 or new Subsection *„Empirical UX Audit & Design-Space Exploration for Young/Novice Users“*.

```markdown
To complement our programmatic EXP-4 viewport checks, we conducted a combined static source audit
and visual inspection of 16 live WebGL2 screenshots (1440x900, 1200x800, 390x844, and 844x390)
across versioning, Three-Tier UVR variability, client-side HEXA8 FEM stability testing, and
cross-device responsiveness. Four cross-cutting usability barriers emerged:
(1) Semantic color contradiction in FEM visualization: although SimulationPanel provides a
    traffic-light summary, the default displacement colorMode applies per-run min-max scalar
    normalization (femOverlay.ts), rendering a structurally safe green-rated bridge bright red
    ("Max. 0.00 mm", cur-09).
(2) Exposed engineering jargon & dead-end navigation: UvrVersionSlots exposes the Variants action
    on non-UVR models, leading directly to a "No Three-Tier UVR Structure Found" dead-end (cur-05),
    while UvrEditorPanel and PartPaletteDrawer expose ct_*/ft_*/pt_*, MA*XOR, REQ/EXCL, and raw
    LDraw numbers (3005, 3004, 3622) without plain-language synonyms or a dedicated A-vs-B compare view.
(3) Data-loss traps & release-form friction: EditorToolbar and ProductVersionMerge lack
    unsaved-change guards on Abort (X) or beforeunload, time-travel edits silently truncate prior
    operations via slice(0, currentIdx + 1), and saving requires mandatory SemVer/description modals.
(4) Mobile portrait truncation & landscape collision: missing viewport-fit=cover / safe-area insets
    and 12 fragmented media queries (100em..30em) truncate toolbar actions without scroll cues at
    390x844 (cur-10) and cause severe vertical collapse at 844x390 where stacked headers (~35% height),
    floating toolbars over auth banners, and right-aligned sheets overlap (cur-12).
```

### Baustein 2: Comparative Design-Space Table (Mockup Variants A, B, C & Hybrid Synthesis)

| Criterion | Variant A (*Brick Studio*) | Variant B (*Floating Dock*) | Variant C (*Story Cards & Split Compare*) | Recommended Hybrid (`A + B + C`) |
| :--- | :--- | :--- | :--- | :--- |
| **3D Canvas Share** | High (~55–65%) | **Highest (~75–85%)** | Moderate–High (~60%, zero overlay) | **High + dynamic collapse `<900 px`** |
| **Overlap Safety (`390×844` / `844×390`)** | High (labeled rail + sheet) | Moderate (top-pill risk `<390 px`) | **Maximum (strict CSS grid)** | **Strict grid on mobile (`0` overlays)** |
| **Authoring & Part Palette** | **Best (`2×N` plain-name grid + color dots)** | Compact (requires palette popover) | Good (tabbed cards) | **Adopted from A** |
| **Version & Variant Compare** | Good (timeline dock + button) | Good (preset carousel + chips) | **Best (`⇄` 3D split-slider + diff badges)** | **Adopted from C** |
| **FEM Guidance & Repair Loop** | **Best (traffic default, 3D ghost support, wiggle loop, re-test)** | Compact (top status pill + weight chips) | Visual before/after split | **Adopted from A + B status pill** |
| **Migration Effort in CADdrive** | **Low–Moderate (drawer evolution)** | High (HUD rewrite) | Moderate (aligns with Merge/Variant split) | **Incremental rollout on existing data models** |

### Baustein 3: Terminology & Interaction Mapping Summary (EN for Paper Table)

| Domain | Observed Legacy UI (`05034dd4`) | Target Low-Threshold Design Concept |
| :--- | :--- | :--- |
| **Version Control** | `Save Version` (`Major/Minor/Patch`, required `Description`); unguarded `Abort` (`X`); `Parts: r1CoJA_b_` | Background auto-save + 1-click snapshot (`Stand merken`); auto-branching on time-travel; `Compare` 3D split-slider; guarded discard & visual merge |
| **Variability & Parts** | `Three-Tier UVR (ct_*, ft_*, pt_*)`; `XOR [1..1]` / `MA·XOR` / `REQ` / `EXCL`; `Filter part ID...` (`3005`) | Preset idea cards + numbered plain-language group questions; self-healing constraint explanations; `A vs. B` split compare; contextual assistant (no dead-end); plain part names & visible color dots |
| **FEM Simulation** | Default `displacement` min-max normalization (red mesh on green rating); `MPa` / `Von-Mises`; static warp; blind `Stein 4×2 #1` list; reset on edit | Default semantic `traffic` mode (`Green/Yellow/Red`); playful wiggle animation; 3D dashed support hint (`Show suggestion in 3D`); preserved parameters + 1-click re-test; hover-to-highlight 3D pinning |
| **Responsive Layout** | No `viewport-fit=cover` / `safe-area-inset`; 12 queries (`100em..30em`); `<=64em` hidden labels; `#model` tab switch (`<=70em`); `844×390` collision (`cur-12`) | Unified 4-class breakpoints (`>=1024px`, `640–1023px`, `<=639px portrait`, `<=500px height landscape`); persistent 3D split on portrait; labeled `56–64 px` thumb-rail + right cockpit on landscape; `>=44 px` touch targets |

---

## 3. Vorgeschlagene Composite Figures für das ICED-27-Paper

1. **Suggested Figure A (*Empirical UX Bottlenecks in Live CADdrive*):** 4-Panel-Komposit aus bestehenden Screenshots in [`./figures/current/`](./figures/current/):
   - **(A)** [`cur-09-editor-sim-result-desktop.png`](./figures/current/cur-09-editor-sim-result-desktop.png) — *Green traffic-light rating contradicting bright-red min-max normalized mesh.*
   - **(B)** [`cur-05-variants-guard-desktop.png`](./figures/current/cur-05-variants-guard-desktop.png) — *Dead-end guard screen when opening Variants on non-UVR models.*
   - **(C)** [`cur-16-uvr-drone-features.png`](./figures/current/cur-16-uvr-drone-features.png) — *Exposed SPL prefixes (`pt_*`), `MA·XOR`/`REQ`/`EXCL` badges, and numeric LDraw IDs (`3005`).*
   - **(D)** [`cur-12-editor-mobile-landscape.png`](./figures/current/cur-12-editor-mobile-landscape.png) — *Smartphone landscape (`844×390`) collapse with stacked headers, toolbar-over-banner overlap, and truncated sheet.*

   > *Draft Caption (EN):* **Figure X.** Empirical UX and layout bottlenecks observed across live WebGL2 captures of CADdrive (`05034dd4`): (A) green FEM traffic-light summary contradicting red relative displacement shading; (B) dead-end UVR guard on standard LDraw models; (C) exposed SPL/UVR syntax and raw part numbers; and (D) severe viewport collision at `844×390` smartphone landscape.

2. **Suggested Figure B (*Design-Space Exploration Across Three Responsive UI Variants*):** 3×3- oder 3×2-Matrix aus [`./figures/mockups/`](./figures/mockups/):
   - Zeile/Spalte Desktop: `varA-desktop.png`, `varB-desktop.png`, `varC-desktop.png`
   - Zeile/Spalte Mobil (`390×844` & `844×390`): z. B. `varA-mobile-landscape.png`, `varB-mobile-portrait.png`, `varC-mobile-portrait.png` (oder vollständige 9er-Übersicht als Appendix/Supplemental Figure).

   > *Draft Caption (EN):* **Figure Y.** Visually verified mockup exploration across Desktop (`1440×900`), Smartphone Portrait (`390×844`), and Smartphone Landscape (`844×390`): Variant A (*Brick Studio*) with 3D ghost-support hint and labeled landscape thumb-rail; Variant B (*Floating Dock*) maximizing 3D canvas area; and Variant C (*Story Cards & Live Split Compare*) providing a zero-overlap CSS grid and interactive `⇄` 3D diff slider.

---

## 4. Verifikations- & Fakten-Checkliste für das Manuskript

- **Implementiert vs. Entwurf strikt trennen:**
  - *Bereits implementiert & live beobachtet (`05034dd4`):* Kindgerechte Basis-Texte und Gewichts-Metaphern in `SimulationPanel.tsx`, `Ampel`-Farbmodus (als Option vorhanden, jedoch noch nicht Default), `HistoryTreeDrawer`-Lazy-Thumbnails, `ProductVersionMerge`-Auto-Rollback, 3-Tier-UVR-Solver & `FPV Drone 150%`-Demo.
  - *Ausschließlich im Soll-Konzept / HTML-Mockups (`ux-optimization/`):* `Ampel-Ansicht` als Default, animierter `Wackel-Test`, 3D-Geister-Stütz-Vorschau im Viewport, `Mit Änderung neu testen` mit Parametererhalt, interaktiver `⇄` 3D-Split-Vergleich, selbstheilende Constraint-Texte, Klartext-Teile-Namen in `PartPaletteDrawer`, `📸 Stand merken` ohne Pflicht-Release-Modal sowie die vereinheitlichten 4-Klassen-Breakpoints mit `56–64 px` Landscape-Rail.
- **Keine produktiven Code-Edits durchgeführt:** Alle hier dokumentierten Prototypen (`varA.html`, `varB.html`, `varC.html`) liegen isoliert im Paper-Ordner und verändern das produktive Frontend bis zur expliziten Konzept-Freigabe nicht.
