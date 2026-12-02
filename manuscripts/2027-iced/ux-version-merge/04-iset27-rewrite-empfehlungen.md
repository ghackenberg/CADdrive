# 04 — Konkrete Empfehlungen & Textbausteine für die ICED-27-Paper-Neufassung (`CADDRIVE-ISET27-PAPER-REWRITE-1-P2`)

Dieses Dokument bündelt die konkreten Strukturvorgaben, englischsprachigen Tabellen, Figure-Empfehlungen und die Faktenabgrenzung (`Ist-Stand vs. Mockup-Konzept`) für die anschließende vollständige Überarbeitung des ICED-27-Manuskripts ([`../main.docx`](../main.docx) / [`../main.pdf`](../main.pdf)), gemeinsam mit [`../ux-optimization/05-iced27-paper-bausteine.md`](../ux-optimization/05-iced27-paper-bausteine.md).

---

## 1. Zentrale Anschlussstellen im ICED-27-Manuskript

| Paper-Abschnitt (`main.pdf`) | Bestehende Lücke / Erweiterungsbedarf | Direkter Beitrag aus `ux-version-merge/` |
| :--- | :--- | :--- |
| **Section 1 & 2.4** (*Introduction / Cognitive ergonomics & low-threshold multi-persona governance*) | Bisher stark auf Entwickler-/Solver-Perspektive und junge Lernende fokussiert; Konstrukteure, Gelegenheitsnutzer & Reviewer bei Versionierung/Varianten/Merge sind nicht explizit modelliert. | Ergänzung um das **3-Persona-Modell** (Gelegenheitsnutzer, Konstrukteur, Reviewer) und die Prinzipien *Semantic Plain Language*, *Zero-Trap Governance* und *3D-First Persistent Split*. |
| **Section 4.3 & 4.4** (*Task-scoped progressive disclosure & Empirical UX gaps*) | `main.pdf` Table 2 und Text kennen bislang nur die 4 groben Lücken (`ct_*/ft_*/pt_*`, `3005`, view-only `.stp`, fehlende User-Trials), übersehen aber konkrete Live-Defekte in `/versions`, `/variants` und `/merge`. | Neue empirische Belege aus **`ist-01`–`ist-05`**: fehlendes `Compare`, abgeschnittene Autor-Zeilen vor 5 stummen Icons (`ist-01`), fehlendes Review-Gate vor `Save` (`0 of 1 reviewed`), ungeschütztes `Abort`-`X`, rohe `shortid`-Operationen (`ist-04`), fehlender `Merge × UVR`-Status im Merge-UI und schwerer Landscape-Kollaps (`ist-02`, `ist-05`). |
| **Neue Subsection 4.5** (*Design-Space Exploration Across Versioning, Variability, and Merging*) | Bisher existierten im Manuskript keine systematisch verglichenen Lösungsarchitekturen für `ProductVersion`, `ProductVersionVariant` und `ProductVersionMerge`. | Einbindung der Mockup-Studie **M1–M3 → Hybrid (`M1+M2+M3`)** komplementär zu **`varA`–`varC` → Hybrid (`A+B+C`)** (inkl. gemeinsamer Design-Matrix und 4-Klassen-Breakpoint-Beleg `844×390`). |
| **Section 5.3 / 5.4** (*EXP-4 Ergonomics & Threats to validity*) | `EXP-4` weist `0 px` Horizontal-Overflow nach, was `ist-02` und `ist-05` jedoch als unzureichend entlarven (`15 px` Restspalt auf `844×390`). | Präzisierung der **Threats to Validity**: Automatisierte `overflow-x == 0`-Checks erkennen weder vertikale Header-Kollapse (`ist-02`, `ist-05`) noch semantische Jargon- oder Data-Loss-Fallen — dies erfordert kombinierte **pixelbasierte Multi-Viewport-Audits (`1440×900`, `390×844`, `844×390`)**. |
| **Section 6** (*Conclusion & Future Work*) | Generische Ankündigung („encapsulate UVR prefix syntax“). | Konkrete Umsetzungs-Roadmap in 2 Phasen: **Phase 1 (`M1+M3`)** inkrementell auf bestehendem UI-Stack (Review-Gate, Guards, Klartext-Übersetzung, `Live-Varianten-Prüfung`, Landscape-3-Spalten-Grid); **Phase 2 (`M2`)** WebGL-`⇄`-Split-Diff & 3D-Regelpfeile, evaluiert per NASA-TLX/SUS. |

---

## 2. Direkt übernehmbare englische Paper-Bausteine

### Baustein A: Empirical Findings Across Version Graph, UVR Configurator, and 3-Way Merge (EN)

```markdown
While EXP-4 confirmed zero horizontal overflow at 390x844 and 844x390, visual inspection of
live WebGL2 captures (ist-01..ist-05, cur-03..cur-16) and static source analysis across
ProductVersion.tsx, ProductVersionVariant.tsx, UvrEditorPanel.tsx, and ProductVersionMerge.tsx
revealed five structural usability bottlenecks for non-Git/non-SPL users:
(1) Opaque branching and missing version compare: branches appear only as unlabeled HSL tracks,
    author names truncate behind five unlabeled icon buttons (ist-01), merge selection is hidden
    without validation feedback, and no side-by-side 3D version comparison exists.
(2) Exposed SPL/LDraw jargon and dead-end navigation: Three-Tier UVR exposes ct_*/ft_*/pt_*,
    MA*XOR, REQ/EXCL, and boolean expressions (! & | ->), non-UVR models hit a dead-end guard
    (cur-05), "+ Save as Preset" triggers an unexpected goBack() exit, and "150% Ghost" highlights
    active parts in green rather than rendering inactive options semi-transparently.
(3) Missing merge safety gates and UVR impact visibility: "Save" remains clickable despite
    unreviewed conflicts ("0 of 1 reviewed"), Undo/Redo is absent, an unguarded red Abort ("X")
    sits directly beside "Save", and although the backend validates Merge x UVR parity (EXP-1),
    ProductVersionMerge surfaces neither affected product configurations nor assembly-level
    semantics (showing raw part IDs such as "Parts: r1CoJA_b_", ist-04).
(4) Mobile portrait 3D occlusion: under <=70em, 3D previews vanish behind a separate #model tab
    (ist-04) and version thumbnails are hidden via display:none (<45em, cur-04).
(5) Severe smartphone landscape collapse: lacking orientation:landscape rules in VersionTree.css
    and ProductVersionMerge.css, stacked headers and toolbars consume nearly the entire 844x390
    viewport, leaving half a version row (ist-02) or a ~15 px slit with zero cards and zero 3D
    canvas (ist-05).
```

### Baustein B: Terminology & Safety Mapping Table for Version/UVR/Merge (EN)

| Sub-System | Observed Live CADdrive UI | Low-Threshold Hybrid Concept (`M1 + M2 + M3`) |
| :--- | :--- | :--- |
| **Version DAG & Branches** | `0.1.4`, anonymous HSL lines, 5 unlabeled icons (`ist-01`), no `Compare`, `confirm('Are you sure?')` | Named idea paths (`Main Line`, `Idea: HD Camera`), plain-language badges (`Product Family · 3 Variants`), persistent mini-previews, guided 2-state bar (`Compare` / `Merge`), dependency-aware delete guard |
| **UVR Variability** | `ct_*`/`ft_*`/`pt_*`, `MA·XOR`, `REQ`/`EXCL`, `! & | ->`, dead-end `cur-05`, `goBack()` on preset save, green `'150% Ghost'` | Ready-to-open variant cards (`cur-05` eliminated via guided wizard), plain rules (`Pick exactly 1`, `Requires`, `Excludes`), 1-click self-healing banner, true translucent ghost assemblies + 3D rule connectors |
| **3-Way Merge** | Unchecked `Save`, unguarded `X`, no `Undo`, `Parts: r1CoJA_b_` (`ist-04`), no UVR check | Assembly-grouped conflict cards, mandatory review gate before `Save`, `Undo`/`Redo`, guarded `Leave`, live `Variants Check (3/3 valid ✓)` (`Merge × UVR`), optional 3-step acceptance wizard |
| **Responsive 3D & Landscape** | `#model` tab switch (`<=70em`), `844×390` ~15 px collapse (`ist-02`, `ist-05`) | Persistent `35–42%` portrait 3D split; `0 px` header + 3-column landscape grid (`60 px` labeled thumb-rail \| `1fr` 3D \| `296 px` decision panel) |

### Baustein C: Design-Space Comparison Table for M1, M2, M3 & Hybrid (EN)

| Criterion | M1 (*Unified Split-Workbench*) | M2 (*Spatial 3D Diff & Resolver*) | M3 (*Guided Wizard & Matrix*) | Recommended Hybrid (`M1 + M2 + M3`) |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Target Persona** | Designers / Regular Authors | Reviewers & Spatial Engineers | Occasional Users & Formal Sign-off | **Adaptive across all 3 personas** |
| **3D Canvas Prominence** | Moderate–High (~55%) | **Highest (~70–80%)** | Moderate (~40–50% + table) | **High + dynamic `⇄` diff mode** |
| **Version & Variant Compare** | Guided 2-state selection dock | **Best (`⇄` 3D split-slider + swimlanes)** | Tabular A/B delta matrix | **M2 `⇄` slider + M1 selection dock** |
| **Merge Safety & Semantics** | **Assembly cards + UVR check + gate** | Direct 3D conflict popover | **3-step checklist + impact matrix** | **M1 workflow + M3 optional wizard** |
| **Landscape (`844×390`) Fit** | Requires rail adaptation | **Best (3-col grid, `0 px` header)** | Requires rail adaptation | **Adopted from M2** |
| **Incremental Migration** | **Low–Moderate effort** | High (WebGL split + 3D anchors) | Moderate (wizard wrapper) | **Phase 1: M1+M3; Phase 2: M2** |

---

## 3. Vorgeschlagene Composite Figures für das Paper

1. **Composite Figure 1 (*Empirical Live Bottlenecks Across Versioning, UVR, and Merging*):**
   - **(A)** `ist-01-versions-branch-diamond-desktop.png` — *Merge diamond with truncated author label before five unlabeled icon buttons.*
   - **(B)** `../ux-optimization/figures/current/cur-05-variants-guard-desktop.png` *(oder `cur-16-uvr-drone-features.png`)* — *Exposed `ct_*/ft_*/pt_*`, `MA·XOR`, `REQ/EXCL` / UVR dead-end.*
   - **(C)** `ist-04-merge-mobile-portrait.png` — *Hidden `#model` 3D view and raw `shortid` part list (`Parts: r1CoJA_b_`) at `390×844`.*
   - **(D)** `ist-05-merge-mobile-landscape.png` — *Severe `844×390` smartphone landscape collapse leaving zero merge cards and zero 3D canvas.*
2. **Composite Figure 2 (*Design-Space Exploration M1–M3 and Cross-Device Recovery*):**
   - **(A)** `M1-versions-desktop.png` — *Unified Split-Workbench with plain-language idea paths, search/filter pills, and persistent 3D stage.*
   - **(B)** `M2-versions-compare-desktop.png` *(oder `M2-variants-spatial-desktop.png`)* — *Horizontal swimlanes + interactive `⇄` 3D split-diff / spatial rule connectors.*
   - **(C)** `M3-merge-wizard-desktop.png` — *3-step guided merge wizard with A/B variant impact matrix and sign-off checklist.*
   - **(D)** `M2-merge-mobile-landscape.png` *(kombiniert mit `M1-merge-mobile-portrait.png`)* — *Recovered `844×390` 3-column landscape grid (`0 px` header) and `390×844` persistent 3D merge split.*

---

## 4. Strikte Fakten- & Abgrenzungsregeln für den Rewrite

- **Implementierter Produktivstand (verifiziert in `b7c86622` / `a83e1e1b`):**
  - SVG-DAG (`computeTree`), `/uvr-summaries`-Badges, deterministischer 5-Schritt-UVR-Solver, 3-Wege-Operations-Merge (`createMergePlan`), Auto-Rollback (`applyPlanTransition`), `Isolate 3D`, `Previews On`, `FPV Drone` & `Automation Cell` Demos, `EXP-1`–`EXP-6` Benchmarks.
- **Ausschließlich im evaluierten Soll-Konzept (`ux-version-merge/` & `ux-optimization/` — noch nicht produktiv implementiert):**
  - Benannte Ideenpfade ohne SemVer-Zwang, Klartext-Übersetzung von `ct_*/ft_*/pt_*/MA·XOR/REQ/EXCL`, `Compare` `⇄` 3D-Split-Diff, Selbstheilungs-Banner, echte halbtransparente Geister-Baugruppen mit 3D-Regelpfeilen, Baugruppen-Gruppierung im Merge, erzwungenes Review-Gate vor `Save`, `Undo`/`Redo` im Merge, `Live-Varianten-Prüfung` im Merge-UI, `verlassen`-Guard sowie das 3-Spalten-Landscape-Grid (`844×390`).
- **Keine produktiven Code-Edits:** Alle Entwürfe befinden sich ausschließlich in `manuscripts/2027-iced/`.
