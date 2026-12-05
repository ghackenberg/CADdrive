---
name: caddrive-ts-react17-architecture
description: Enforces CADdrive TypeScript strictness, React 17.0.2 compatibility, SSR-safe hooks and pure modules, URL query preservation, and monorepo build/test gates across all packages/*. Use when editing TypeScript, React components, hooks, functions, or Node scripts.
---

# CADdrive TypeScript, React 17 & Monorepo Architecture

## 1. Strict TypeScript & ESLint Discipline
- Root `tsconfig.json` enforces `noImplicitAny`, `noImplicitOverride`, `noImplicitReturns`, `noImplicitThis`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedIndexedAccess`, and `noPropertyAccessFromIndexSignature`.
- **Avoid:** non-null assertions (`!`), `as any` casts, unused imports/locals, and unchecked indexed property reads (`const item = list[i]; if (!item) return`).
- **Import Ordering (`.eslintrc.json`):** Enforce `import/order` strictly — groups `builtin` → `external` (with `@nestjs/*` and `react*` before, `productboard-*` after) → `internal` → `sibling`/`parent`, alphabetized case-insensitively with blank lines between groups. Frontend also enables `eslint-plugin-regex`.

## 2. React 17 & Frontend State Rules
- **React `17.0.2` (NO `React.useId()`):** `React.useId()` does not exist in React 17. Use explicit ID props or deterministic module-scoped counters (see `useStableIdPrefix` in `components/tabs/SignatureTabs.tsx` or `modalHeadingCounter` in `components/modal/Modal.tsx`).
- **Immutable Renders & Memos:** NEVER call `.reverse()`, `.sort()`, or `.splice()` directly on props, state, or hook arrays during render or inside `useMemo` (e.g., `{products.reverse().map(...)}` mutates state). Always clone first (`[...items].reverse()` or `items.slice().sort(...)`).
- **SSR-Safe Hooks & Pure Module Separation:**
  - Context hooks (such as `React.useContext(UserContext)` in `scripts/hooks/list.ts`) MUST safely handle `undefined` when components render outside providers in Node SSR unit tests (`node --test`).
  - Keep pure domain helpers (colors, camera framing, table sorting/filtering, diffing) free of DOM, WebGL, or Firebase side effects (pattern: `functions/materialColor.ts`, `functions/tableEngine.ts`, `functions/modelFraming.ts`) so `packages/frontend` unit tests run directly in Node.
- **Preserve Query & History State:** Navigation and filter updates (`replace`, `push`, `Redirect`) MUST use `useDisplayLocation()` (`contexts/DisplayLocation.ts`) and `useAsyncHistory()` (`hooks/navigation.ts`) and preserve existing search params (especially `?useEmulators=0`), `hash`, and `state`.
- **Keep Views Modular:** Extract pure computations into `packages/frontend/src/scripts/functions/*` and stateful side effects into `packages/frontend/src/scripts/hooks/*` instead of growing monolithic view files (such as `ProductVersionMerge.tsx`).

## 3. Monorepo & ESM/CJS Interop
- `packages/ldraw` sets `"type": "module"` + `"module": "ES2022"` while omitting `.js` extensions on relative TypeScript imports. Node `.mjs` scripts (like `scripts/migrate-to-firebase.mjs`) must target compiled CommonJS test/CJS bridges (`bin-test` via `tsconfig.test.json`, and `packages/frontend/test/register-workspaces.cjs` for frontend Node tests).
- If `tsc` hits heap limits on large workspaces, increase memory: `$env:NODE_OPTIONS='--max-old-space-size=6144'`.

## 4. Required Verification Gates
Root `package.json` has `lint`, `build`, and `test`, **no** `typecheck` script, and CI runs `build` + `lint` only. Always verify **all four** for each touched workspace:
1. `npm run lint --workspace=<pkg>` (or `npm run lint`)
2. `npx tsc -p packages/<pkg>/tsconfig.json --noEmit`
3. `npm test --workspace=<pkg>` (available on `productboard-client`, `productboard-fem`, `productboard-ldraw`, `productboard-frontend`, `productboard-functions`)
4. `npm run build --workspace=<pkg>` (or `npm run build`)
