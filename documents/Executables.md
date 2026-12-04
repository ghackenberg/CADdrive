# CADdrive executables

You can run **CADdrive** in Firebase development mode (current frontend/client stack) or legacy local server mode.

## Firebase Development Mode (Default on `localhost`)

When opening **CADdrive** on `localhost`, `127.0.0.1`, or `[::1]` (for example `http://localhost:3002/products` or `http://localhost:5000/products`), [`packages/client/src/firebase.ts`](../packages/client/src/firebase.ts) **automatically routes Auth (`:9099`), Firestore (`:8080`), Storage (`:9199`), and Functions (`:5001`) to the local Firebase Emulator Suite** — no query parameter is required.

Therefore, **local Firebase Emulators must be running** during normal local development (otherwise requests to `:8080`/`:9099`/`:9199`/`:5001` fail with `ERR_CONNECTION_REFUSED`). Note that `npm run dev` alone does **not** start the Firebase Emulators.

### Option A: One-Command Local Firebase Dev Stack (`dev:local`, Recommended)

Starts the seeded Firebase Emulator Suite (`127.0.0.1`), builds `productboard-worker`, and launches the Webpack Dev Server (`:3002`) in parallel — without requiring legacy NestJS/MQTT servers (`backend`/`gateway`/`broker`):

```bash
npm run dev:local
```

Or run the Firebase Emulators and workspace dev servers in two separate terminals:

```bash
# Terminal 1: Start Firebase Emulator Suite (auto-builds functions if needed and auto-seeds Auth/Firestore/Storage)
npm run emulators

# Terminal 2: Start Webpack dev server (http://localhost:3002) and legacy/local workspace processes
npm run dev
```

Then open `http://localhost:3002/products` (or `http://127.0.0.1:3002/products`).

### Option B: Firebase Hosting Emulator (`:5000`)

```bash
npm run build:firebase
npm run emulators
```

Then open `http://localhost:5000/products` (serves static frontend bundles and `/__/firebase/init.json`).

### Emulator Snapshot Persistence & Manual Re-Seeding

`npm run emulators` (`scripts/start-emulators.mjs`) automatically:
- Imports `.firebase/emulator-data` on startup (when present) and exports changes on exit (`--export-on-exit=./.firebase/emulator-data`),
- Verifies Auth (`127.0.0.1:9099`), Firestore (`127.0.0.1:8080`), and Storage (`127.0.0.1:9199`, including `ldraw-library/ldraw-index.json`), and
- Runs `npm run emulators:seed` (`node scripts/migrate-to-firebase.mjs --env emulator`, automatically building `productboard-ldraw` CommonJS helpers if needed and falling back to a minimal `demo@caddrive.com` demo seed if `database.sqlite` is absent) plus `firebase emulators:export` whenever any emulator store is empty.

To manually seed or force a clean re-seed at any time:

```bash
# Re-run seeding against already running emulators:
npm run emulators:seed

# Or start emulators from a clean slate and force a fresh seed + snapshot export:
npm run emulators -- --reseed
```

In `emulator` (and `dev`) mode, email OTP login accepts `demo@caddrive.com` with verification code `000000`.

### Overriding Emulator vs. Cloud (`caddrive-dev`) Routing

`isEmulatorsEnabled()` evaluates overrides in the following order (`query > sessionStorage > localStorage > global > hostname`):

- **Use cloud `caddrive-dev` from `localhost`** (no local emulators required):
  - Append `?useEmulators=0` or `?useEmulators=false` to the URL (e.g. `http://localhost:3002/products?useEmulators=0`) — automatically persisted in `sessionStorage` for the current browser tab and preserved across app redirects/navigation, **or**
  - Set `localStorage.setItem('caddrive_use_emulators', '0')` in DevTools.
- **Force local emulators on another host**:
  - Append `?useEmulators=1` or `?useEmulators=true`, **or**
  - Set `localStorage.setItem('caddrive_use_emulators', '1')`.
- Remove the storage keys (`sessionStorage.removeItem('caddrive_use_emulators')` / `localStorage.removeItem('caddrive_use_emulators')`) to return to the automatic `localhost` default.

## Legacy Backend Development Mode

Start the legacy NestJS/TypeORM workspace stack in development mode as follows:

```bash
npm run migration:run
npm run dev
```

## Production mode

Start the software in production mode as follows:

```bash
npm run clean
npm run build

# Mail configuration

export SMTP_HOST=<host name or IP address>
export SMTP_PORT=<port number>
export SMTP_SECURE=<true|false>
export SMTP_AUTH_USER=<user name>
export SMTP_AUTH_PASS=<password>

# Database configuration

export TYPEORM_TYPE=<sqlite|postgres>
# ... for sqlite
export TYPEORM_DATABASE=<path to sqlite database file>
# ... for postgres
export TYPEORM_HOST=<host name or IP address>
export TYPEORM_PORT=<port number>
export TYPEORM_DATABASE=<database name>
export TYPEORM_USERNAME=<user name>
export TYPEORM_PASSWORD=<passwpord>

npm run migration:run
npm start
```
