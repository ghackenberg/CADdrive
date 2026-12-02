# 02 — Kindgerechtes UI-/UX-Konzept (Zielgruppe ca. 8–14 Jahre)

## 1. Vier UX-Leitprinzipien

Auf Basis der Cognitive Load Theory (Trennung von intrinsischer Aufgabenkomplexität und extrinsischer Interface-Last) und aufgabenspezifischem Scaffolding definiert das Zielkonzept vier verbindliche Prinzipien:

1. **Alltagssprache & klare 3-Schritte-Struktur:** Keine Git-, SemVer-, SPL-, FEM- oder LDraw-Fachtermini. Alle sichtbaren Texte erscheinen durchgängig auf Deutsch in aktiver, ermutigender Du-Ansprache entlang dreier selbsterklärender Kernmodi: **`🧱 Bauen`**, **`🎛️ Varianten`** und **`🚦 Hält das?`**.
2. **Unmittelbares 3D-Feedback ohne blinde Moduswechsel:** Jeder Tap (Farbe, Baugruppe/Preset, Bau-Schritt, Gewicht, Stütz-Vorschlag, Wackel-Test) verändert das 3D-Modell sofort sichtbar. Auch im Smartphone-Hochformat bleibt die 3D-Bühne stets über dem Bedienbereich sichtbar (Eliminierung des blinden `#model`-Wechsels unter `<= 70em`).
3. **Angstfreie Exploration (Zero-Data-Loss-Garantie):** Kinder lernen durch Ausprobieren. Automatisches Speichern im Hintergrund, nicht-destruktive Abzweigungen statt stillem Abschneiden beim Time-Travel (`ops.slice`) und verständliche Rückfragen vor jedem Verwerfen oder Löschen verhindern versehentlichen Fortschrittsverlust vollständig.
4. **Visuelle Führung & Progressive Disclosure:** Jede primäre Funktion trägt Icon + kurzes Wort (oder eine illustrierte Karte mit Klarnamen). Zu jeder Zeit werden nur die zur aktuellen Bau-Situation passenden Bedienelemente angezeigt.

---

## 2. Neue Metaphern, 1-Klick-Flows & Schutzmechanismen

### 2.1 Versionskontrolle → „Bau-Tagebuch / Foto-Album & Zeitreise“

| Problem im Ist-Stand | Neues Zielkonzept (Metapher & Flow) |
| :--- | :--- |
| Pflicht-Release-Formular (`EditorSaveModal`: `Major`/`Minor`/`Patch`, Pflicht-`Description`) bei jedem Save | **Hintergrund-Auto-Save + 1-Klick-Schnappschuss (`📸 Stand merken`):** Bauschritte werden laufend gesichert (`✓ Automatisch gesichert`). Ein Tippen auf `📸 Stand merken` legt sofort einen Stand mit automatischem Titel (`Stand #4 · 16 Steine`) und 3D-Foto ab; eine eigene Notiz lässt sich optional nachtragen. |
| Stilles Löschen durch `ops.slice(0, currentIdx + 1)` nach Klick in `History` + neuem Stein | **Rückkehrsichere Zeitreise & „🌿 Neue Idee abzweigen“:** Statt eines abstrakten Git-DAG erscheinen chronologische Foto-Karten (mit Steinezahl und Ampel-Sticker, z. B. `2. Lange Brücke · 15 Steine · Ampel Gelb`). Baut das Kind ab einem früheren Stand weiter, entsteht automatisch eine abgezweigte **„Neue Idee“** — der bisherige Stand bleibt vollständig erhalten. |
| Fehlender Vorher/Nachher-Vergleich zwischen Versionen | **Interaktiver 3D-Split-Vergleich (`⚖️ Vergleichen`):** Direkter Vorher/Nachher-Schieberegler (`◀ Stand A` vs. `Stand B ▶`) auf der 3D-Bühne mit Klartext-Badges (`➕ 1 Stütz-Pfeiler neu`, `⚖️ Biegung 85 % kleiner`, `🚦 Jetzt komplett Grün!`). |
| Technischer Merge (`Parts: r1CoJA_b_`, fehlendes Review-Gate, kein Undo) | **Kindgerechtes „🔗 Ideen verbinden“:** Zeigt konkurrierende Änderungen als visuelle 3D-Karten mit Steinnamen statt `shortid`-Hashes. `Speichern` bleibt gesperrt, bis alle Konflikte entschieden sind; jeder Klick besitzt `↩ Zurück`. |
| Ungeschütztes rotes `X` (`Abort`) & `confirm('Are you sure?')` | **Fehlklick-Schutz:** Bei ungesicherten Änderungen fragt das Verlassen verständlich nach (*„Stand noch merken / Weiterbauen / Verwerfen“*); Löschen benennt explizit den Standnamen und evtl. abhängige Folge-Ideen. |

### 2.2 Variantenmanagement & Compare → „Baukasten, Ausstatten & A vs. B“

| Problem im Ist-Stand | Neues Zielkonzept (Metapher & Flow) |
| :--- | :--- |
| Akademische SPL-Begriffe (`Three-Tier UVR`, `150% Master`, `XOR [1..1]`, `MA·XOR`, `REQ`/`EXCL`, `ct_*`/`ft_*`/`pt_*`, `.uvl`) | **Ideen-Karten & nummerierte Baugruppen-Fragen:** Fertige Produktvarianten heißen verständlich (`⚡ Mini-Flitzer`, `🎥 Stunt-Drohne`, `🔋 Lang-Flieger`). Darunter beantworten Kinder einfache Fragen wie `1. Wie groß ist der Rahmen?` (`Klein (leicht)` vs. `Groß (stark) ✓`) und `2. Welcher Akku kommt rein?` (`Normal (5 Min)` vs. `Stark (12 Min) ✓`). Sämtliche `ct_*`/`ft_*`/`pt_*`-Präfixe bleiben rein interne LDraw-Serialisierung. |
| Kryptische Regelverstöße (`Global constraint violated: Expr: ft_c_a -> ft_c_b`) | **Selbstheilende Regeln mit Klartext-Erklärung:** Bei unvereinbaren Kombinationen passt das System die abhängige Baugruppe automatisch an und erklärt die Ursache freundlich in einem violetten Hinweisband: *„✨ Automatisch angepasst: Großer Rahmen braucht den Großen Deckel!“* (mit `↩ Rückgängig`-Option). |
| Sackgasse im Versionsbaum bei normalen Modellen (`cur-05`) | **Kontextueller Einstieg ohne Sackgasse:** Der Konfigurator-Einstieg erscheint nur bei vorhandenen Baugruppen; innerhalb des Editors bietet der Tab `🎛️ Varianten` bei Modellen ohne Baugruppen statt einer Fehlerkarte einen optionalen 2-Schritt-Assistenten (*„Teile zu einer Baugruppe bündeln, z. B. Dach oder Antrieb“*). |
| Blinde LDraw-Nummern (`3005`, `3004`, `3622`) & unsichtbare Farbnamen auf Touch | **Sprechende Teile-Palette (`Bausteine`):** Klartext-Namen (`2×4 Stein`, `2×2 Stein`, `1×4 Platte`, `Dach-Schräge`, `Reifen`, `Stütz-Pfeiler`), deutsche Suchsynonyme (`Rad`, `Dach`, `2x4`, `Platte`) sowie direkt sichtbare Basis-Farb-Dots am Fuß der Palette. |
| Fehlender Varianten-Vergleich (`A vs. B`) & irreführendes `'150% Ghost'` | **Echter `⚖️ A vs. B`-Vergleich & echtes 3D-Ghosting:** Split- oder Kartenvergleich zweier Konfigurationen mit Klartext-Deltas (`+4 Teile`, `+7 Min Flugzeit`, `HD-Kamera statt Standard`). Inaktive 150%-Teile werden konsistent halbtransparent gerendert statt nur über grüne `markedPaths`. |
| Ungeschütztes Löschen & verstecktes Preset-Speichern (`goBack()`) | **Sanftes Speichern & Bestätigung:** `📸 Als eigenes Modell speichern` / `➕ Eigene Idee speichern` bleiben im Kontext (kein unerwartetes Herausspringen per `goBack()`); Löschen erfordert eine klare Bestätigung. |

### 2.3 Simulation & 3D-Visualisierung → „Hält das? / Stabilitätstest“

| Problem im Ist-Stand | Neues Zielkonzept (Metapher & Flow) |
| :--- | :--- |
| Standard-Farbmodus `Verformung` färbt grüne Brücke knallrot (`cur-09`) | **`Ampel-Ansicht` als verbindlicher Default:** Eine stabile Konstruktion (`Max. 0.00 mm`) leuchtet konsequent **grün** (`Grün = bombenfest · Gelb = knapp · Rot = bricht`). Zusatzansichten (`Verformung`, `Materialdruck`) verwenden feste, kindgerechte Schwellen statt täuschender `[min, max]`-Relativnormalisierung. |
| Verbliebene Ingenieurs-Begriffe (`0 MPa`, `Von-Mises-Spannung`, `Max. 0.00 mm`, `40×/200×`) | **Alltagssprache ohne Einheiten-Hürde:** Statt `Von-Mises-Spannung (MPa)` heißt die optionale Sicht `Materialdruck`; Schwerkraft nutzt anschauliche Planeten-/Extrem-Analogien (`Erde 1×`, `Riesen-Planet 10×`, `Extrem-Test`); Belastungen nutzen Alltagsgegenstände (`Feder 0 g`, `Apfel 100 g`, `Buch 500 g`, `Backstein 2 kg`). |
| Statische `Biege-Lupe` (`20×`) ohne Bewegung | **Animierter `▶ Wackel-Test`:** Ein Play/Pause-Button lässt das 3D-Bauwerk weich zwischen Ausgangslage und `10×`-Verformung pendeln, sodass Kinder Biegezonen dynamisch verstehen. |
| Verlust des Tests bei jedem Edit & abstrakte Text-Tipps | **1-Klick-Reparatur-Loop (`✨ Vorschlag in 3D zeigen` + `🔄 Mit Änderung neu testen`):** Bei gelber oder roter Ampel blendet der `💡 Bau-Tipp` eine blaue gestrichelte Geister-Stütze direkt an der kritischen Stelle im 3D-Modell ein (`Stütze hilft hier!`). Nach dem Einbauen bleiben Gewicht und Setup erhalten — ein Tippen auf `🔄 Mit Änderung neu testen` prüft sofort die Verbesserung. |
| Blinde Steinliste (`Stein 4×2 #1`) & starre obere Lastband-Logik | **Direkte 3D-Interaktion:** `Tippen auf Bauwerk = Stelle testen` lässt den Kraft-Pfeil (`2 kg`) direkt am Bauwerk platzieren; Steine für „Festhalten“ leuchten schon beim Hover/Antippen in der Liste gelb-blau in 3D auf, bevor sie fixiert werden. |

---

## 3. Vollständige Übersetzungstabelle „Alt → Neu“

Diese Tabelle fasst die terminologische und strukturelle Bereinigung über alle drei Fachdomänen zusammen und dient als verbindliche Referenz für GUI-Texte und das ICED-27-Manuskript:

| Bereich | Alter Ist-Begriff / UI-Muster (Codebase `05034dd4`) | Neues kindgerechtes Zielkonzept (DE) |
| :--- | :--- | :--- |
| **Versionskontrolle** | `Save Version` + `Major / Minor / Patch` + Pflicht-`Description` | `✓ Automatisch gesichert` + 1-Klick `📸 Stand merken` (`Stand #N`, Notiz optional) |
| **Versionskontrolle** | `Base ancestor (locked)` / `New model branch` | `🌿 Neue Idee abzweigen` (ab jedem Foto-Schritt im Bau-Tagebuch) |
| **Versionskontrolle** | `Edit model` (`ForkIcon` ohne Textlabel) | `🧱 Ab hier weiterbauen` / `🌿 Als neue Idee öffnen` |
| **Versionskontrolle** | `History` (`insert`, `move`, `rotate`, `color change`) | `📷 Bau-Schritte` (`Stein gesetzt`, `Verschoben`, `Gedreht`, `Umgefärbt`) |
| **Versionskontrolle** | `Conflicts` / `Parts: r1CoJA_b_` / ungeschütztes rotes `X` (`Abort`) | `🔗 Ideen verbinden` mit 3D-Karten, Steinnamen & Sicherheitsabfrage beim Verwerfen |
| **Versionskontrolle** | *(fehlend)* Kein Versions-Diff in `ProductVersion.tsx` | `⚖️ Vergleichen` (3D-Split-Slider `◀ Stand A` vs. `Stand B ▶` & Diff-Badges) |
| **Varianten (UVR)** | `Three-Tier UVR (ct_*, ft_*, pt_*)` / `150% Master` | `🎛️ Varianten` / `Baukasten & Ausstatten` (interne Präfixe gekapselt) |
| **Varianten (UVR)** | `XOR [1..1]` / `OR [1..n]` / `Mandatory (mc)` / `MA·XOR` | Nummerierte Auswahlkarten (`1. Wie groß ist der Rahmen?` mit `✓` & Klartext-Wirkung) |
| **Varianten (UVR)** | `Global constraint violated: Expr: ft_c_a -> ft_c_b` | `✨ Automatisch angepasst: Großer Rahmen braucht den Großen Deckel!` |
| **Varianten (UVR)** | `Derive 100%` / `Save as Preset` (erzeugt Version + `goBack()`) | `📸 Als eigenes Modell speichern` / `➕ Eigene Idee speichern` (im Kontext) |
| **Varianten (UVR)** | `No Three-Tier UVR Structure Found` (Sackgasse `cur-05`) | Kontextueller Einstieg (nur bei vorhandenen Varianten, sonst geführter Baugruppen-Assistent) |
| **Varianten (UVR)** | `Filter part ID...` (`3005`, `3004`, `3622`, `3070a`) | `🔍 Stein suchen (z. B. 2×4, Rad)...` mit Klarnamen (`2×4 Stein`, `Dach-Schräge`, `Reifen`) |
| **Varianten (UVR)** | *(fehlend)* Kein Varianten-Vergleich | `⚖️ A vs. B` (direkter Varianten-Vergleich: Teile-, Größen- & Leistungsunterschied) |
| **Simulation (FEM)** | Default-Farbmodus `Verformung` (`Max. 0.00 mm`, rot bei Grün!) | Verbindlicher Default `Ampel-Ansicht` (`Grün = bombenfest · Gelb = knapp · Rot = bricht`) |
| **Simulation (FEM)** | `Von-Mises-Spannung` / `0 MPa` / `Max. X.X MPa` | `Materialdruck` / anschauliche Belastungsskala ohne akademische Einheiten |
| **Simulation (FEM)** | Statische `Biege-Lupe` (`20×`) | `▶ Wackel-Test` (sanfte Loop-Animation) + `Lupe: 10×` |
| **Simulation (FEM)** | `Schwer (40×)` / `Super-Schwer (200×)` | Anschauliche Analogien (`Erde 1×`, `Riesen-Planet 10×`, `Extrem-Test`) |
| **Simulation (FEM)** | `Stein 4×2 #1, #2` (blind fixieren) + Edit löscht Test | 3D-Vorher-Highlight beim Antippen + `✨ Vorschlag in 3D zeigen` + `🔄 Mit Änderung neu testen` |

---

## 4. Datenmodell-Kompatibilität bei späterer Umsetzung

Das Zielkonzept erfordert **keinen Bruch** im bestehenden Speicherformat von CADdrive:
- Die drei UVR-Ebenen (`ct_*`, `ft_*`, `ft_cst_*`, `pt_*`) bleiben intern in `packages/ldraw/src/uvr.ts` als serialisierbares 150%-MPD- und UVL-Format erhalten; lediglich die Darstellungsschicht (`ProductVersionVariant.tsx`, `UvrEditorPanel.tsx`, `UvrVersionSlots.tsx`) kapselt die technische Syntax hinter Klarnamen, Baugruppen-Fragen und selbstheilenden Übergängen.
- Die Operations-Deltas (`ldraw-delta`, `packages/ldraw/src/operation.ts` & `merge.ts`) bleiben unverändert die Grundlage für Auto-Save, `📸 Stand merken`, automatisches `🌿 Neue Idee abzweigen` und den `⚖️ Vergleichen`-Split-Slider.
- Der WebWorker-FEM-Solver (`packages/fem` + `packages/worker/src/fem.ts`) liefert bereits alle physikalischen Daten inklusive `stressValues` für die `Ampel-Ansicht`; die Bereinigung der Defaults (`traffic` statt relativer `[min, max]`-Normalisierung) sowie eine Animationsinterpolation zwischen `basePosLdu` und `dispLdu` greifen direkt auf die vorhandenen Puffer zu.
