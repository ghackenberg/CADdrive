# 02 — Zielkonzept: Jargonfreie UX für Versionierung, Variabilität (UVR) & Merging

Dieses Zielkonzept übersetzt die technischen Stärken von CADdrive (nicht-linearer Version-DAG, deterministischer 5-Schritt-UVR-Solver, 3-Wege-Operations-Merge mit Auto-Rollback) in eine **selbsterklärende, fehlertolerante Oberfläche** für drei reale Zielgruppen ohne Git- oder SPL-/PLM-Spezialwissen.

---

## 1. Drei primäre Ziel-Personas & ihre Anforderungen

| Persona | Typischer Arbeitskontext | Hauptbarrieren im Ist-Stand | UX-Zielanforderung |
| :--- | :--- | :--- | :--- |
| **Gelegenheitsnutzer / Fachanwender** *(z. B. Produktmanager, Lehrkräfte, Kunden)* | Möchte fertige Varianten öffnen, Unterschiede verstehen, sicher testen oder kleine Ideen einbringen. | `ct_*`/`ft_*`/`pt_*`, SemVer (`0.1.4`), Sackgasse `cur-05`, Angst vor Datenverlust beim roten `X` oder `Merge`. | **Sofort-Einstieg über Produktvarianten**, Klartext-Begriffe („Hauptlinie“, „Idee“), geführte Schritt-Logik & 100 % Schutz vor versehentlichem Verlust. |
| **Konstrukteur / Modellersteller** | Verzweigtes Konstruieren mehrerer Ideen, Variantenregeln pflegen, Änderungen gezielt zusammenführen. | 5 stumme Icon-Buttons (`ist-01`), fehlender Vorher/Nachher-Vergleich, kryptische `shortid`-Listen (`ist-04`), kein `Undo/Redo` im Merge. | **Schnelle Suche/Filter**, `Compare` mit Stücklisten-Delta, nach Baugruppen gruppierte Merge-Karten, echte Geister-Baugruppen & Auto-Korrektur-Hilfen. |
| **Reviewer / Freigeber** *(Desktop & Tablet/Mobil unterwegs)* | Prüft, was sich zwischen zwei Ständen geändert hat und ob alle Produktvarianten weiterhin gültig bleiben. | Keine visuelle 3D-Diff-Ansicht, `0 of 1 reviewed` nicht durchgesetzt, fehlender **Merge × UVR**-Status in der Merge-UI, `844×390`-Kollaps (`ist-05`). | **3D-Split-Diff (`A ⇄ B`)**, explizite **Live-Varianten-Prüfung (`3/3 gültig ✓`)**, verpflichtendes Review-Gate vor `Sichern` & voll nutzbares Mobile-/Landscape-Split-Layout. |

---

## 2. Fünf Leitprinzipien des Zielkonzepts

1. **Bedeutung vor Code-Syntax („Semantic Plain Language“):**
   - Technische Serialisierungsschlüssel (`ct_*`, `ft_*`, `pt_*`, `ft_cst_*`, `shortid`-Part-IDs, `! & | ->`, `MA·XOR`, `REQ`/`EXCL`, `150% UVR`, SemVer-Ziffern als Zwang) bleiben vollständig in der Daten- und Exportschicht gekapselt.
   - Die Oberfläche spricht ausschließlich in **Baugruppen, Produktvarianten, Ideenpfaden und Klartext-Regeln** (`Genau 1 wählen`, `Erfordert`, `Schließt aus`).
2. **Sichtbare 3D-Wirkung vor Listen-Abstraktion („3D-First & Persistent Split“):**
   - Auf Desktop, Tablet und **insbesondere Smartphone Portrait (`390×844`) sowie Landscape (`844×390`)** bleibt die 3D-Bühne permanent sichtbar (keine `#model`-Tab-Verbannung, kein Ausblenden von Mini-Vorschauen unter `< 45em`).
   - Jeder Vergleich (`Stand A ⇄ B`), jede Regelverletzung (`Erfordert` / `Schließt aus`) und jeder Merge-Konflikt wird direkt am betroffenen 3D-Bauteil fokussiert.
3. **Schutz gegen Datenverlust & ungeprüfte Freigaben („Zero-Trap Governance“):**
   - **Verpflichtendes Review-Gate:** `Sichern` im Merge bleibt technisch gesperrt, bis alle erkannten Konflikte aktiv entschieden wurden (`1/1 offen → 🔒 Sichern`).
   - **Geschütztes Verlassen & Historie:** Das rote `X` (`Verlassen`) prüft ungesicherte Entscheidungen per Rückfrage; `Undo ↩` / `Redo ↪` erlauben gefahrloses Ausprobieren im Merge; Löschen von Ständen warnt explizit vor abhängigen Ideenpfaden und Varianten.
   - **Kein unerwarteter Kontext-Verlust:** `+ Als neue Vorlage merken` belässt den Nutzer im Varianten-Studio statt per `goBack()` aus dem Kontext zu springen.
4. **Aktive Führung statt Sackgassen („Guided Recovery & Self-Healing“):**
   - Öffnet ein Nutzer `/variants` auf einem einfachen Modell ohne UVR-Struktur, bietet ein **Kontext-Assistent** direkt das Umwandeln von Baugruppen in Varianten an (statt Sackgasse `cur-05`).
   - Bei Regelkonflikten (`Großer Akku vs. Kompakt-Arme`) präsentiert ein aktives Banner die direkte 1-Klick-Lösung (`✨ Passenden großen Rahmen wählen`).
5. **Einheitliches 4-Klassen-Layout über alle Arbeitsbereiche (`1440×900`, `390×844`, `844×390`):**
   - Übernahme des einheitlichen 4-Klassen-Breakpoint-Modells (Desktop `>= 1024px`, Tablet `640–1023px`, Portrait `<= 639px`, Landscape `max-height: 500px`) inklusive `viewport-fit=cover`, `env(safe-area-inset-*)` und Touch-Flächen `>= 44×44 px` — insbesondere mit **0 px Headerverlust** und **3-Spalten-Landscape-Grid** (`58–60 px` Rail | 3D | Entscheidungs-Panel) zur vollständigen Behebung von `ist-02` und `ist-05`.

---

## 3. Vollständige Übersetzungstabelle „Ist-UI (Alt) → Zielkonzept (Neu)“

| Bereich | Ist-UI im Produktivstand (`a83e1e1b`) | Zielkonzept (Jargonfrei & selbsterklärend) |
| :--- | :--- | :--- |
| **Versions-Nummerierung** | Zwang zu `Major / Minor / Patch` (`0.1.4`, `0.2.0`) + Pflichtbeschreibung | **`Stand 1..N`** mit optionaler Kurznotiz; technische Versionierung optional in Einstellungen |
| **Branches / Verzweigungen** | Anonyme HSL-Linien ohne Namen (`tree.ts`) | Benannte **Ideenpfade** (`Hauptlinie`, `Idee: HD-Kamera`, `Idee: GPS-Modul`) + Farblegende |
| **UVR-Einstufung im Baum** | `150% UVR`, `100% UVR`, `3 variants` | **`Produktfamilie · 3 Varianten`**, **`Fertige Variante: Freestyle`**, **`Abgelegte Variante`** |
| **Zeilen-Aktionen (`ist-01`)** | 5 unbeschriftete graue Icon-Buttons vor abgeschnittenem Autorname | Sauberes 2-Zeilen-Kartenlayout mit **benannten Aktionen** (`Auswählen`, `3D bearbeiten`, `Varianten`, `Export`) |
| **Versionsvergleich** | Fehlt komplett (nur `/merge` ohne Vorab-Diff) | Dediziertes **`⚖️ Vergleichen`** mit **3D-Split-Slider (`A ⇄ B`)** & Baugruppen-/Stücklisten-Delta |
| **Merge-Auswahl** | Stummer Icon-Button (rot bei Auswahl); Header-Button verschwindet kommentarlos | Klare Auswahl-Badges (`Auswahl A`, `Auswahl B`) + **untere Aktionsleiste** mit Hinweis bei nur 1 gewähltem Stand |
| **UVR-Einstieg ohne Struktur** | Sackgasse: `No Three-Tier UVR Structure Found` (`cur-05`) | **Varianten-Assistent** + direkte Produktkarten-Sicht (kein Dead-End) |
| **Tier 1 (Konfigurationen)** | `Tier 1 · Configurations (ct_*)`, `Save ct_*`, `goBack()`-Sprung | **`Produkt-Vorlagen`** (`Leichtgewicht`, `Freestyle`, `Langstrecke`) + Verbleib im Studio nach Speichern |
| **Tier 2 (Features & Regeln)** | `Feature Selection (ft_*)`, `XOR [1..1]`, `MA·XOR`, `MC`, `OC`, `REQ`, `EXCL` | **`Baugruppen anpassen`** mit Klartext-Regeln (**`Genau 1 wählen`**, **`Beliebig kombinierbar`**, **`Erfordert`**, **`Schließt aus`**) |
| **Globale Constraints** | `Global Constraints (ft_cst_*)`, `Expr: ft_c_a -> ft_c_b (! & | ->)` | **Visuelle Regel-Pfeile** im 3D-Raum + **Selbstheilungs-Banner** (`✨ Passenden großen Rahmen wählen`) |
| **Tier 3 (Baugruppen / BOM)** | `Tier 3 · Derived Baukasten BOM` mit `pt_arm_lg`, `pt_cover_sm` | **`Aktive Bauteile-Liste (Stückliste)`** mit Klarnamen (`Trägerrahmen & 4× Motorarme`, `6 Teile`) |
| **Geister-Darstellung** | `'150% Ghost'` färbt nur aktive Teile grün (`markedPaths`) | **`Andere Varianten halbtransparent`** blendet inaktive Optionen wirklich halbtransparent gestrichelt ein |
| **Merge-Übersicht** | `Base: 0 Branch edits: 37 Active: 37`, `All Steps 37` | Semantische Gruppen: **`Konflikte (1 offen)`** + **`Automatisch kompatible Baugruppen (2)`** |
| **Merge-Operationen** | `#1 0.1.1 + Insert Parts: r1CoJA_b_` (`shortid`, `ist-04`) | **Nach Baugruppen gruppierte Karten** (`Kameragehäuse-Fliese 2×2 — Farbe unterschiedlich`, `HD-Kamera-Modul (3 Teile)`) |
| **Merge-Varianten-Wirkung** | Im Merge-UI unsichtbar (nur im Backend-Benchmark geprüft) | Sichtbare **`Live-Varianten-Prüfung: 3 / 3 Produktvarianten gültig ✓`** mit Variantennamen |
| **Merge-Sicherheit** | `Save` aktiv bei `0 of 1 reviewed`, rotes `X` ohne Warnung, kein Undo | **Blockiertes `Sichern`-Gate** bis `1/1` entschieden, **geschütztes `Verlassen`**, **`Undo ↩ / Redo ↪`** |
| **Mobile & Landscape** | `#model`-Tab versteckt 3D (`ist-04`), `844×390`-Kollaps (`ist-02`, `ist-05`) | **Permanenter Portrait-3D-Split** + **3-Spalten-Landscape-Grid** (`60 px` Rail \| `1fr` 3D \| `296 px` Panel, `0 px` Header) |
