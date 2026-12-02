# 01 — Unabhängige Ist-Analyse: Versions-/Branch-Ansicht, Variabilität (UVR) & Merging in CADdrive

> **Zweck & Einordnung:** Diese Analyse untersucht unabhängig vor der ICED-27-Paper-Neufassung (`CADDRIVE-ISET27-PAPER-REWRITE-1-P2`) den aktuellen Produktiv- und Codebasis-Stand (`editor-2`, Commit `a83e1e1b`) für die **Product-Versions-/Branch-Ansicht**, das **Variabilitäts-/Variantenmanagement (Three-Tier UVR)** und die **Merging-Ansicht** — mit Fokus auf niedrigschwellige UX für **Konstrukteure, Gelegenheitsnutzer und Reviewer ohne unnötigen Git-/PLM-Jargon**.
> *(Hinweis: Keine produktiven UI-Code-Edits in `packages/`, `src/`, `apps/`, `components/` durchgeführt.)*

---

## 1. Untersuchte Datenbasis & visuelle Belege

### 1.1 Code-Referenzen (`packages/frontend` & `packages/ldraw`)
- **Versions-/Branch-Ansicht:** `ProductVersion.tsx` (415 Z.), `functions/tree.ts` (68 Z.), `VersionTree.css` (303 Z.), `ProductVersion.css` (52 Z.), `Product.tsx`, `ProductVersionSetting.tsx` (404 Z.), `UvrVersionSlots.tsx` (76 Z.), `useProductUvrSummaries.ts` (87 Z.), `EditorSaveModal.tsx` (158 Z.)
- **Variabilitäts-/Variantenmanagement:** `ProductVersionVariant.tsx` (811 Z.), `ProductVersionVariant.css` (561 Z.), `UvrEditorPanel.tsx` (1000+ Z.), `ProductVersionEditorWithUvr.tsx` (248 Z.), `HistoryTreeDrawer.tsx` (218 Z.), `packages/ldraw/src/uvr.ts` (2048 Z.)
- **Merging-Ansicht:** `ProductVersionMerge.tsx` (1279 Z.), `ProductVersionMerge.css` (723 Z.), `packages/ldraw/src/merge.ts` (477 Z.)

### 1.2 Visuell geprüfte Ist-Screenshots (`read_file`)
**A) Bereits vorhandene & geprüfte Aufnahmen (`../ux-optimization/figures/current/` & `../figures/`):**
- `cur-03-versions-desktop.png` (`1440×900`, `Sample Bridge` `/versions`)
- `cur-04-versions-mobile-portrait.png` (`390×844`, `Sample Bridge` `/versions`)
- `cur-05-variants-guard-desktop.png` (`1440×900`, `Sample Bridge` `/variants` Sackgasse)
- `cur-06-merge-desktop.png` (`1440×900`, `Sample Bridge` `/merge` `All Steps 37`)
- `cur-13-editor-uvr-panel-desktop.png`, `cur-15-uvr-drone-configs.png`, `cur-16-uvr-drone-features.png`
- `../figures/fig3_ui.png` (Live E2E-Komposit `ICED27 Bench: FPV Drone 150%` & `Modular Automation Cell 150%`: Version DAG mit `150% UVR`/`100% UVR`, Merge-Konflikt `0.2.0` vs. `0.3.0`, red 3D `EXCL` Violation)

**B) Neu aufgenommene Live-Screenshots gegen `https://caddrive-prod.web.app` (`./figures/current/`):**

| Datei | Viewport | Zustand / Route | Empirischer Hauptbefund |
| :--- | :--- | :--- | :--- |
| `ist-01-versions-branch-diamond-desktop.png` | `1440×900` | `Sample Bridge` `/versions` (nach unten gescrollt) | Zeigt Merge-Diamond (`0.1.0` führt `0.0.2` + `0.0.1` zusammen); Autorname (`Dr. Georg Hackenbe...`) wird durch Fade-Overlay vor 5 stummen grauen Icon-Buttons abgeschnitten. |
| `ist-02-versions-mobile-landscape.png` | `844×390` | `Sample Bridge` `/versions` (Landscape) | **Massive Platzverschwendung:** Doppel-Header + `New version` + Footer lassen auf `844×390` nur eine angeschnittene halbe Versionszeile sichtbar; 3D-Modell fehlt völlig. |
| `ist-03-merge-conflicts-empty-desktop.png` | `1440×900` | `Sample Bridge` `/merge` (`Conflicts 0`) | Zeigt saubere Kompatibilitätsmeldung, aber weiterhin kryptische SemVer-Pills (`0.1.4`, `0.1.0`), `Save 37`, rotes `X` ohne Guard, und keine semantische Zusammenfassung was geändert wurde. |
| `ist-04-merge-mobile-portrait.png` | `390×844` | `Sample Bridge` `/merge` (`All Steps 37`) | 3D-Ansicht komplett hinter `Model view`-Tab versteckt; Step-Karten zeigen rohe IDs (`Parts: r1CoJA_b_`, `IBjMSwXNkC`, `jd4d4J3Tc`) und technisch-lineare Operationen ohne Baugruppen-Kontext. |
| `ist-05-merge-mobile-landscape.png` | `844×390` | `Sample Bridge` `/merge` (Landscape) | **Schwerer Landscape-Kollaps:** Keine `orientation: landscape`-Regeln in `ProductVersionMerge.css`; nach Header, Toolbar, Tabs und Summary-Bar bleibt nur ein ~15 px hoher Spalt — **0 Step-Karten und 0 3D sichtbar**. |

---

## 2. Detaillierte Ist-Analyse nach Teilbereichen

### 2.1 Product-Versions- / Version-Branch-Ansicht (`ProductVersion.tsx`, `tree.ts`, `VersionTree.css`, `UvrVersionSlots.tsx`)
1. **Starke technische Basis:** Nicht-linearer SVG-DAG (`computeTree`/`computeColor`, Bezier-Übergänge mit HSL-Farbverläufen, `ProductVersion.tsx:195-311`), kompakte `/uvr-summaries`-Badges (`549 B` Payload via `useProductUvrSummaries.ts`), nicht-destruktive Snapshots.
2. **Fehlender Version-zu-Version-Vergleich („Compare“):** Es gibt keine Vergleichs-/Diff-Funktion zwischen zwei Versionen oder Branches (`ProductVersion.tsx` kennt nur `/merge` für `ldraw-delta`, kein reines Review-Diff für Konstrukteure/Reviewer).
3. **Intransparentes Merge-Auswahlmodell (`ProductVersion.tsx:117-128, 166-170, 315-323`):**
   - Merge-Auswahl ist hinter einem unbeschrifteten `MergeIcon`-Button versteckt, der selektiert nur rot aufleuchtet (`VersionTree.css:206-209`).
   - Bei nicht-mergefähigen Modellen (`.stp`, `.FCStd`, reines `.mpd`/`.ldr` ohne `ldraw-delta`) verschwindet der Button kommentarlos (`isVersionMergeable`, `:42-44`).
   - Bei ungültiger Auswahl (z. B. nur 1 Version gewählt) bleibt der Header-Button `Merge versions` einfach unsichtbar, ohne dem Nutzer `mergeValidation`-Gründe anzuzeigen.
4. **Fehlende Suche, Filter & explizite Branch-Benennung:**
   - Keine Suche (Beschreibung, Autor, Nummer), kein Typ-/UVR-Filter (`150%`-Familien vs. `100%`-Derivate), keine benannten Ideenpfade/Branches — Branches existieren nur als anonyme HSL-Farbspuren (`tree.ts:3-23`).
   - Alle 5 Zeilen-Aktionen (`Merge`, `Edit settings`, `Edit model`, `Download`, `Variants`) sind unbeschriftete Icon-Buttons (`span.actions`, `ProductVersion.tsx:314-360`), die vor den Autornamen geklemmt werden (`ist-01`).
5. **Mobile & Landscape-Brüche (`VersionTree.css:263-303`, `ProductVersion.tsx:130-144`):**
   - Unter `max-width: 45em` wird **`div.model { display: none; }`** aktiv — alle Versions-Thumbnails verschwinden (`cur-04`), während gleichzeitig die 3D-Ansicht hinter den Footer-Tab `#model` verbannt wird.
   - Auf `844×390` Landscape (`ist-02`) existiert kein Landscape-Layout: Doppel-Header (`header.page` + `header.view`) plus Aktions-Header plus Footer fressen fast den gesamten Viewport.
6. **Unzureichender Löschschutz & SemVer/UVR-Jargon:**
   - `ProductVersionSetting.tsx:237-249` löscht per einfachem `confirm('Are you sure?')` ohne Warnung vor abhängigen Kind-Versionen oder abgeleiteten Varianten; `EditorSaveModal.tsx` erzwingt `Major / Minor / Patch` + Pflichtbeschreibung.
   - `UvrVersionSlots.tsx:29-56` zeigt für **alle** LDraw-Versionen (`isLDrawVersionType`) `<VariantsIcon/>` (`Open Variant Studio (UVR)`), was bei Nicht-UVR-Modellen direkt in die Sackgasse `"No Three-Tier UVR Structure Found"` führt (`cur-05`).

### 2.2 Variabilitäts- / Variantenmanagement (`ProductVersionVariant.tsx`, `UvrEditorPanel.tsx`, `ProductVersionEditorWithUvr.tsx`)
1. **Starke technische Basis:** Deterministischer 5-Schritt-Solver (`uvr.ts`), `100%` / `150% Ghost` / `150% All`-Umschalter (`ProductVersionVariant.tsx:460-482`), Live-Constraint-Validierung mit rotem 3D-Highlight (`:598-629`), `.ldr`/`.uvl`-Export & `Derive 100%` (`:485-524`).
2. **Starker SPL-/PLM-/Syntax-Jargon auf allen Ebenen:**
   - `ProductVersionVariant.tsx`: `No Three-Tier UVR Structure Found`, `Tier 1 · Configurations (ct_*)`, `Save ct_*`, `Tier 2 · Feature Selection (ft_*)`, `XOR [1..1]`, `OR [1..n]`, `Mandatory (mc)`, `Optional (oc)`, `Tier 3 · Derived Baukasten BOM` mit rohen `item.moduleId`-Codes (`pt_*`).
   - `UvrEditorPanel.tsx`: `Product Map (ct_*)`, `MA·XOR`, `MC`, `OC`, `REQ`, `EXCL`, `+ Attach pt_* module...`, `Global Constraints (ft_cst_*)`, `Expr: ft_c_a -> ft_c_b (! & | ->)`, `Baukasten (pt_*)`, `Create Empty pt_*`.
   - `ProductVersionEditorWithUvr.tsx:175, 206-220`: `150% Master`, `UVR`, `Tier 1/2/3: <id>`, `Wrap pt_*`.
3. **Sackgassen, Sprünge & irreführendes Feedback:**
   - **Sackgasse (`cur-05`):** Einstieg über `/variants` bei Nicht-UVR-Modellen blockiert statt aufzuklären oder direkt in ein geführtes Baugruppen-Setup überzuleiten.
   - **Unerwartetes `goBack()` (`ProductVersionVariant.tsx:372`):** `+ Save as Preset` speichert eine neue Version und wirft den Nutzer per `goBack()` aus dem Konfigurator.
   - **Irreführendes `'150% Ghost'` (`ProductVersionVariant.tsx:282-284`):** Markiert aktive Teile lediglich grün (`markedPaths`) statt inaktive 150%-Module halbtransparent auszublenden.
   - **Fehlende Auto-Korrektur & kein `A vs. B`-Variantenvergleich:** Bei Konflikten (`Constraint Violation`) muss der Nutzer selbst raten, welche Option gewechselt werden muss; ein direkter Vergleich zweier Varianten fehlt.
   - **Blindes Mobil-Konfigurieren (`<= 70em`, `:535-555`):** Hartes Umschalten zwischen `Variants view` und `#model` verhindert sofortiges 3D-Feedback beim Umschalten von Optionen; `< 45em` versteckt `.variant-option-parts` komplett; keine Landscape-Regeln.

### 2.3 Merging-Ansicht (`ProductVersionMerge.tsx`, `merge.ts`, `ProductVersionMerge.css`)
1. **Starke technische Basis:** Echter 3-Wege-Operations-Merge (`createMergePlan`, `merge.ts:196-303`) mit gemeinsamer LCA-Basis, automatischer Konflikterkennung auf Part-ID-Ebene (`operationsConflict`, `:183-194`), `Isolate 3D` / `Focus 3D`, Lazy-WebGL-Thumbnails (`Previews On`) und deterministischem Auto-Rollback bei ungültigen Replay-Übergängen (`applyPlanTransition`, `ProductVersionMerge.tsx:501-558`).
2. **Kritisches Review- & Datenverlust-Risiko:**
   - **Kein erzwungenes Review-Gate vor `Save` (`ProductVersionMerge.tsx:739-755`):** `Save` ist selbst bei ungeprüften Konflikten (`0 of 1 reviewed` wie in `fig3_ui.png` C) klickbar! `reviewedConflictIds` ist rein dekorativ.
   - **Kein `Undo`/`Redo` im Merge:** Entscheidet sich der Nutzer um, gibt es keine Schritt-zurück-Historie (nur Fehler-Rollback).
   - **Ungeschütztes rotes `X` (`Abort`, `:756-764`):** Verwirft die komplette Merge-Arbeit ohne Sicherheitsabfrage direkt neben `Save`.
3. **Low-Level-Operationslisten statt semantischer Änderungsverständlichkeit:**
   - `Base: 0 Branch edits: 37 Active: 37` und Einzel-Operationen (`+ Insert`, `+ Move`, `color change`) mit kryptischen `shortid`-Strings (`Parts: r1CoJA_b_`, `IBjMSwXNkC`, `tile-shared`, `:1022-1024, 1180-1182`).
   - Keine Gruppierung nach Baugruppen/Bauteiltyp, keine Angabe welches Branch-Ziel bzw. welche Auswirkung auf die **150%-Variantengültigkeit (`Merge × UVR`)** entsteht (obwohl das Backend das im Papier explizit beherrscht!).
   - `MOVE_INSIDE_VERSIONS = false` (`:71`) blockiert Schritt-Umordnung innerhalb derselben Version ohne Erklärung; in `Keep All`/`Disable All` fehlt eine klare Folgewarnung.
4. **Fehlender 3D-Vorher/Nachher-Vergleich & Landscape-Kollaps (`ist-04`, `ist-05`):**
   - 3D-Ansicht zeigt nur den kombinierten Zustand (optional mit rotem Highlight), aber keinen A-vs-B-Split oder Overlay-Vergleich.
   - Mobil (`<= 70em`) komplettes Verstecken der 3D-Bühne hinter `#model`; Smartphone Landscape (`844×390`, `ist-05`) kollabiert vollständig (0 Karten, 0 3D sichtbar).
