# 01 — Vollständige Ist-Bestandsaufnahme & Screenshot-Audit

## 1. Untersuchungsmethodik & Bezugsbasis

Die Bestandsaufnahme kombiniert eine **statische Codebase-Analyse** (`mode:read` in `C:\Users\P28500\Desktop\Repositories\CADdrive`, Stand Commit `05034dd4`) über die vier Teilbereiche Versionskontrolle (`SUB-VC`), Variantenmanagement/UVR (`SUB-VAR`), clientseitige FEM-Simulation (`SUB-SIM`) und Layout/Responsive (`SUB-LAYOUT`) mit einer **visuellen End-to-End-Inspektion von 16 Live-Screenshots** in headless Chromium (WebGL2/SwiftShader) über den lokalen SPA-Build (`packages/frontend/public`) gegen die öffentliche Produktdatenbank (`caddrive-prod`, Read-Only, Modell `Sample Bridge` `Iag-05iH4` inkl. Branches `nY4EvsMdZ` / `_acWVSrmqS` sowie integrierter `FPV Drone 150%`-Fallstudie).

Alle nachfolgenden Dateipfade, Zeilennummern, Symbole, CSS-Regeln und englischen/deutschen Originaltexte stammen direkt aus dem Quellcode und den gerenderten Screenshots.

---

## 2. Verzeichnis & visuelle Auswertung der 16 Ist-Screenshots

### 2.1 Übersichtstabelle (`cur-01` bis `cur-16`)

| Nr. | Datei | Viewport | Route / Zustand | Zentraler empirischer UX-Befund |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `cur-01-products-desktop.png` | `1440×900` | `/products` | Produktliste mit `New product [requires login]`, `Public/Private products` und Karte `Sample Bridge` (`7 versions`, `1 issue`, `1 milestone`); komplett englisch, ohne Einstiegs-Guide. |
| 2 | `cur-02-products-mobile-portrait.png` | `390×844` | `/products` | **Header-Kollision:** In `header.page` schneidet die Tagline `"Your collaborative..."` hart vor `"Sign up / in"` ab; keine adaptive Ausblendung. |
| 3 | `cur-03-versions-desktop.png` | `1440×900` | `/products/Iag-05iH4/versions` | HSL-DAG-Baum (`0.1.4`..`0.1.1`) mit 5 Icon-Aktionen pro Zeile und 3D-Ansicht rechts; kein Vorher/Nachher-Diff, rein technisches Layout. |
| 4 | `cur-04-versions-mobile-portrait.png` | `390×844` | `/products/Iag-05iH4/versions` | **Orientierungsverlust:** `10em`-Vorschaubilder unter `45em` ausgeblendet (`display: none`); 5 unbeschriftete Icon-Buttons; Tab `"Milestones"` rechts angeschnitten; 3D-Szene hinter Footer-Tab `Model view` versteckt. |
| 5 | `cur-05-variants-guard-desktop.png` | `1440×900` | `.../variants` (`Sample Bridge`) | **Sackgasse:** Variants-Icon erscheint bei jeder LDraw-Version und führt bei normalen Modellen zu `"No Three-Tier UVR Structure Found"` (`ct_*`, `ft_*`, `pt_*`). |
| 6 | `cur-06-merge-desktop.png` | `1440×900` | `.../merge` | Merge-Workbench mit `Save 37`, ungeschütztem rotem `X`, SemVer-Pills, `Base: 0 Branch edits: 37 Active: 37`, kryptischen `Parts: r1CoJA_b_` / `IBjMSwXNkC` und `+ Insert` / `Move`. |
| 7 | `cur-07-editor-desktop.png` | `1440×900` | `.../editor` | 3D-Editor-Grundansicht: Toolbar links (`Save`, rotes `X`, Undo/Redo, `Level 0`, 4 Raster-Buttons, Camera-Reset) & rechts (`Stabilität testen`, `UVR`, `History`, `Parts`) plus `Read-only preview`-Banner. |
| 8 | `cur-08-editor-sim-setup-desktop.png` | `1440×900` | `.../editor` (Tab `Stabilität`) | Simulations-Setup mit guten kindgerechten Ansätzen (`1. Wie stark zieht die Schwerkraft?`, `2. Was drückt von oben drauf?` mit `Nichts 0 g`..`Backstein 2 kg`, `3. Stein festhalten`, `Los geht's!`). |
| 9 | `cur-09-editor-sim-result-desktop.png` | `1440×900` | `.../editor` (FEM-Ergebnis) | **Visueller Hauptfehler der Simulation:** Ampel zeigt **Grün** (`"Super stabil! Dein Bauwerk hält bombenfest."`), der Standard-Farbmodus `Verformung` (`displacement`) färbt die Brücke wegen relativer `[min, max]`-Skalierung bei `"Max. 0.00 mm"` jedoch **knallrot**. |
| 10 | `cur-10-editor-mobile-portrait.png` | `390×844` | `.../editor` | Toolbar nach 4. Raster-Icon ohne Scroll-Indikator abgeschnitten (`Camera-Reset`, `Stabilität`, `UVR`, `History`, `Parts` unsichtbar); 3-zeiliger Read-only-Banner; 5 gestauchte Sheet-Tabs (`~58 px`). |
| 11 | `cur-11-editor-mobile-portrait-parts.png` | `390×844` | `.../editor` (`Parts`-Sheet) | Geöffnetes `Parts`-Bottom-Sheet (`Filter part ID...`, `All`/`Brick`/`Round`/`Flat`) schiebt die 3D-Brücke an den unteren Rand der Bühnenfläche. |
| 12 | `cur-12-editor-mobile-landscape.png` | `844×390` | `.../editor` (Landscape) | **Schwere Landscape-Kollision:** Doppel-Header (`header.page` + `header.view`) beansprucht ~35–45 % Höhe; schwebende Toolbar (`z-index: 18`) verdeckt `Read-only`-Banner; Bottom-Sheet unten rechts schneidet `Parts` ab; winziger 3D-Spalt. |
| 13 | `cur-13-editor-uvr-panel-desktop.png` | `1440×900` | `.../editor` (`Variants`-Drawer) | Abgeschnittener Tab `> History 34`, englischer Fach-Text (`Three-Tier UVR Variant Management`, `ct_*`, `ft_*`, `pt_*`, `Load FPV Drone 150% Case Study`, `Initialize 3-Tier UVR Scaffold`). |
| 14 | `cur-14-editor-both-drawers-1200.png` | `1200×800` | `.../editor` (beide Drawers) | Gleichzeitig offener History- & Parts-Drawer: Riesig hochskalierte `150×150`-Einzelschritt-Vorschauen links, rohe LDraw-Nummern (`3005`, `3004`, `3622`, ...) rechts, stark eingeengter 3D-Viewport. |
| 15 | `cur-15-uvr-drone-configs.png` | `1440×900` | `.../editor` (FPV Drone) | UVR-Konfigurationsliste (`1 · Configs 3`): `150% Master`-Dropdown, `Tier 1 · Product Map (ct_*)`, `ultralight`/`freestyle`/`long-range Valid`, `4 selected feature(s) · 6 Tier-3 module(s)`. |
| 16 | `cur-16-uvr-drone-features.png` | `1440×900` | `.../editor` (FPV Drone Features) | UVR-Feature-Baum (`2 · Features 15`): Kryptische Rollen-Badges (`MC`, `MA·XOR`, `C`), Modul-IDs (`pt_arm_sm`, `pt_cover_sm`, `pt_lipo_450mAh`) und Regel-Chips (`EXCL:2`, `REQ:1`) ohne Erklärung. |

---

### 2.2 Eingebettete Live-Screenshots nach Themenfeldern

#### A) Einstieg, Produktliste & Versionsbaum (`cur-01` bis `cur-04`)

| Desktop Produktliste (`cur-01`) | Mobile Portrait Produktliste (`cur-02`) |
| :---: | :---: |
| ![cur-01: Produktliste Desktop 1440x900](./figures/current/cur-01-products-desktop.png) | ![cur-02: Produktliste Mobile Portrait 390x844](./figures/current/cur-02-products-mobile-portrait.png) |
| *`cur-01` (`1440×900`):* Vollständig englische Startseite, großer Leerraum, fehlende kindgerechte Einführung. | *`cur-02` (`390×844`):* Header-Tagline kollidiert direkt vor `"Sign up / in"`. |

| Desktop Versionsbaum (`cur-03`) | Mobile Portrait Versionsbaum (`cur-04`) |
| :---: | :---: |
| ![cur-03: Versionsbaum Desktop 1440x900](./figures/current/cur-03-versions-desktop.png) | ![cur-04: Versionsbaum Mobile Portrait 390x844](./figures/current/cur-04-versions-mobile-portrait.png) |
| *`cur-03` (`1440×900`):* Technischer SemVer-DAG mit 5 unbeschrifteten Icon-Buttons pro Karte; kein Vorher/Nachher-Vergleich. | *`cur-04` (`390×844`):* Alle Versions-Thumbnails ausgeblendet; Tab `Milestones` rechts abgeschnitten; 3D-Ansicht im Tab `Model view` versteckt. |

#### B) Varianten-Sackgasse, Merge & Editor-Basis (`cur-05` bis `cur-07`)

| UVR-Sackgasse (`cur-05`) | Merge-Workbench (`cur-06`) | Editor-Basisansicht (`cur-07`) |
| :---: | :---: | :---: |
| ![cur-05: Variants Guard Sackgasse](./figures/current/cur-05-variants-guard-desktop.png) | ![cur-06: Merge-Ansicht Desktop](./figures/current/cur-06-merge-desktop.png) | ![cur-07: 3D-Editor Grundansicht](./figures/current/cur-07-editor-desktop.png) |
| *`cur-05` (`1440×900`):* Klick auf `<VariantsIcon/>` bei `Sample Bridge` führt in `"No Three-Tier UVR Structure Found"`. | *`cur-06` (`1440×900`):* Kryptische Part-IDs (`r1CoJA_b_`), Git-SemVer-Pills und ungeschütztes rotes `X` neben `Save`. | *`cur-07` (`1440×900`):* Überladene Toolbar mit Icon-Ketten, rotes `X` ohne Sicherheitsabfrage direkt neben `Save`. |

#### C) FEM-Simulation & Widerspruchsbefund (`cur-08` bis `cur-09`)

| Simulations-Setup (`cur-08`) | Simulations-Ergebnis mit Farbskala-Fehler (`cur-09`) |
| :---: | :---: |
| ![cur-08: FEM Simulations-Setup Desktop](./figures/current/cur-08-editor-sim-setup-desktop.png) | ![cur-09: FEM Ergebnis Grüne Ampel vs Rote Brücke](./figures/current/cur-09-editor-sim-result-desktop.png) |
| *`cur-08` (`1440×900`):* Gute kindgerechte Grundidee (`Normal`/`Schwer`, `Nichts`/`Apfel`/`Buch`/`Backstein`, `Los geht's!`). | *`cur-09` (`1440×900`):* **Kritischer Befund:** Grüne Ampel (*„Super stabil!“*), aber **knallrote Brücke** wegen relativer `[min, max]`-Skalierung im Default-Modus `Verformung` (`Max. 0.00 mm`). |

#### D) Smartphone Portrait & Landscape Kollisionen (`cur-10` bis `cur-12`)

| Mobile Portrait Editor (`cur-10`) | Mobile Portrait `Parts`-Sheet (`cur-11`) |
| :---: | :---: |
| ![cur-10: Editor Mobile Portrait 390x844](./figures/current/cur-10-editor-mobile-portrait.png) | ![cur-11: Editor Mobile Portrait Parts-Sheet](./figures/current/cur-11-editor-mobile-portrait-parts.png) |
| *`cur-10` (`390×844`):* Rechts abgeschnittene Toolbar ohne Scroll-Hinweis; 3-zeiliger Banner; 5 gequetschte Bottom-Sheet-Tabs (`~58 px`). | *`cur-11` (`390×844`):* Geöffnetes `Parts`-Sheet (`Filter part ID...`, rein englisch) drängt die 3D-Szene an den unteren Bühnenrand. |

![cur-12: Editor Mobile Landscape 844x390 Schwere Kollision](./figures/current/cur-12-editor-mobile-landscape.png)
*`cur-12` (`844×390` Smartphone Landscape):* **Schwerster Layout-Defekt im Ist-System.** Der doppelte Seiten-/Ansichts-Header frisst rund ein Drittel der Gesamthöhe; die absolut positionierte Toolbar (`z-index: 18`) überdeckt den `Read-only`-Banner; unten rechts schneidet das Bottom-Sheet die `Parts`-Suche und Tabs ab; für die 3D-Bühne verbleibt nur ein winziger Sehschlitz.

#### E) UVR-Authoring, Drawer-Crowding & LDraw-Nummern-Palette (`cur-13` bis `cur-16`)

| UVR-Onboarding im Drawer (`cur-13`) | Beide Drawers auf `1200×800` (`cur-14`) |
| :---: | :---: |
| ![cur-13: UVR Onboarding im Editor](./figures/current/cur-13-editor-uvr-panel-desktop.png) | ![cur-14: Beide Drawers auf 1200x800](./figures/current/cur-14-editor-both-drawers-1200.png) |
| *`cur-13` (`1440×900`):* Abgeschnittener Tab `> History 34`, SPL-Präfix-Erklärung (`ct_*`, `ft_*`, `pt_*`) auf Englisch. | *`cur-14` (`1200×800`):* Links übergroß dargestellte Einzeloperation-Thumbnails, rechts blinde LDraw-Nummern (`3005`, `3004`, `3622`, ...), mittig eingeengter 3D-Raum. |

| FPV Drone `1 · Configs` (`cur-15`) | FPV Drone `2 · Features` (`cur-16`) |
| :---: | :---: |
| ![cur-15: FPV Drone UVR Configs](./figures/current/cur-15-uvr-drone-configs.png) | ![cur-16: FPV Drone UVR Feature-Baum](./figures/current/cur-16-uvr-drone-features.png) |
| *`cur-15` (`1440×900`):* `Tier 1 · Product Map (ct_*)`, `150% Master`-Dropdown, technische Zähler (`4 selected feature(s) · 6 Tier-3 module(s)`). | *`cur-16` (`1440×900`):* Kryptische Badges (`MC`, `MA·XOR`, `C`), Modul-IDs (`pt_arm_sm`, `pt_lipo_450mAh`) und Regel-Chips (`EXCL:2`, `REQ:1`) ohne Legende. |

---

## 3. Tiefenanalyse der vier Kernbereiche (Code-Referenzen)

### 3.1 Bereich A: Versionskontrolle (`SUB-VC`)

**Untersuchte Kernkomponenten:** `Product.tsx`, `ProductVersion.tsx`, `tree.ts`, `VersionTree.css`, `ProductVersionEditor.tsx`, `EditorToolbar.tsx`, `EditorSaveModal.tsx`, `HistoryTreeDrawer.tsx`, `useEditorOperations.ts`, `ProductVersionMerge.tsx`, `ProductVersionSetting.tsx`, `packages/ldraw/src/merge.ts`, `packages/ldraw/src/operation.ts`.

**Positives Ist-Fundament:**
- **Nicht-destruktives Snapshot-Modell (`ProductVersionEditor.tsx:2317-2352`):** Jeder Save ruft `VersionClient.addVersion` auf und erzeugt ein neues Kind mit `baseVersionIds`. Ältere Stände bleiben erhalten; das Öffnen älterer Versionen ermöglicht implizites Branching.
- **Granulare LDraw-Operationen (`operation.ts:19-763`, `useEditorOperations.ts:482-560`):** `insert`, `select`, `move`, `rotate`, `delete`, `color change`; `SelectOperation` wird beim Undo/Redo automatisch gebündelt übersprungen; `HistoryTreeDrawer.tsx` bietet Lazy-150×150-Thumbnails (`IntersectionObserver` / Replay-Pipeline) und `jumpToOperation`.
- **Replay-Absicherung im Merge (`ProductVersionMerge.tsx:501-558`):** `applyPlanTransition` rechnet jede Schrittänderung durch und rollt ungültige Sequenzen automatisch zurück.

**Kritische Mängel & Datenverlust-Risiken:**
1. **Akuter Datenverlust bei Abbruch (`Abort`):** Weder `EditorToolbar` (`onAbort={() => void goBack()}`, `ProductVersionEditor.tsx:2499-2501`) noch `ProductVersionMerge` (`ProductVersionMerge.tsx:761`) öffnen bei ungesicherten Änderungen eine Warnung oder setzen `beforeunload`. Ein Fehlklick auf das rote `X` neben dem grünen `Save` verwirft alles sofort (`cur-06`, `cur-07`, `cur-10`).
2. **Unwiederbringlicher Verlust nach Undo / Time-Travel + Edit:** In `useEditorOperations.ts:456-458` schneidet `addOperations` bei `currentIdx < currentOps.length - 1` alle nachfolgenden Operationen hart ab (`currentOps.slice(0, currentIdx + 1)`). Ein neugieriger Klick auf einen früheren Zustand im `HistoryTreeDrawer` gefolgt von einem Stein-Edit löscht selbst Operationen der geladenen Basisversion aus dem Delta.
3. **Pflicht-Release-Formular statt 1-Klick-Schnappschuss (`EditorSaveModal.tsx:73-157`):** Erzwingt bei jedem Speichern `Description` (`required={true}`), `Major / Minor / Patch`-Radiobuttons und `Base: v...`. Kein Hintergrund-Auto-Save.
4. **Technischer Jargon & `shortid`-Strings:** `Major`, `Minor`, `Patch`, `Base ancestor (locked)`, `New model branch`, `insert`/`move`/`rotate`/`delete`/`color change`, `Only versions created with the 3D editor (ldraw-delta) can be merged` (`merge.ts:95`) sowie `Parts: r1CoJA_b_` (`ProductVersionMerge.tsx:1023, 1181`, `cur-06`).
5. **Ungeschütztes Löschen & fehlendes Merge-Review-Gate:**
   - `ProductVersionSetting.tsx:226, 237-249` löscht Versionen per `confirm('Are you sure?')` ohne Folgenwarnung; ein Datei-Update setzt `delta: null as Blob`.
   - `createMergePlan` (`merge.ts:281-287`) aktiviert per `isPrimaryChoice` automatisch Zweig 1; `Save` (`ProductVersionMerge.tsx:744`) prüft **nicht**, ob `reviewedConflictIds.length === conflicts.length`. Im Merge fehlen `Undo`/`Redo`.
6. **Kein Versions-Diff & Orientierungsbrüche:** Kein Vorher/Nachher-Vergleich in `ProductVersion.tsx`; `<45em` blendet `VersionTree.css:293-295` alle Vorschaubilder aus (`cur-04`); `HistoryTreeDrawer.tsx:175-183, 209-216` rendert Versions-Trenner (`Version: ...`, `New Operations`) **unter** statt **über** dem Block; `ProductVersionEditor.tsx:2079-2085` ignoriert `event.metaKey` (`Cmd+Z` auf macOS).

---

### 3.2 Bereich B: Variantenmanagement, UVR & Compare (`SUB-VAR`)

**Untersuchte Kernkomponenten:** `packages/ldraw/src/uvr.ts`, `UvrVersionSlots.tsx`, `useProductUvrSummaries.ts`, `ProductVersionVariant.tsx`, `ProductVersionEditorWithUvr.tsx`, `UvrEditorPanel.tsx`, `PartPaletteDrawer.tsx`, `partThumbnails.ts`, `ContextualSelectionBar.tsx`, `partClone.ts`.

**Architektur im Ist-Zustand:**
- Produktlinienlogik wird direkt über Submodel-Präfixe in LDraw-MPDs kodiert (`uvr.ts:12-353`): Tier 1 `ct_[Name] ([Features])`, Tier 2 `ft_[m|o][a|c][_xor|_or]_[Desc]` + lokale `(REQ:/EXCL:)` + globale `ft_cst_[Name]([Expr])` mit `! & | ->`, Tier 3 `pt_[Desc]`; inklusive 5-Schritt-Solver (`parseUvrModel`, `validateUvrSelection`, `deriveUvrVariant`, BOM-Aggregation, `exportUvrToUvl`).

**Kritische Mängel & Hürden für Kinder:**
1. **Kein Varianten- oder Versions-Vergleich („Compare“):** Repo-weiter `git grep -i compare` belegt, dass keine Compare-Ansicht existiert (kein 3D-Side-by-Side/Split-Diff, keine Feature-/Stücklisten-Differenz).
2. **Hochakademischer SPL-Jargon & Mischsprache:** `Three-Tier UVR`, `150% UVR`, `100% UVR`, `150% Master`, `150% Ghost`, `Derive 100%`, `Universal Variability Language (.uvl)`, `XOR [1..1]`, `OR [1..n]`, `Mandatory (mc)`, `Optional (oc)`, `Group Child`, `Concrete (c)`, `Abstract (a)`, `MA·XOR`, `MC`, `OC`, `C`, `REQ`, `EXCL`, `Expr: ft_c_a -> ft_c_b (! & | ->)` sowie `pt_arm_sm` (`cur-15`, `cur-16`). Bis auf das einzelne Wort `Baukasten` komplett englisch.
3. **Sackgasse im Versionsbaum (`cur-05`):** `UvrVersionSlots.tsx:49-68` zeigt `<VariantsIcon/>` für **jede** LDraw-Version — auch Modelle ohne UVR (`Sample Bridge`), was unweigerlich zur Fehlerkarte `"No Three-Tier UVR Structure Found"` führt.
4. **Doppelte Bedeutung & tiefe Verschachtelung:** `<VariantsIcon/>` im Baum öffnet den Konfigurator (`/variants`), während `'UVR'` bzw. Tab `'Variants'` im Editor das komplexe 3-Tab-Authoring (`UvrEditorPanel`, 12–16 Interaktionen über Drawer, Sub-Tabs, Dropdowns, Inline-Formulare und `EditorSaveModal`) öffnet.
5. **Blinde Teile-Palette & unsichtbare Farbnamen (`PartPaletteDrawer.tsx`, `ContextualSelectionBar.tsx`):** `DEFAULT_PART_BLOCKS` listet nur rohe LDraw-Nummern (`3005`, `3004`, `3622`, `3062b`, `3070a`, `cur-14`) mit `Filter part ID...`; `ColorSwatchPopover` zeigt Farbnamen nur per Mouseover (`title={matName}`), auf Touch-Geräten gar nicht.
6. **Blindes Mobil-Konfigurieren (`<= 70em`):** `ProductVersionVariant.tsx:440` schaltet per `!hash` hart zwischen `Variants view` und `Model view` um — Kinder sehen auf Mobilgeräten beim Tippen keine 3D-Änderung.
7. **Irreführendes Verhalten & fehlender Löschschutz:** `'150% Ghost'` (`ProductVersionVariant.tsx:219-221, 282-284`) setzt nur grüne `markedPaths` statt halbtransparenter Geister-Teile; `'Save as Preset'` speichert per `VersionClient.addVersion` eine komplette neue Produktversion und verlässt via `goBack()` die Ansicht; Löschen von Presets (`handleDeleteConfig`) oder globalen Regeln (`UvrEditorPanel.tsx:891`) passiert sofort ohne Bestätigung.

---

### 3.3 Bereich C: Simulation & 3D-Visualisierung (`SUB-SIM`)

**Untersuchte Kernkomponenten:** `SimulationPanel.tsx`, `useFemSimulation.ts`, `femOverlay.ts`, `ModelView3D.tsx`, `packages/frontend/src/scripts/femWorker.ts`, `packages/worker/src/fem.ts`, `packages/fem/` (`types.ts`, `mesher.ts`, `solver.ts`, `postprocess.ts`, `catalog.ts`).

**Positives Ist-Fundament:**
- Rein clientseitiger WebWorker (`HEXA8`-Voxel-Meshing + Block-Jacobi-PCG) mit deutschen Phasenmeldungen (`Steine werden vorbereitet...`, `Wir testen, ob alles hält...`).
- Kindgerechte Basis-Metaphern in `SimulationPanel.tsx`: Schwerkraft-Karten (`Normal`, `Schwer`, `Super-Schwer`), Alltagsgewichte (`Nichts 0 g`, `Apfel 100 g`, `Buch 500 g`, `Backstein 2 kg`), Ampel mit bis zu 3 Bau-Tipps (`buildKidFriendlyFeedback`), statische `Biege-Lupe` (`0–50×`, Default `20×`), Geister-Ansicht (`opacity: 0.1`), 3D-Noppen-Marker (`> 5.0 N`) und klick-durchlässiges `NOOP_RAYCAST`.

**Kritische Mängel:**
1. **Widersprüchliche Farbskala (`cur-09`):** `femOverlay.ts:46, 924-925, 999-1015` nutzt `displacement` (`Verformung`) als Default und normalisiert via `normalizeScalarField` relativ auf `[min, max]`. Dadurch färbt sich eine laut grüner Ampel bombenfeste Brücke (`Max. 0.00 mm`) im 3D-Bild **knallrot**.
2. **Verbliebene Ingenieurs-Begriffe:** `0 MPa` / `Max. X.X MPa`, `Von-Mises-Spannung` (elektrische Verwechslungsgefahr bei `Spannung`), `Max. 0.00 mm` neben der `20×`-Lupe, `Kantenlinien zeigen Steine & Knicke` sowie `40×` / `200×` ohne konkrete Analogie.
3. **Keine Wackel-Animation:** Nur statische Lupe, kein Play/Pause-Loop zur dynamischen Verdeutlichung der Durchbiegung.
4. **Blinde Steinliste beim „Stein festhalten“ (`SimulationPanel.tsx:488-509`):** Gleiche Teile heißen `Stein 4×2 #1`, `Stein 4×2 #2`; erst beim Klick (der sofort fixiert/entfixiert!) wird `onSelectPartById` aufgerufen — Vorher-Anleuchten in 3D fehlt.
5. **Ergebnisverlust bei Bau-Edits & starre Lastannahmen:** `useFemSimulation.ts:618-637` löscht Simulation und Overlay bei jeder Strukturänderung; `selectTopLoadTargetPartIds` (`useFemSimulation.ts:348-403`) belastet automatisch nur das oberste `3.2 mm`-Band ohne Wählbarkeit durch das Kind; `autoSupportBottom: true` klebt die unterste Steinschicht fix am Boden (`ux = uy = uz = 0`).

---

### 3.4 Bereich D: Layout, Navigation, Breakpoints & Mobile/Touch (`SUB-LAYOUT`)

**Untersuchte Kernkomponenten:** `webpack.common.js`, `main.tsx`, `Root.tsx`, `body.css`, `header.css`, `main.css`, `footer.css`, `form.css`, `table.css`, `button.css`, `ProductList.css`, `VersionTree.css`, `ProductVersionEditor.css`, `ProductVersionMerge.css`, `ProductVersionVariant.css`, `ModelView3D.tsx`, `PartPaletteDrawer.tsx`.

**Befunde nach Geräteklassen:**
1. **Übergreifend:** Kein `<meta name="viewport" content="..., viewport-fit=cover">` (`webpack.common.js:98-107`, `main.tsx:19-43`), kein `env(safe-area-inset-*)`, horizontale Überlaufgefahr durch `width: 100vw` in `body.css` / `main.css`, 12 inkonsistente Breakpoints (`100em` bis `30em` + `max-height: 32em`).
2. **Desktop (`> 64em`, besonders `1025px–1280px`):** Offene Drawers links (`clamp(25.5rem, 28.5vw, 28rem)`) + rechts (`18.5rem`) = `704–744 px` überlagern zwischen `1025–1180 px` (`z-index: 16`) die mittige `ContextualSelectionBar` (`z-index: 15`) und verengen die 3D-Bühne; in `cur-14` bläht sich der History-Thumbnail unnötig auf.
3. **Tablet (`48em–64em`):** Bei `stage-half` (`height: 44%; min-height: 15.5rem`) überdeckt das Sheet auf flacheren Viewports (`< 565 px` Stage-Höhe) die starr positionierte `ContextualSelectionBar` (`bottom: calc(44% + 0.55rem)`).
4. **Smartphone Portrait (`<= 48em`, `390×844`):**
   - `header.page` (`width: calc(100vw - 6em)`) lässt die Tagline vor `Sign up / in` hart abreißen (`cur-02`); `header.view` schneidet Tabs ab (`Milestones`, `cur-04`).
   - Unter `<= 64em` verschwinden alle Toolbar-Labels (`editor-btn-label { display: none }`) ohne Touch-Tooltip.
   - Unter `<= 48em` schneidet `editor-toolbar` (`overflow-x: auto; scrollbar-width: none`) nach dem 4. Raster-Icon alle Werkzeuge (`Reset Camera`, `Stabilität`, `UVR`, `History`, `Parts`) ohne Indikator ab (`cur-10`, `cur-11`).
   - `editor-bottom-sheet` staucht 5 Tabs (`~58 px`, `0.67rem`); `.editor-search-clear` bleibt `~19 px` groß; `.editor-save-backdrop` hat kein `overflow-y: auto` (Tastatur-Abschnitt); `form.css` fehlt `box-sizing: border-box`.
5. **Smartphone Landscape (`max-height: 32em and orientation: landscape`, `844×390`, `cur-12`):**
   - Doppel-Header bleibt sichtbar (`~125–130 px` ≈ `33–35 %` Höhe).
   - Schwebende `.editor-toolbar` (`position: absolute; top: 0.45rem; z-index: 18`) überdeckt den `.editor-auth-banner` (`z-index: 16`).
   - `editor-bottom-sheet` (`min(21rem, 48vw)`) und `ContextualSelectionBar` (`max-width: calc(100% - 14rem)`) kollidieren bzw. schneiden `Parts` ab; `Merge` und `Variant` besitzen überhaupt keine Landscape-Regeln.
