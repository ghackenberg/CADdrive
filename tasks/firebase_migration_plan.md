# CADdrive — Google Firebase Migration Plan (v2.0)

- **Version:** `2.0.0` (2026-11-26)
- **Branch-Basis:** `editor-2` (inkl. UVR Three-Tier-Variabilität, Delta-Merge, Editor-2 UI, WASM-Worker)
- **Zielumgebungen:** Lokal = **Firebase Emulator Suite** (`auth`, `functions`, `firestore`, `storage`, `hosting`), Staging = `staging` / `dev` (**`caddrive-dev`**), Production = `prod` (**`caddrive-prod`**), Region `europe-west3`
- **Status:** Aktiv in Umsetzung (ersetzt v1.0-Entwurf)

---

## Änderungsprotokoll & Versionssteuerung

| Version | Datum | Änderungen |
| :--- | :--- | :--- |
| `1.0.0` | 2025-xx-xx | Initialer Grobentwurf (veraltet: doppelter Header, keine UVR/Editor-2/WASM/LDraw-Strategie, naives Cloud-Function-Rendering) |
| `2.0.0` | 2026-11-26 | Bereinigtes Zielkonzept auf Stand `editor-2`: Multi-Env (`caddrive-dev`/`caddrive-prod`), `users_public`-PII-Trennung, Three-Tier UVR-Summary-Denormalisierung, Browser-WASM-Worker über Hosting, 490 MB LDraw-Library via Storage/CDN + `ldraw-index.json`, Client-Canvas-Preview + Cloud-Run-Fallback statt `gl` in Cloud Functions, idempotentes Migrationsskript (`--dry-run`, Dev→Prod Pipeline), Schema-Evolution (`schemaVersion`) & Playwright-E2E-Gates |

### Mechanismus für künftige Versionsaktualisierungen (`v2.x` / Schema-Evolution)
Um künftige Datenmodell-, Asset- und Feature-Updates nach dem initialen Go-Live kontrolliert von `dev` nach `prod` auszurollen:
1. **Dokument-Versionierung:** Jedes Firestore-Dokument trägt `schemaVersion: number` (initial `1`).
2. **Migrations-Protokoll (`_system/migrations/{migrationId}`):** Jedes Backfill-/Migrationsskript prüft und protokolliert `{ migrationId, schemaVersion, appliedAt, appliedBy, dryRunStats, verifiedCounts }` (ausschließlich via Admin SDK beschreibbar).
3. **Vorwärts-/Abwärtskompatible Releases (`Expand & Contract`):**
   - Neue Felder (z. B. `uvrSummary`, neue `stats`-Zähler) werden zuerst von `packages/client` mit Client-Fallback gelesen und parallel von Cloud Functions / Migrations-Runnern befüllt.
   - Erst nach verifiziertem Backfill auf `dev` und `prod` werden Legacy-Fallbacks entfernt.
4. **Release-Promotion (`dev` → `prod`):**
   - Build + `npm run lint` + `npm test` + Rules-Unit-Tests → Deploy auf `caddrive-dev` → E2E-Suite (`scripts/e2e-firebase.mjs`) → Hosting-Preview-Channel bzw. Tag-Release auf `caddrive-prod` → Backfill `--env prod --dry-run` → `--env prod` → Prod-Smoke-Test.

---

## 1. Ist-Architektur (`editor-2`) & Migrations-Deltas

| Komponente | Alt (`NestJS` + TypeORM) | Neu (Firebase Serverless) |
| :--- | :--- | :--- |
| **Datenbank** | `database.sqlite` / Postgres (9 TypeORM-Entities, Soft-Delete `deleted`) | Cloud Firestore `(default)` (`europe-west3`), Subcollections unter `products/{productId}` + `users_public` + `users` |
| **Auth** | 6-stelliger E-Mail-OTP (`TokenEntity`) + `PS256` JWT (7d) | `requestEmailOtp` & `verifyEmailOtp` HTTPS Cloud Functions v2 → Firebase Auth **Custom Token** (`uid == userId`, Custom Claim `admin`) |
| **Real-Time** | MQTT Broker (`packages/broker`, WebSocket `/mqtt`) | Firestore `onSnapshot` Listeners in `packages/client` (kompatibel zu `CacheAPI` / `UserMessage` / `ProductMessage`) |
| **API / Client** | Axios `/rest/*` (`packages/frontend/src/scripts/clients/*`) | `packages/client` (`caddrive-client`) implementiert `packages/common` `*REST`-Interfaces direkt über Firebase SDK |
| **UVR / Editor-2** | `GET /rest/products/:id/versions/uvr-summaries` (`VersionService`) | `uvrSummary` direkt am `Version`-Dokument (berechnet bei Upload/Migration/Trigger via `productboard-ldraw`) + Client-Fallback |
| **WASM-Worker** | Separater Server (`packages/worker` Port `3005`, `packages/gateway` Proxy) | `scripts/worker/main.js` + `modules/worker/*.wasm` im `packages/frontend/public/`-Bundle auf **Firebase Hosting** (`gateway` & `broker` entfallen) |
| **LDraw Library** | `packages/backend/assets/ldraw` (490,65 MB, 35.382 Dateien) + lazy `renderLDraw` | Upload in Storage `ldraw-library/...` + vorab gerenderte Part-`.png`s + `ldraw-index.json` Manifest (`Cache-Control: public, max-age=31536000, immutable`) |
| **3D Thumbnails** | Natives C++ `gl` (`^6.0.2`) + `xvfb-run` in `packages/backend/.../render.ts` | **Primär:** Browser-Canvas `1000x1000` PNG beim Upload. **Fallback:** Dedizierter Cloud Run Render-Service (`onObjectFinalized`), **nicht** in Standard Cloud Functions |
| **E-Mail** | Nodemailer + 5 MJML-Templates (`packages/backend/templates/*.mjml`) | Cloud Functions v2 (OTP HTTPS + Firestore Trigger auf `versions`, `issues`, `comments`, `members`) mit Secret-konfiguriertem SMTP/Ethereal-Fallback |

---

## 2. Ziel-Datenmodell (Firestore & Storage)

### 2.1 Firestore-Collections & PII-Trennung
Gemäß Strict-PII- und RBAC-Best-Practices werden öffentlich/teamweit sichtbare Profildaten von privaten Nutzerfeldern getrennt:
- **`users/{userId}`** *(nur Owner `request.auth.uid == userId` oder `admin` lesbar)*:
  `{ userId, email, name, pictureId, consent, emailNotification, admin, created, updated, deleted, schemaVersion }`
- **`users_public/{userId}`** *(für authentifizierte Nutzer lesbar — ersetzt `findUsers` & Creator-/Member-Auflösung ohne E-Mail-Leak)*:
  `{ userId, name, nameLower, pictureId, updated, deleted, schemaVersion }`
- **`authOtpTokens/{tokenId}`** *(0 Client-Zugriff, nur Admin SDK)*:
  `{ tokenId, email, codeHash, attempts, expiresAt, created, usedAt }`
- **`products/{productId}`**:
  `{ productId, userId, name, description, public, created, updated, deleted, memberIds: string[], memberRoles: Record<string, 'manager'|'engineer'|'customer'>, stats: { versionCount, openIssueCount, closedIssueCount, openMilestoneCount, closedMilestoneCount, memberCount }, schemaVersion }`
  - *Hinweis:* `memberIds` (`array-contains`) + `public == true` ermöglichen direkte Sicherheitsregel-konforme Listenabfragen; `memberRoles[uid]` erlaubt `firestore.rules` und `storage.rules` Rollenprüfungen in **1** `get()`-Lookup.
- **`products/{productId}/members/{memberId}`**: `{ memberId, productId, userId, role, created, updated, deleted }`
- **`products/{productId}/versions/{versionId}`**: `{ versionId, productId, userId, baseVersionIds, major, minor, patch, description, modelType, deltaType, imageType, uvrSummary?: UvrVersionSummary, created, updated, deleted }`
- **`products/{productId}/milestones/{milestoneId}`**: `{ milestoneId, productId, userId, label, start, end, openIssueCount, closedIssueCount, created, updated, deleted }`
- **`products/{productId}/issues/{issueId}`**: `{ issueId, productId, userId, milestoneId, assignedUserIds, number, state: 'open'|'closed', label, commentCount, attachmentCount, partCount, created, updated, deleted }`
- **`products/{productId}/issues/{issueId}/comments/{commentId}`**: `{ commentId, productId, issueId, userId, text, action: 'none'|'close'|'reopen', created, updated, deleted }`
- **`products/{productId}/attachments/{attachmentId}`**: `{ attachmentId, productId, userId, name, type, created, updated, deleted }`

### 2.2 Firebase Storage Layout (`storage.rules`)
- `uploads/users/{userId}/avatar.jpg` (bzw. `uploads/avatars/{pictureId}.jpg` für Legacy-Referenzen): Lesen authentifiziert; Schreiben ausschließlich Owner (`uid == userId`, `image/*`, `<= 5 MB`).
- `uploads/products/{productId}/versions/{fileName}` (`{versionId}.{modelType}`, `{versionId}-packed.ldr`, `{versionId}.ldraw-delta`, `{versionId}.png`): Lesen bei `public == true` oder `memberRoles[uid]` oder `admin`; Schreiben bei `admin` oder `manager|engineer`.
- `uploads/products/{productId}/attachments/{attachmentId}/{fileName}`: Lesen nur bei `public == true` oder `memberRoles[uid]` oder `admin` (**schließt bisherige `AttachmentController.downloadAttachment`-Berechtigungslücke!**); Schreiben bei `admin` oder `manager|engineer|customer`.
- `ldraw-library/ldraw-index.json` und `ldraw-library/assets/**`: Öffentlich lesbar (`allow read: if true`), unveränderlich durch Clients (`allow write: if false`, Upload ausschließlich über Admin-Skript mit `Cache-Control: public, max-age=31536000, immutable`).

---

## 3. Paket- & Code-Architektur

### 3.1 `packages/client` (`caddrive-client`)
- Implementiert alle Interfaces aus `packages/common` (`TokenREST`, `UserREST`, `ProductREST`, `MemberREST`, `VersionREST`, `IssueREST`, `CommentREST`, `AttachmentREST`, `MilestoneREST`, `FileREST`) über `firebase/app`, `firebase/auth`, `firebase/firestore`, `firebase/storage`, `firebase/functions`.
- **Konfiguration:** Auto-Bootstrap via `/__/firebase/init.json` (Firebase Hosting) mit Fallback auf Build-Env (`FIREBASE_CONFIG_JSON`) und automatischer Emulator-Umschaltung (`Auth:9099`, `Firestore:8080`, `Functions:5001`, `Storage:9199`) über `?useEmulators=1` / `localhost`-Env-Flag.
- **Echtzeit & Cache:** `FirestoreRealtimeBridge` füttert `CacheAPI` über `onSnapshot` (Produkte, Members, Versions, Milestones, Issues, Comments, Attachments, Users) mit identischen `put*`- und Parent-Notify-Semantiken (`UserMessage` / `ProductMessage`).
- **LDraw Packer & UVR:** Client-seitiger LDraw-Packer (`packLDrawModel` auf Basis von `ldraw-index.json` + Storage-Fetch) erzeugt `${versionId}-packed.ldr` beim `.ldr`-Upload oder on-demand; `getUvrSummaries(productId)` liest `uvrSummary` aus Firestore (Fallback über `productboard-ldraw`).

### 3.2 `packages/functions` (`caddrive-functions`, Node 24 / Cloud Functions v2)
- **HTTPS (`europe-west3`):**
  - `requestEmailOtp`: 6-stelliger OTP-Code (in `dev`/Emulator für `demo@caddrive.com` = `000000`), gehasht in `authOtpTokens/{tokenId}`, Versand via MJML + Nodemailer (`mentawise.com:465` TLS; Absender/Benutzer `mail@caddrive.com`; Zugangsdaten `SMTP_USER`/`SMTP_PASS` via Cloud Secret Manager `defineSecret`, Host/Port/Secure/From über `defineString`/`defineInt`/`defineBoolean` + `.env.<project>`, Fallback auf `jsonTransport` solange `SMTP_PASS` nicht gesetzt ist).
  - `verifyEmailOtp`: Prüft Code (`max 3` Versuche, `10 min` TTL), erstellt/verknüpft Firebase Auth User mit deterministischer `uid == userId`, pflegt `users/{uid}` + `users_public/{uid}`, setzt Claim `{ admin }`, gibt `customToken` zurück.
- **Firestore Trigger:**
  - `onUserWrite`: Synchronisiert `users_public/{userId}` (`name`, `nameLower`, `pictureId`, `updated`, `deleted`).
  - `onMemberWrite`: Synchronisiert `memberIds` & `memberRoles` + `stats.memberCount` auf `products/{productId}`, sendet `member.mjml`.
  - `onVersionWrite`: Aktualisiert `stats.versionCount`, berechnet `uvrSummary` (wenn LDraw-Upload und noch nicht gesetzt), sendet `version.mjml` (`major.minor.patch`-Fix statt `issue.*`).
  - `onIssueWrite` / `onCommentWrite` / `onMilestoneWrite` / `onAttachmentWrite`: Aktualisieren aggregierte Counter (`openIssueCount`, `closedIssueCount`, `openMilestoneCount`, `closedMilestoneCount`, `commentCount`, `attachmentCount`, `partCount`) atomar per Transaktion und versenden E-Mail-Benachrichtigungen (`emailNotification === true`).

### 3.3 `packages/frontend` + `packages/worker` + Hosting
- `packages/frontend` nutzt `packages/client` (minimale UI-Änderungen an `Auth*`, `Root.tsx`, `UserSetting.tsx`, `ProductMemberSetting.tsx`, `loaders/ldraw.ts`, `PartPaletteDrawer.tsx`, `useAuthorizedFileUrl.ts`, `useProductUvrSummaries.ts`).
- **WASM-Worker-Bundling:** `packages/frontend/webpack.common.js` kopiert beim Build `packages/worker/public/scripts/worker/*.js` und `packages/worker/public/modules/worker/*.wasm` nach `packages/frontend/public/`.
- **3D-Render-Strategie:**
  - `ProductVersionSetting`, `ProductVersionEditor`, `ProductVersionMerge`, `ProductVersionVariant` rendern beim Speichern eine `1000x1000` PNG-Vorschau im Browser-Canvas und laden `image` direkt als `${versionId}.png` hoch.
  - Für API-Uploads ohne Thumbnail dokumentiert das Konzept einen dedizierten Cloud Run Renderer (`Dockerfile` mit `xvfb-run` + `gl` + `libxi-dev`/`libgl-dev`), getriggert via Storage `onObjectFinalized`.
- **LDraw CDN/Storage:** `LDRAW_LOADER` & `PartPaletteDrawer` lösen `/rest/parts/<name>` über `ldraw-index.json` → Firebase Storage Download-URL (oder Emulator-Storage-URL) auf.

---

## 4. Automatisierte Daten- & Asset-Migration (`scripts/migrate-to-firebase.mjs`)

Idempotentes CLI-Skript (Firebase Admin SDK + `sqlite3`/`pg`):
```bash
node scripts/migrate-to-firebase.mjs --env dev --dry-run
node scripts/migrate-to-firebase.mjs --env dev
node scripts/migrate-to-firebase.mjs --env prod --dry-run
node scripts/migrate-to-firebase.mjs --env prod
```
**Flags:** `--env dev|prod`, `--dry-run`, `--skip-ldraw`, `--include-deleted`, `--only ldraw|users|data|uploads|verify`, `--source-sqlite <path>`, `--uploads-dir <path>`.

### Migrationsschritte (idempotent & prüfsummen-gesichert)
1. **LDraw Library (`--skip-ldraw` optional):**
   - Scannt `packages/backend/assets/ldraw` (35.382 Dateien, 490,65 MB), rendert optional fehlende Part-`.png`s vorab (`--render-missing-part-pngs`), erzeugt `ldraw-index.json` (lowercase-key → relativer Storage-Pfad + Content-Type) und lädt Dateien mit `Cache-Control: public, max-age=31536000, immutable` parallel hoch (Skip bei identischer Größe/Hash).
2. **Benutzer (`user_entity` → Auth + `users` + `users_public`):**
   - Übernimmt `userId` (`S2Jwh29lB`, `LSPzUfLeO`, `iVYkc8qO0`) 1:1 als Firebase Auth `uid`, setzt Custom Claim `{ admin }`, schreibt `users/{uid}` + `users_public/{uid}` und lädt Avatare (`uploads/{pictureId}.jpg`) nach `uploads/users/{uid}/avatar.jpg` (und Legacy-Alias falls benötigt).
3. **Produkte & Subcollections (`product_entity` → `attachment_entity`):**
   - Standardmäßig nur aktive Datensätze (`deleted IS NULL`; `--include-deleted` für vollständiges Archiv).
   - Berechnet direkt `memberIds`, `memberRoles`, sämtliche `stats`-Counter und `uvrSummary` (via `productboard-ldraw`) und schreibt in `<= 400`-Op Batches.
4. **Upload-Assets (`packages/backend/uploads/`, 184 Dateien / 4,5 MB):**
   - Ordnet jede Version (`modelType`, `deltaType`, `imageType`, `-packed.ldr`) und jedes Attachment gezielt den neuen Storage-Pfaden zu (`uploads/products/{productId}/versions/...`) und meldet verwaiste Dateien aus alten Bench-Läufen im `--dry-run`-Report.
5. **Verifikation & JSON-Report:**
   - Vergleicht SQLite/Postgres-Ist-Zahlen gegen Firestore-Counts und Storage-Objekt-Existenz; schreibt Prüfprotokoll in `tmp/migration-report-<env>.json` bzw. `_system/migrations/`.

---

## 5. Rollout-Pipeline (`Emulator` → `Dev` → `Prod`) & Qualitätsgates

1. **Stufe 1 — Lokal (Firebase Emulators):**
   - `@firebase/rules-unit-testing` gegen `firestore.rules` & `storage.rules` (Anonymous, Public, Customer, Engineer, Manager, Admin, Attachment-Schutz, PII-Trennung).
   - `npm run lint`, `npm test`, `npm run build`.
   - Automatisierte Migration gegen Emulator + Playwright E2E-Suite (`scripts/e2e-firebase.mjs`).
2. **Stufe 2 — Staging / `dev` (`caddrive-dev`, Alias `staging` & `dev`):**
   - `firebase use staging` → Deploy `firestore`, `storage`, `functions`, `hosting` (initial leere Datenbasis; Secrets via `firebase functions:secrets:set SMTP_USER` & `SMTP_PASS`).
   - Playwright + Chrome UI-Verifikation gegen `https://caddrive-dev.web.app` (0 Console-/Page-Errors, 0 HTTP >= 400, 0 Legacy-`/rest/`/`/mqtt`-Calls, WASM-Worker `.stp`/`.FCStd`, LDraw/Editor-2 bzw. Realtime-Sync + Cleanup auf Staging, Screenshots inspiziert).
3. **Stufe 3 — `prod` (`caddrive-prod`):**
   - Erst nach 100 % grüner Staging-Abnahme; `firebase use prod` → Deploy identischer Artefakte (initial leere Datenbasis) → Read-Only Smoke-Tests auf `https://caddrive-prod.web.app` + live Cloud Functions Health/CORS-Checks.
