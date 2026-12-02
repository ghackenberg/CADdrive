# 03 — Vollständiges responsives Layout-Konzept

## 1. HTML-Viewport, Safe-Area-Schutz & CSS-Grundlagen

Im Ist-Stand (`webpack.common.js:98-107`, `main.tsx:19-43`, `body.css:1-18`) fehlen ein eigenes HTML-Viewport-Meta-Tag sowie jede Berücksichtigung gerätespezifischer Bildschirmränder (`Notch`, `Dynamic Island`, `Home-Indicator`). Das Zielkonzept setzt folgende verbindliche Basisschicht voraus:

1. **Eigenes HTML-Template (`webpack.common.js` + `main.tsx`):**
   - Sprachattribut `<html lang="de">` (bzw. sprachkonsistente Umschaltung).
   - Verbindlicher Viewport-Meta-Eintrag: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`.
2. **Safe-Area-Insets auf allen Randelementen:**
   - Äußere Topbars, schwebende Status-Pills, Bottom-Docks/Sheets und Landscape-Rails berechnen ihre Abstände mit `env(safe-area-inset-top)`, `env(safe-area-inset-right)`, `env(safe-area-inset-bottom)` und `env(safe-area-inset-left)` (z. B. `padding-bottom: max(12px, env(safe-area-inset-bottom))`).
3. **Überlauf- & Box-Model-Hygiene:**
   - Alle Hauptcontainer verwenden `width: 100%; height: 100dvh;` statt `width: 100vw;` (`body.css`, `main.css`), um horizontale Scrollbar-Überläufe auf Desktop-Systemen auszuschließen.
   - Globale Formularfelder (`form.css`) erhalten `box-sizing: border-box;` sowie horizontale Scroll-Wrapper (`overflow-x: auto`) für breite Tabellen.
   - Modale Dialoge (insbesondere Save-/Merge-Bestätigungen) erhalten `max-height: calc(100dvh - 24px); overflow-y: auto;`, damit virtuelle Smartphone-Tastaturen keine Eingabefelder oder Absende-Buttons abschneiden.

---

## 2. Vereinheitlichtes 4-Klassen-Breakpoint-System

Im Ist-Frontend sind **12 inkonsistente Media-Queries** zwischen `100em` und `30em` (+ `max-height: 32em`) über die Stylesheets verstreut (`ProductView3D.css`, `main.css`, `ProductVersionEditor.css`, `VersionTree.css`, `ProductMilestone.css`, usw.), die zu gegenläufigen Breitensprüngen (`100em` → `70em` → `50em`) und ungeschützten Zwischenzuständen führen.

Das Zielkonzept ersetzt diese Fragmentierung durch ein **einheitliches 4-Stufen-System**:

| Geräteklasse | Media-Query / Bedingung | Navigations- & Bühnen-Architektur | Verifizierte Schutzregeln gegen Ist-Defekte |
| :--- | :--- | :--- | :--- |
| **1. Desktop** | `min-width: 1024px` (`64em`) | Schlanke **54–56 px Studio-Topbar** (`Zurück`, Modellname, Auto-Save-Pill, 3 Modus-Tabs `🧱 Bauen` / `🎛️ Varianten` / `🚦 Hält das?`, Undo/Redo, `📸 Stand merken`). Zentrierte **3D-Bühne (`>= 55 %` Fläche)** mit max. **1** Cockpit rechts (`320 px`) + schmaler Teile-Box links (`260–280 px`) *oder* überlagerungsfreiem 2-Zonen-Grid (`1fr / 400 px`) + kompaktem `74 px` Foto-Album-Dock unten. | **Spart ~125 px vertikale Höhe** gegenüber dem doppelten Ist-Header (`PageHeaderRoot` + `ProductHeader`). `ContextualSelectionBar` kann durch Grid/Slot-Breitenbudget zwischen `1025–1180 px` nicht mehr von Drawers überdeckt werden. Feste `48–64 px` Listen-Thumbnails verhindern riesige `150 px`-Karten wie in `cur-14`. |
| **2. Tablet** | `640px` bis `1023px` (Portrait & Landscape) | `54 px` Topbar. Maximal **1** seitliches Dock/Drawer gleichzeitig offen (unter `< 900 px` automatisches Einklappen des Gegenpanels) oder klarer 2-Zonen-Split. `ContextualSelectionBar` koppelt ihre vertikale Position dynamisch über CSS-Variable `--sheet-h`. | Behebt die `stage-half`-Überdeckung aus `ProductVersionEditor.css:1104-1107` auf flacheren Tablets (`< 565 px` Stage-Höhe). Alle Buttons `>= 48 px`, kein versteckter `:hover`-Zwang. |
| **3. Smartphone Portrait** | `max-width: 639px` & `orientation: portrait` | **Single-Row-Topbar (`50–54 px`):** Nur `←`, kompakte Modus-/Status-Anzeige und `📸 Merken` (sekundäre Texte/Auto-Save-Badge über responsive Klassen ausgeblendet — **0** kollidierende Taglines!). **Sichtbares Split-Layout:** Obere `44 %–50 %` dauerhaft Live-3D-Bühne mit schwebender Hinweis-Pill; untere `50 %–56 %` daumengerechtes Bottom-Sheet bzw. Story-Regal. | **Eliminiert `cur-02`**, **`cur-04`** (keine ausgeblendeten Vorschauen, kein blinder `#model`-Tab-Switch in `ProductVersion` / `ProductVersionVariant`), **`cur-10`** (keine abgeschnittene Toolbar, keine 5 gequetschten `58 px`-Tabs — max. `3` klare Tabs!). Jede Tap-Auswahl wirkt sofort sichtbar in 3D. |
| **4. Smartphone Landscape** | `max-height: 500px` & `orientation: landscape` | **Top-Header komplett ausgeblendet (`0 px` Höhenverlust!).** Dreispalten-Architektur: **Links vertikale Daumen-Rail (`52–64 px`)** mit Touch-Buttons inkl. Kurzwort (`Home`, `Bauen`, `Teile`, `Test`, `Stand`, `Save`) + **Mitte freie 3D-Bühne (`>= 55 %` Breite)** + **Rechts kompaktes Arbeits-Regal (`256–290 px`)** *oder* schmales Bottom-Karussell (`<= 80 px`). | **Behebt `cur-12` vollständig:** Kein `35 %`-Header-Verlust durch `header.page + header.view`, keine schwebende Toolbar über `editor-auth-banner`, keine Kollision zwischen `ContextualSelectionBar` und `editor-bottom-sheet`. Einheitliche Landscape-Regeln für **alle** Ansichten (Editor, Varianten, Vergleich, Merge). |

---

## 3. Touch-Ergonomie, Daumen-Zonen & Gesten-Arbitration

### 3.1 Touch-Mindestmaße & Label-Sichtbarkeit

- **Mindestgröße:** Sämtliche primären Aktionsflächen, Chips, Schließen-Buttons (inkl. `.editor-search-clear`, im Ist-Stand nur `~19 px`) und Tabs erfüllen mindestens **`44×44 px`**, im Haupt-Bedienbereich empfohlen **`46–48 px` Höhe** bei mindestens **`8 px` Zwischenraum** gegen Fehltaps.
- **Verbot reiner Hover-Tooltips:** Im Ist-Zustand blendet `ProductVersionEditor.css` ab `<= 64em` alle Textlabels der Toolbar aus (`editor-btn-label { display: none }`), während Farbnamen im `ColorSwatchPopover` (`ContextualSelectionBar.tsx`) nur im `title`-Attribut stehen. Im Zielkonzept gilt:
  - Primäre Werkzeuge behalten entweder ein **Icon + Kurzwort** (wie in der `64 px` Landscape-Rail von Variante A) oder erscheinen als **selbsterklärende Karte**.
  - Farb-Dots zeigen den Namen des aktiven Farbtons direkt in Textform bzw. per Tap-Auswahl-Legende.

### 3.2 Daumen-Zonen-Topologie

- **Smartphone Portrait (`390×844`):**
  - Obere Zone (`0–48 %`): Beobachtung & direkte 3D-Interaktion (Drehen, Tippen auf Druckpunkt/Stütze), frei von dichten Menüs.
  - Untere Zone (`48–100 %`): Sämtliche wiederkehrenden Wahlentscheidungen (Modus-Switch, Teile-Raster, Gewichtswahl, Baugruppen-Karten, `Wackel-Test`, `Stand-Karten`, CTAs) liegen ergonomisch in der unteren Daumen-Reichweite.
- **Smartphone Landscape (`844×390`):**
  - Linke Kante (`52–64 px` Rail): Daumen-Navigation zwischen `Home`, `Bauen`, `Teile`, `Test`, `Stand`, `Save` / `Undo`.
  - Rechte Zone (`256–290 px`) bzw. untere Rand-Insel: Daumen-Bedienung der Steine, Farben, Tagebuch-Karten oder Gewichte ohne Verdeckung des Zentrums.

### 3.3 Gesten-Arbitration auf der 3D-Bühne (`ModelView3D` + `PartPaletteDrawer`)

Die bestehende Pointer-Arbitration (`ModelView3D.tsx:683-715`, `PartPaletteDrawer.tsx:194-342`) wird klar getrennt und um kindgerechte Test-Gesten ergänzt:

1. **Freier Hintergrund + `1`-Finger-Ziehen:** 3D-Kamera drehen (`OrbitControls`, `orbit.enabled = true`).
2. **Beliebige Stelle + `2`-Finger-Pinch / Pan:** Sofortiges Zoomen/Schwenken; bricht laufenden Bauteil-Drag sauber ab (`multiTouch = true`).
3. **`1`-Finger-Tap auf Bauwerk:**
   - Im Modus **`🧱 Bauen`**: Stein markieren (öffnet kompakte Aktions-Pill) oder vorgewählten Paletten-Stein auf dem Raster absetzen (*Tap-to-Place*).
   - Im Modus **`🚦 Hält das?`**: Druck-Pfeil (`z. B. 2 kg`) gezielt auf diese Stelle testen oder markierte Geister-Stütze per 1-Tap direkt einsetzen (`✨ Tippen = Stütze bauen`).
4. **`1`-Finger-Hold (`160 ms`) oder Drag aus Palette:** Stein frei auf dem 3D-Raster platzieren mit gut sichtbarem `touch-drag-ghost` oberhalb der Fingerspitze (Verdeckungs-Offset für kleine Finger).
