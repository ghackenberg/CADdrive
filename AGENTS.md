# CADdrive Repository Agent Guide

Monorepo (`productboard`) for collaborative 3D CAD product design using TypeScript (`^4.9.3`), React (`17.0.2`), Three.js (`^0.151.3`), LDraw, Browser FEM, and Firebase. Requires Node `^20` and npm `^10`.

## 1. Workspace Layout (`packages/*`, 14 Workspaces)

| Workspace | Package Name | Purpose | Has `test` |
| :--- | :--- | :--- | :---: |
| `packages/fem` | `productboard-fem` | Structural FEM solver, part catalog & physics | Yes |
| `packages/codeaster` | `productboard-codeaster` | Code_Aster FEM runner integration | — |
| `packages/ldraw` | `productboard-ldraw` | LDraw parser, operations & model graph (`"type": "module"`) | Yes |
| `packages/brep` | `productboard-brep` | OpenCascade B-Rep geometry helpers | — |
| `packages/freecad` | `productboard-freecad` | FreeCAD converter integration | — |
| `packages/common` | `productboard-common` | Shared DTOs, schemas & domain types | — |
| `packages/client` | `productboard-client` | Firebase client, cache & REST/storage APIs | Yes |
| `packages/database` | `productboard-database` | Legacy/SQL database entities & migrations | — |
| `packages/broker` | `productboard-broker` | MQTT broker setup | — |
| `packages/backend` | `productboard-backend` | NestJS backend services & renderer | — |
| `packages/worker` | `productboard-worker` | Background worker tasks | — |
| `packages/frontend` | `productboard-frontend` | React 17 + Webpack 5 web application | Yes |
| `packages/gateway` | `productboard-gateway` | API gateway | — |
| `packages/functions` | `productboard-functions` | Cloud Functions v2 + Firestore/Storage rules | Yes |

## 2. Command & Verification Gate Matrix

Root `package.json` exposes `build`, `lint`, and `test`, **not** a standalone `typecheck` script, and `.github/workflows/static-code-analysis.yml` runs `npm run build` + `npm run lint` only. Always run explicit TypeScript checks and package tests on modified workspaces:

| Gate | Command | Notes |
| :--- | :--- | :--- |
| Monorepo Build | `npm run build` | Builds all 14 workspaces (`build:firebase` builds Firebase-deployed subset) |
| Monorepo Lint | `npm run lint` | Frontend also runs `node scripts/lint-design-tokens.cjs` |
| Workspace Typecheck | `npx tsc -p packages/<pkg>/tsconfig.json --noEmit` | Mandatory because root `package.json` has no `typecheck` script |
| Workspace Tests | `npm test --workspace=<pkg>` | Run on `client`, `fem`, `ldraw`, `frontend`, `functions` (or root `npm test`) |
| Frontend Gates | `npm run lint --workspace=productboard-frontend` & `npm run test --workspace=productboard-frontend` & `npm run build --workspace=productboard-frontend` | Covers ESLint, design-token linter, `tsconfig.test.json`, and Webpack bundle |
| Local Dev Stack | `npm run dev:local` (or `npm run emulators` + `npm run dev`) | Emulators bind IPv4 `127.0.0.1` (`?useEmulators=0` bypasses to cloud `caddrive-dev`) |
| Rules / E2E | `npm run test:rules` / `npm run test:e2e` | `firebase emulators:exec --only firestore,storage ...` / Playwright Chromium |

Windows PowerShell 5.1 note: chain commands with `; if ($?) { ... }` instead of `&&`.

## 3. Project Skills (`.agents/skills/`)

Load the relevant skill before editing code in its domain:

- [caddrive-precision-ui](.agents/skills/caddrive-precision-ui/SKILL.md) — Use when editing `packages/frontend/src/styles/**` or `packages/frontend/src/scripts/components/**` (12-token law, `root.css` semantic colors/layers, shared UI primitives, compact/short-landscape touch targets, and accessibility).
- [caddrive-ts-react17-architecture](.agents/skills/caddrive-ts-react17-architecture/SKILL.md) — Use when writing or refactoring TypeScript/React code across `packages/*` (strict `tsconfig.json`, `import/order`, React 17 rules without `useId`, SSR-safe hooks/pure modules, URL query preservation, and ESM/CJS interop).
- [caddrive-3d-cad-emulator](.agents/skills/caddrive-3d-cad-emulator/SKILL.md) — Use when working on Three.js scenes, LDraw loading/reparenting, FEM overlays/workers, or Firebase Emulator, Hosting cache headers, and Cloud Functions v2 secrets.
