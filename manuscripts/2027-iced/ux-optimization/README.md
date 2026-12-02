# CADdrive UI-/UX-Optimierungsprozess für kindgerechte, responsive Nutzung (ICED 27 Begleitdokumentation)

Dieses Verzeichnis dokumentiert vollständig den UI-/UX-Analyse-, Konzept- und Prototyping-Prozess aus **`CADDRIVE-KIDS-UX-AUDIT-1`** (inklusive `-P2`) im Paper-Ordner für **ICED 27** (`manuscripts/2027-iced/`). Alle erhobenen Ist-Screenshots, Code-Analysen, Übersetzungsregeln, responsiven Breakpoint-Spezifikationen sowie die drei visuell geprüften Mockup-Varianten (**A**, **B**, **C**) liegen hier konsolidiert vor, sodass Abbildungen, Tabellen und Architekturargumente direkt in [`../main.docx`](../main.docx) einfließen können.

> **Status & Freigabe-Gate:** Diese Dokumentation beschreibt den **Ist-Zustand** (Codebasis Commit `05034dd4` + Live-Screenshots gegen `caddrive-prod` Read-Only) sowie das **freizugebende Zielkonzept**. Es wurden **noch keine produktiven UI-Code-Änderungen** in `packages/frontend` vorgenommen.

---

## Inhaltsverzeichnis

| Datei | Inhalt & Zweck | Direkter Paper-Nutzen (`ICED 27`) |
| :--- | :--- | :--- |
| [`01-ist-audit-und-screenshots.md`](./01-ist-audit-und-screenshots.md) | Vollständiges Ist-Audit über 4 Kernbereiche (`SUB-VC`, `SUB-VAR`, `SUB-SIM`, `SUB-LAYOUT`) mit **allen 16 eingebetteten Live-Screenshots** (`cur-01` bis `cur-16`) und exakten Code-Referenzen. | Empirische Problembelege (u. a. `cur-09` Ampel-vs-Farbskala-Fehler, `cur-12` Landscape-Kollision, `cur-05` UVR-Sackgasse, `cur-16` SPL-Jargon). |
| [`02-kindgerechtes-ux-konzept.md`](./02-kindgerechtes-ux-konzept.md) | Zielgruppengerechtes UX-Konzept (ca. 8–14 Jahre), 4 Leitprinzipien, neue Metaphern & 1-Klick-Flows, Zero-Data-Loss-Schutz, selbstheilende Constraints & **17-zeilige Übersetzungstabelle „Alt → Neu“**. | Konzeptionelle Behebung der in Section 4.4 von [`../main.pdf`](../main.pdf) benannten UX-Lücken. |
| [`03-responsives-layout-konzept.md`](./03-responsives-layout-konzept.md) | HTML-/Viewport-Grundlagen (`viewport-fit=cover`, `env(safe-area-inset-*)`), vereinheitlichtes **4-Klassen-Breakpoint-System** (Desktop, Tablet, Portrait, Landscape), Touch-Targets `>= 44 px`, Daumen-Zone & Gesten-Arbitration. | Ablösung der 12 inkonsistenten Queries (`100em`–`30em`) & Beseitigung der Smartphone-Landscape-Kollision (`cur-12`). |
| [`04-mockup-evaluation-und-hybrid.md`](./04-mockup-evaluation-und-hybrid.md) | Evaluation aller 3 Prototypen (**A: Baustein-Studio**, **B: Floating-Dock**, **C: Story-Karten & Live-Vergleich**) mit **allen 9 gerasterten Mockup-PNGs**, visuellen Wirkungen, `STEP-2`-Prüf-Iteration, **9-Kriterien-Matrix** & **Hybrid-Synthese (`A + B + C`)**. | Design-Space-Exploration-Sektion, Vergleichstabelle & Figure-Vorlagen für Desktop, `390×844` Portrait und `844×390` Landscape. |
| [`05-iced27-paper-bausteine.md`](./05-iced27-paper-bausteine.md) | Direkte Anschlussstellen zu [`../main.docx`](../main.docx) / [`../main.pdf`](../main.pdf) (Sections 2.4, 4.3, 4.4, Table 2, 5.4, 6), englische Paper-Bausteine, Figure-Captions & saubere Trennung zwischen implementiertem Ist-Stand und geplantem Soll-Design. | Copy-ready Bausteine für die Weiterarbeit am ICED-27-Manuskript. |

---

## Verzeichnisstruktur der Artefakte

- [`./figures/current/`](./figures/current/) — **16 Ist-Screenshots** (`cur-01-products-desktop.png` bis `cur-16-uvr-drone-features.png`), aufgenommen mit headless Chromium (WebGL2/SwiftShader) auf `1440×900`, `1200×800`, `390×844` und `844×390`.
- [`./figures/mockups/`](./figures/mockups/) — **9 gerasterte Mockup-PNGs** (`var{A,B,C}-{desktop,mobile-portrait,mobile-landscape}.png`) nach vollständiger Überlappungs- und Clipping-Prüfung (`STEP-2`).
- [`./mockups/`](./mockups/) — **3 eigenständige interaktive HTML/CSS/SVG-Prototypen** ([`varA.html`](./mockups/varA.html), [`varB.html`](./mockups/varB.html), [`varC.html`](./mockups/varC.html)) als reproduzierbare Referenzquelle der Mockup-Renderings.

---

## Management-Summary der Kernergebnisse

1. **Vier empirisch belegte Hauptdefizit-Felder im Ist-Stand (`05034dd4`):**
   - **Versionskontrolle (`SUB-VC`):** Akutes Datenverlust-Risiko beim kommentarlosen roten `X` (`Abort` ohne `confirm`/`beforeunload`) und bei `ops.slice(0, currentIdx + 1)` nach Time-Travel; Pflicht-Release-Modal (`Major`/`Minor`/`Patch`); fehlender Vorher/Nachher-Diff; Git-/SemVer-Jargon & kryptische `shortid`-Listen (`Parts: r1CoJA_b_`); fehlendes Review-Gate im Merge.
   - **Variantenmanagement (`SUB-VAR`):** Akademischer SPL-Jargon (`Three-Tier UVR`, `150%/100%`, `XOR [1..1]`, `MA·XOR`, `REQ`/`EXCL`, `.uvl`, `ct_*`/`ft_*`/`pt_*`), Sackgasse bei normalen Modellen (`cur-05`), blinde LDraw-Nummern in der Teile-Palette (`3005`, `3004`, `3622`), kein Varianten-/Versions-Compare (`A vs. B`), fehlendes Live-3D-Feedback unter `<= 70em` (`#model`-Tab-Wechsel) und fehlender Löschschutz.
   - **FEM-Simulation (`SUB-SIM`):** Obwohl `SimulationPanel.tsx` bereits kindgerechte Elemente (Ampel, Apfel/Buch/Backstein, Biege-Lupe) enthält, führt der Standard-Farbmodus `Verformung` (`displacement`) durch relative `[min, max]`-Normalisierung zum **visuellen Hauptfehler (`cur-09`)**: Eine laut grüner Ampel bombenfeste Brücke (`Max. 0.00 mm`) leuchtet im 3D-Raum **knallrot**. Hinzu kommen verbliebene Fachbegriffe (`MPa`, `Von-Mises-Spannung`), fehlende Animation, blinde Steinliste (`Stein 4×2 #1`) und Verlust der Testergebnisse bei jedem Bau-Edit.
   - **Layout & Mobile/Touch (`SUB-LAYOUT`):** Fehlendes `<meta name="viewport" content="..., viewport-fit=cover">` und fehlende `env(safe-area-inset-*)`; 12 inkonsistente Breakpoints (`100em`..`30em`); ausgeblendete Toolbar-Labels ab `<= 64em`; auf `390×844` kollidierende Header-Tagline (`cur-02`), abgeschnittene Toolbar & gequetschte 5 Sheet-Tabs (`cur-10`); sowie schwere **Smartphone-Landscape-Kollision (`844×390`, `cur-12`)** zwischen Doppel-Header (~35 % Höhe), schwebender Toolbar über Read-only-Banner und abgeschnittenem Bottom-Sheet.
2. **Empfohlene Zielarchitektur (Hybrid-Synthese `A + B + C`):**
   - **Grundgerüst aus Variante A (*Baustein-Studio*):** Klare `54–56 px` Topbar mit 3 selbsterklärenden Modi (`Bauen`, `Varianten`, `Hält das?`), Auto-Save-Status, `Stand merken`, beschrifteter `56–64 px` Links-Rail im Smartphone Landscape sowie vollständigem Simulations-Cockpit (`Ampel-Ansicht` als Default, `Wackel-Test`, 3D-Stütz-Vorschau, `Mit Änderung neu testen`).
   - **Bühnen-Leichtigkeit aus Variante B (*Floating-Dock*):** Schwebende Status-/Hinweis-Pill über maximal freier 3D-Szene + kompaktes Preset-Karussell und selbstheilende Klartext-Hinweise im Daumenbereich.
   - **Grid-Sicherheit & Live-Vergleich aus Variante C (*Story-Karten & Compare*):** Überlagerungsfreies CSS-Grid auf schmalen Bildschirmen (`48 % / 52 %` Portrait, 3-Spalten-Grid im Landscape ohne blinden `#model`-Wechsel) sowie **interaktiver 3D-Split-Slider (`⇄`)** + Story-Karten für Versions-Vergleich, Varianten-`A vs. B` und kindgerechtes „Ideen verbinden“.
