---
name: caddrive-3d-cad-emulator
description: Prevents recurring Three.js, LDraw, Browser-FEM, and Firebase Emulator/Hosting/Functions traps in CADdrive. Use when working on 3D viewers, LDraw loaders, FEM overlays/workers, Firebase rules/functions, or local emulator and E2E workflows.
---

# CADdrive 3D / LDraw / FEM & Firebase Emulator Playbook

## 1. Three.js, LDraw & FEM Guardrails
- **`Box3.isEmpty()` + `NaN` Poisoning:** Three.js `Box3.isEmpty()` returns `false` when coordinates contain `NaN`, poisoning `box.union()` and camera framing. Always guard bounds with `isFiniteBox(box)` (`packages/frontend/src/scripts/functions/modelFraming.ts`) before expanding or framing boxes.
- **Safe `Group.children` Reparenting:** Never iterate `for (const child of group.children)` while moving children into another `Object3D` (`other.add(child)` mutates `group.children` in place and skips every second element). Always iterate a shallow clone `[...group.children]`.
- **`LDrawLoader.parse` Hang Bug (`three@0.151.3`):** The 2-argument `LDrawLoader.parse` ignores `onError` and stalls indefinitely on missing parts. Use `parseLDrawSnippet(...)` (`packages/ldraw/src/main.ts`, backed by `partsCache.parseModel`) and ensure `ensureFirebase()` and `hasLDrawIndexLoaded()` (`productboard-client`, used in `packages/frontend/src/scripts/loaders/ldraw.ts` and `functions/variantCollage.ts`) complete before 3D parsing/DnD/thumbnails.
- **FEM Overlays & Worker Hygiene:** Tag non-model scene objects with `FEM_OVERLAY_GROUP_NAME` (`'__fem_overlay__'`) and disable picking via `NOOP_RAYCAST` (`packages/frontend/src/scripts/functions/femOverlay.ts`, `modelGrid.ts`) so `ModelTreeDiff`, camera framing (`modelFraming.ts`), and raycasting ignore helpers. Cancel stale FEM worker runs via generation checks and `cancelFemSimulation()` / `terminate()`.

## 2. Firebase Emulator & Local Dev Rules
- **Always use `127.0.0.1`, never `localhost`:** `firebase.json` binds all local emulators to IPv4 `127.0.0.1` (Auth `9099`, Functions `5001`, Firestore `8080`, Storage `9199`, Hosting `5000`, UI `4000`, Hub `4400`, Logging `4500`). Using `localhost` triggers `::1` `ECONNREFUSED` or Happy-Eyeballs delays; keep `resolveEmulatorHost()` (`packages/client/src/firebase.ts`) returning `'127.0.0.1'`.
- **Standard Local Start:** Run `npm run dev:local` (or `npm run emulators` alongside `npm run dev`). Append `?useEmulators=0` (persisted per tab in `sessionStorage`) to connect `localhost` to cloud `caddrive-dev`.
- **Rules & Storage Tests:** `npm run test:rules` uses `firebase emulators:exec --only firestore,storage`. When running `firebase emulators:exec` manually with cross-service `firestore.exists`/`firestore.get` calls in `storage.rules`, pass `--project caddrive-dev`.
- **Playwright E2E:** Use `npm run test:e2e` (`scripts/e2e-firebase.mjs`) with Playwright Chromium for multi-tab WebGL/Worker tests rather than relying on system Chrome builds.

## 3. Firebase Hosting & Cloud Functions v2 Traps
- **Cache-Control (`firebase.json`):** Only content-hashed assets (`/scripts/frontend/*.*.js`, `**/*.wasm`, and `**/@(modules|images|fonts)/**`) may set `public, max-age=31536000, immutable`. Catch-all `**` and `/@(index|404).html` MUST stay `no-cache`.
- **Secret Manager Pinning:** Cloud Functions v2 pin secret versions at deploy time. After running `firebase functions:secrets:set`, always redeploy functions (`firebase deploy --only functions`) and trim trailing CRLF from secret values when reading them in runtime helpers.
