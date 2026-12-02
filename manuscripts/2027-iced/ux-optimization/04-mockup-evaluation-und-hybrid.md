# 04 — Mockup-Evaluation (Varianten A, B, C) & Hybrid-Empfehlung

## 1. Prototyping-Methodik & visuelle Prüf-Iteration (`STEP-2`)

Zur systematischen Exploration des Design-Raums wurden drei interaktive, responsive HTML/CSS/SVG-Prototypen erstellt ([`varA.html`](./mockups/varA.html), [`varB.html`](./mockups/varB.html), [`varC.html`](./mockups/varC.html)) und in headless Chromium über alle drei kritischen Ziel-Viewports gerastert:
- **Desktop:** `1440×900`
- **Smartphone Portrait:** `390×844`
- **Smartphone Landscape:** `844×390`

Alle 9 gerasterten PNGs wurden direkt visuell auf Lesbarkeit, Kontrast, Touch-Flächen, Textabschnitte, Überlappungen und Verständlichkeit für 8–14-Jährige geprüft.

> **Wichtige empirische Erkenntnis aus der Prüf-Iteration (`STEP-2`):**
> Beim ersten Render-Durchlauf auf **`390×844` Smartphone Portrait** traten genau die typischen Real-World-Engpässe auf, die in statischen Breitenberechnungen leicht übersehen werden:
> 1. Überlauf einer zu breiten Topbar in `varA`,
> 2. gegenseitige Überlappung zweier schwebender Top-Pills in `varB`,
> 3. ungewollter Zeilenumbruch in der schmalen Topbar von `varC`, sowie
> 4. leichtes Abschneiden des untersten grünen CTA-Buttons (`Als eigenes Modell speichern`) im anfänglich `43 %` hohen Bottom-Sheet von `varA`.
>
> Durch gezielte Responsive-Nachbesserung (Ausblenden sekundärer Labels unter `639 px`, strikte `max-width`-Begrenzung schwebender Top-Pills, `inline-flex`-Ausrichtung und Erhöhung der Sheet-Höhe auf `54 %`) sowie vollständigen Re-Render wurden **alle 9 PNGs überlappungs- und clippingfrei** verifiziert. Dies liefert den direkten empirischen Beleg, warum für die spätere Produktiv-Umsetzung automatisierte `390×844`- und `844×390`-Visual-Checks erforderlich sind.

---

## 2. Auswertung der drei Varianten inklusive aller 9 Mockup-PNGs

### 2.1 Variante A: „Baustein-Studio“ (`varA`)

- **Leitidee:** Strukturierte `56 px`-Studio-Kopfzeile mit 3 farbigen Modus-Tabs (`🧱 Bauen`, `🎛️ Varianten`, `🚦 Hält das?`), Auto-Save-Pill (`✓ Automatisch gesichert`), seitlichen Cockpits (links `Bausteine` mit Klarnamen + Farb-Dots, rechts `Stabilitätstest` mit `Ampel-Ansicht`, `Bau-Tipp` + `✨ Vorschlag in 3D zeigen`, `1. Was drückt auf die Brücke?`, `2. Bewegung ansehen` mit `▶ Wackel-Test` + `Lupe: 10×`, `🔄 Mit Änderung neu testen`) sowie Foto-Zeitreise-Dock unten (`📷 Bau-Schritte`, `🌿 Neue Idee abzweigen`, `⚖️ Vergleichen`).

| Desktop (`1440×900`) — `varA-desktop.png` |
| :---: |
| ![Variante A Desktop 1440x900](./figures/mockups/varA-desktop.png) |

| Smartphone Portrait (`390×844`) — `varA-mobile-portrait.png` | Smartphone Landscape (`844×390`) — `varA-mobile-landscape.png` |
| :---: | :---: |
| ![Variante A Mobile Portrait 390x844](./figures/mockups/varA-mobile-portrait.png) | ![Variante A Mobile Landscape 844x390](./figures/mockups/varA-mobile-landscape.png) |

- **Visuelle Wirkung nach Viewports:**
  - *Desktop:* Sehr aufgeräumt, kontraststark und sofort vertraut (analog zu kindgerechten LEGO-/Scratch-Editoren). Die blau gestrichelte 3D-Stütz-Vorschau (`Stütze hilft hier!`) lenkt den Blick intuitiv von der gelben Ampel direkt auf die konkrete Bau-Lösung.
  - *Smartphone Portrait (`390×844`, Varianten-Zustand):* Während oben die Drohne live sichtbar bleibt (`Stunt-Drohne · 100% passend ✓`), bietet das `54 %`-Sheet alle Preset-Pills, den violetten Selbstheilungs-Hinweis (*„✨ Automatisch angepasst: Großer Rahmen braucht den Großen Deckel!“*), die nummerierten Baugruppen-Fragen (`Klein (leicht)` / `Groß (stark) ✓`) und den grünen Speicher-Button vollständig ohne Abschneiden.
  - *Smartphone Landscape (`844×390`, Bau-Zustand):* Die `64 px`-Links-Rail zeigt jedes Werkzeug mit Icon **und** Kurzwort (`Home`, `Bauen`, `Teile`, `Test`, `Stand`, `Save`), rechts liegt ein sauberes `256 px`-Steinepanel (`2×4 Stein`, `2×2 Stein`, `1×4 Platte`, `Schräge`, `Reifen`, `Pfeiler` + Farb-Dots), dazwischen atmet die 3D-Brücke mit klarem Hinweis (`Tippe aufs Raster, um einen 2×4 Stein zu setzen`).
- **Vorteile:** Niedrigste Einstiegshürde beim parallelen Bauen & Testen; klarste Verortung der 3 Hauptmodi; stärkste Simulations- und Bau-Tipp-Führung; beste beschriftete Landscape-Ergonomie für die Teile-Palette.
- **Nachteile:** Auf schmalen Desktops (`1024–1180 px`) müssen linke und rechte Seitenbox enger rücken oder sich bei Fokus temporär einklappen; im Portrait-Modus muss für Bau-Schritte zwischen Sheet-Ansichten gewechselt werden.

---

### 2.2 Variante B: „Abenteuer-Pfad / Floating-Dock“ (`varB`)

- **Leitidee:** Maximale Edge-to-Edge-3D-Bühne ohne starre Kopfleiste; schwebende Glass-Pills oben (Modellname mit Stand-Zähler, zentrierte Status-Blase wie `🟢 Alles passt! · Flugzeit ca. 12 Min` oder `🟡 Wackelt! Setze 1 Stütze drunter`, `📸 Merken`), kompakte Bau-Stände-Bubble oben links auf Desktop sowie eine zentrierte schwebende Bottom-Dock-Insel mit Schritt-Schaltern (`1. 🧱 Bauen`, `2. 🎛️ Ausstatten`, `3. 🚦 Härtetest`), Feature-Chips und horizontalem Varianten-/Gewichts-Karussell.

| Desktop (`1440×900`) — `varB-desktop.png` |
| :---: |
| ![Variante B Desktop 1440x900](./figures/mockups/varB-desktop.png) |

| Smartphone Portrait (`390×844`) — `varB-mobile-portrait.png` | Smartphone Landscape (`844×390`) — `varB-mobile-landscape.png` |
| :---: | :---: |
| ![Variante B Mobile Portrait 390x844](./figures/mockups/varB-mobile-portrait.png) | ![Variante B Mobile Landscape 844x390](./figures/mockups/varB-mobile-landscape.png) |

- **Visuelle Wirkung nach Viewports:**
  - *Desktop:* Extrem luftig, modern und spielerisch; die 3D-Drohne besitzt die mit Abstand größte freie Bühnenfläche (`~75–85 %`) und wirkt unmittelbar greifbar.
  - *Smartphone Portrait (`390×844`, Härtetest-Zustand):* Fokussiert die volle Aufmerksamkeit auf das 3D-Bauwerk mit rotem Ziel-Pfeil (`2 kg`) und der direkten Tap-Aufforderung `✨ Tippen = Stütze bauen`; unten bleiben nur die kompakten Gewichts-Karten (`Feder`, `Apfel`, `Buch`, `Backstein ✓`) plus `▶ Wackeln`.
  - *Smartphone Landscape (`844×390`, Varianten-Zustand):* Runde Bubble-Icons am linken Rand (`←`, `↩`, `🎛️`, `🚦`), rechts oben `📸 Merken` und unten ein breites schwebendes Karussell (`Flitzer`, `Stunt ✓`, `Lang`, `A vs B`).
- **Vorteile:** Größte 3D-Darstellungsfläche auf allen drei Geräten; einladende „Spielzeug-/App“-Ästhetik mit minimaler Reizüberflutung; besonders stark für schnelle Preset- und Lastwechsel.
- **Nachteile:** Geringere Informationstiefe bei komplexeren Baugruppen oder größeren Teile-Paletten (erfordert zusätzliche Popovers/Overlays); unter `390 px` drohen bei langen Modellnamen Pill-Kollisionen in der Kopfzeile; die reinen Icon-Bubbles links im Landscape-Modus (`←`, `↩`, `🎛️`, `🚦`) sind weniger selbsterklärend als die beschriftete Rail in Variante A.

---

### 2.3 Variante C: „Story-Karten & Live-Vergleich“ (`varC`)

- **Leitidee:** Strikt überlagerungsfreies 2-Zonen-Split-Grid (`1fr / 400 px` Desktop, `48 % / 52 %` Portrait, `52 px / 1fr / 290 px` Landscape) — **null** schwebende Overlays über der 3D-Szene. Im Zentrum steht der interaktive **3D-Split-Slider (`⇄`)** zwischen zwei Ständen oder Varianten (`Stand 2: Ohne Pfeiler (🟡 Wackelt)` vs. `Stand 3: Mit Pfeiler (🟢 Bombenfest)`) inklusive Klartext-Diff-Badges (`➕ 1 Stütz-Pfeiler neu`, `⚖️ Biegung 85% kleiner`, `🚦 Jetzt komplett Grün!`) und rechts/unten einem strukturierten Karten-Regal (`📷 Tagebuch`, `🎛️ Baukasten`, `🚦 Härtetest` + `🌿 Neue Idee starten`, `🔗 Ideen verbinden`).

| Desktop (`1440×900`) — `varC-desktop.png` |
| :---: |
| ![Variante C Desktop 1440x900](./figures/mockups/varC-desktop.png) |

| Smartphone Portrait (`390×844`) — `varC-mobile-portrait.png` | Smartphone Landscape (`844×390`) — `varC-mobile-landscape.png` |
| :---: | :---: |
| ![Variante C Mobile Portrait 390x844](./figures/mockups/varC-mobile-portrait.png) | ![Variante C Mobile Landscape 844x390](./figures/mockups/varC-mobile-landscape.png) |

- **Visuelle Wirkung nach Viewports:**
  - *Desktop:* Glasklare Trennung von 3D-Vergleich und Story-Karten; der blaue Split-Schieber erklärt Ursache und Wirkung (`Ohne Pfeiler: biegt sich` vs. `+1 Pfeiler = Bombenfest ✓`) auf einen Blick ohne jedes Fachwort.
  - *Smartphone Portrait (`390×844`):* Das `48 % / 52 %`-Raster zeigt oben den interaktiven Split-Vergleich samt Diff-Badges und unten alle drei Bau-Stände (`1. Erster Bogen`, `2. Lange Brücke` `Links (A)`, `3. Idee mit Pfeiler` `Rechts (B)` `Testsieger`) komplett ohne Tab-Sprung zur 3D-Ansicht.
  - *Smartphone Landscape (`844×390`):* Vorbildliche 3-Spalten-Aufteilung (`52 px` Rail | 3D-Split + Diff-Badges | `290 px` Tagebuch-Regal) — auch bei nur `390 px` Höhe bleibt alles vollständig lesbar und frei von Überlappungen.
- **Vorteile:** **Maximale Überlappungssicherheit** über alle Bildschirmgrößen dank echtem CSS-Grid; löst die bislang völlig fehlende Compare-Funktion von CADdrive am überzeugendsten; vermittelt Versionsgeschichte und physikalische Auswirkung spielerisch als Story.
- **Nachteile:** Die feste `400 px`- bzw. `290 px`-Seitenleiste reduziert die maximale 3D-Breite gegenüber Variante B; für längeres freies Bauen mit großer Steinpalette muss der Baukasten-Tab kompakter rastern als das Tagebuch-Regal.

---

## 3. Vergleichende Vor-/Nachteile-Matrix

| Bewertungskriterium | Variante A (`Baustein-Studio`) | Variante B (`Floating-Dock`) | Variante C (`Story-Karten & Compare`) |
| :--- | :--- | :--- | :--- |
| **3D-Bühnenanteil (Desktop / Mobil)** | Hoch (ca. 55–65 %) | **Sehr hoch (ca. 75–85 %)** | Mittel-Hoch (ca. 60 %, überlagerungsfrei) |
| **Überlappungs-Sicherheit (`390 px` & Landscape)** | Hoch (Rail + Panel im Landscape; `54 %`-Sheet im Portrait) | Mittel (Top-Pills erfordern strikte Kürzung `< 400 px`) | **Maximal (striktes CSS-Grid, 0 Overlays)** |
| **Intuitivität für Kinder (8–14 J.)** | **Sehr hoch** (klare Modi, Studio-Vertrautheit) | **Sehr hoch** (spielerisch, minimaler Text) | **Sehr hoch** (visuelle Story-Karten & Diff-Badges) |
| **Bau-Erlebnis (Teile-Palette + Farben)** | **Bestes Cockpit** (`2×N`-Raster, Klarnamen, Farb-Dots) | Kompakt (Karussell-Fokus, Palette als Popover nötig) | Gut (im Baukasten-Tab; schmaler im Landscape) |
| **Versionskontrolle ohne Git-Jargon** | Sehr gut (Foto-Zeitreise-Dock unten) | Gut (kompakte Bau-Stände-Bubble) | **Herausragend** (Story-Tagebuch + Testsieger-Sticker) |
| **Varianten & Compare (`A vs. B`)** | Gut (klarer Umschalter + Compare-Trigger) | Sehr gut (Preset-Karussell + Chip-Leiste) | **Herausragend** (3D-Split-Slider + Diff-Badges) |
| **Simulation & Bau-Tipp-Führung** | **Herausragend** (Ampel + 3D-Stütz-Vorschau + Lupe + Animation) | Sehr gut (kompakte Status-Blase + Gewichts-Chips) | Sehr gut (Vorher/Nachher-Wirkung im Split) |
| **Landscape-Ergonomie (`844×390`)** | **Sehr gut** (Rail mit Kurzwort + Teile-Panel) | Gut (Icon-Bubbles links ohne Text + Bottom-Karussell) | **Sehr gut** (3-Spalten-Grid ohne Scroll-Verlust) |
| **Migrationsaufwand in CADdrive** | **Gering–Mittel** (Evolution bestehender Editor-Drawers) | Hoch (Umbau auf Floating-HUD) | Mittel (harmonisiert mit Split-Workbench `Merge`/`Variant`) |

---

## 4. Empfohlene Zielarchitektur: Hybrid-Synthese (`A + B + C`)

Für die spätere Implementierung in CADdrive (nach Konzept-Freigabe) sowie als architektonisches Referenzmodell für das ICED-27-Paper vereint eine **Hybrid-Synthese** gezielt die Stärken aller drei untersuchten Prototypen:

1. **Grundgerüst & Fach-Cockpits aus Variante A (*Baustein-Studio*):**
   - `54–56 px` Studio-Topbar mit den 3 selbsterklärenden Hauptmodi (`🧱 Bauen`, `🎛️ Varianten`, `🚦 Hält das?`), dauerhafter Auto-Save-Anzeige und **1-Klick-Button `📸 Stand merken`** (auf Smartphone Portrait kompakt ohne Modellnamen-/Tagline-Kollision).
   - Im Smartphone-Landscape-Modus (`max-height: 500px`) Wechsel auf die beschriftete `56–64 px` Links-Rail (`Home`, `Bauen`, `Teile`, `Test`, `Stand`, `Save`) + rechtes Cockpit.
   - Vollständiges kindgerechtes Simulations-Cockpit (verbindlicher Default `Ampel-Ansicht`, `▶ Wackel-Test`, `💡 Bau-Tipp` + `✨ Vorschlag in 3D zeigen`, `🔄 Mit Änderung neu testen`) sowie sprechende Teile-Palette mit Klarnamen und Farb-Dots.
2. **Bühnen-Leichtigkeit & Daumen-Schnellzugriff aus Variante B (*Floating-Dock*):**
   - Eine einzige, strikt breitenbegrenzte **Status-/Hinweis-Pill** direkt über der 3D-Bühne (`🟢 Alles passt!`, `🟡 Wackelt! Setze 1 Stütze drunter`, `✨ Tippen = Stütze bauen`), damit das 3D-Modell maximal frei bleibt.
   - Im Varianten-Konfigurator ein kompaktes **Preset-Karussell** + selbstheilende Klartext-Hinweise (*„✨ Automatisch angepasst...“*) direkt im unteren Daumen-Bereich.
3. **Grid-Sicherheit & Live-Vergleich aus Variante C (*Story-Karten & Live-Vergleich*):**
   - Strikt **überlagerungsfreies CSS-Grid** auf schmalen Bildschirmen (`48 % / 52 %` vertikal im Smartphone Portrait; 3-Spalten-Grid im Landscape), damit die 3D-Szene **niemals** hinter einem `#model`-Tab verschwindet und **0** Kollisionen mit Selektionsleisten auftreten.
   - Integration des **interaktiven 3D-Split-Sliders (`⇄`)** und der **Story-Tagebuch-Karten** (Steinezahl, Ampel-Sticker, Diff-Badges wie `+1 Pfeiler`, `Biegung 85 % kleiner`) für alle drei Anwendungsfälle: **Versions-Vorher/Nachher-Vergleich**, **Varianten-Vergleich (`A vs. B`)** und kindgerechtes **„🔗 Ideen verbinden“ (Merge)**.
