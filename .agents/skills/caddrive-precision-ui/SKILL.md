---
name: caddrive-precision-ui
description: Enforces CADdrive's "Precision Light / Sheet" UI system, 12-token CSS/TSX linter rules, shared UI primitives (Toolbar, ToggleSwitch, Table, Modal, SignatureTabs, SignatureSidebar, BorderLayout, EditorIcons), and responsive/a11y touch targets. Use whenever editing packages/frontend/src/styles/** or packages/frontend/src/scripts/components/**.
---

# CADdrive Precision UI & Design-Token Guide

## 1. Two-Layer Token Law (Hard Gate)
1. **`packages/frontend/src/styles/tokens.css` is frozen at 12 tokens:**
   - `--font-size-xs`, `--font-size-sm`, `--font-size-md`, `--font-size-lg`, `--font-size-xl`, `--font-size-2xl` (6)
   - `--space-sm` (`0.5rem`), `--space-lg` (`1rem`) (2)
   - `--radius-sm`, `--radius-md`, `--radius-lg`, `--radius-pill` (4)
   - `root.css` MUST import `./tokens.css` first. **NEVER** add, rename, or remove tokens in `tokens.css` — `packages/frontend/scripts/lint-design-tokens.cjs` and `packages/frontend/test/designTokens.test.ts` fail immediately (`MAX_TOTAL_TOKENS = 12`).
2. **No raw length units in CSS or TSX inline styles:**
   - For `padding*`, `margin*`, `gap`, `row-gap`, `column-gap`, `font-size`, `border-radius`, and positioning (`top/right/bottom/left/inset*`), use only `var(--space-*)`, `var(--font-size-*)`, `var(--radius-*)`, `0`, `auto`, `50%`, `100%`, or single-step `calc(var(--space-sm) - 1px|2px)`.
   - Never pass raw `px`/`rem`/`em`/`%` values for those properties in JSX `style={{ ... }}`, `*Style` objects, or `.style.*` assignments.
3. **Use semantic colors & layers from `packages/frontend/src/styles/root.css`:**
   - Avoid hardcoded hex colors (`#...`) or arbitrary `z-index` numbers in view/widget CSS and inline SVGs; add missing semantic tokens to `root.css` (not `tokens.css`) instead.
   - Use `--surface-*`, `--border-*`, `--ink-*` (including `--ink-inverse`), `--accent-*`, `--header-*`, and `--layer-dropdown` / `--layer-modal`.
   - Semantic pair coding: Model A = blue (`--accent-focus`), Model B = green (`--accent-primary` / `--accent-primary-hover`).
   - Preserve existing unit-test-pinned CSS exceptions where present (`appHeader.test.ts`, `toolbarUi.test.ts`, `productVersionUi.test.ts`, `overviewCharts.test.ts`, and the scientific FEM gradient in `ProductVersionEditor.css`).

## 2. Mandatory Shared Primitives (No Roll-Your-Own UI)
- **Toolbars & Action Bars:** Use `Toolbar`, `ToolbarGroup`, `ToolbarSeparator`, `ToolbarSpacer`, `ToolbarButton` (`default|primary|success|subtle|info|danger`), `ToolbarDropdown`, `ToolbarSelect` (`components/toolbar/Toolbar.tsx`). Do not introduce raw custom toolbar button classes.
- **Switches / Binary Filters:** Use `ToggleSwitch` (`components/controls/ToggleSwitch.tsx`, `single` or `dual` tone/modes, `inline|pill` surface), never raw `<input type='checkbox'>` toggles.
- **Navigation Tabs & Sidebars:** Use `SignatureTabs` / `SignatureTabPanel` (`components/tabs/SignatureTabs.tsx`), `SignatureSidebar` / `SignatureSidebarSearch` / `SignatureSidebarSection` / `SignatureSidebarEmpty` (`components/layout/SignatureSidebar.tsx`), and `BorderLayout` (`components/layout/BorderLayout.tsx`) for full-height workbenches.
- **Data Tables:** Use `Table<T>` (`components/widgets/Table.tsx`) + `functions/tableEngine.ts` + `hooks/useTableState.ts`. Always provide stable `rowKey` (never array index keys) and `.table-hide-*` classes (never `:nth-child()` column hiding).
- **Modals & Dialogs:** Use `Modal` (`components/modal/Modal.tsx`), `BaseModal`, `ConfirmDialog`, `NoticeDialog`, `FormModalFooter` (`components/modal/*`). Never call `window.alert()`, `window.confirm()`, or `window.prompt()`.
- **Icons:** Add reusable SVG icons to `components/icons/EditorIcons.tsx` using `currentColor` or `root.css` variables; avoid inline `<svg>` with hardcoded hex colors inside panels/views.
- **User Avatars & Names:** Use `ProductUserPicture` / `ProductUserName` (`components/values/`) backed by `useUsersMap` + `pickFreshestUser` (`components/widgets/UserPicture.tsx`).

## 3. Layout, Responsive & Accessibility Checklist
- **Single Shell Topbar:** Global navigation and breadcrumbs live in `AppHeader` (`components/layout/AppHeader.tsx`, `AppHeaderContent.tsx`). Do not add secondary white topbars inside views.
- **Floating Centered Overlays:** Any `position: absolute; left: 50%; transform: translateX(-50%)` overlay or pill MUST set `width: max-content; white-space: nowrap` (with `max-width`) so it does not shrink-to-fit into `<= 50%` width and wrap awkwardly.
- **Compact & Short-Landscape Media Query:** Always pair tablet/mobile breakpoints with short-landscape (`COMPACT_MEDIA_QUERY` in `components/layout/BorderLayout.tsx`):
  `@media screen and (max-width: 1023px), screen and (max-height: 500px) and (orientation: landscape)`
  Ensure **all** interactive touch controls keep at least `44px` (`2.75rem`) min-height inside both conditions (never shrink back down in landscape).
- **Interactive Semantics:** Every clickable control MUST be a `<button type='button'>` (with `disabled={...}` during async work) or `<a href=...>` / `<NavLink>`. Never use `<a onClick>` without `href`, `<div onClick>`, or `<li onClick>` without keyboard/ARIA semantics.

## 4. Verification Before Done
Run from repo root (PowerShell 5.1 `; if ($?)` chaining):
```powershell
npm run lint --workspace=productboard-frontend ; if ($?) { npm run test --workspace=productboard-frontend } ; if ($?) { npm run build --workspace=productboard-frontend }
```
Also run `npx tsc -p packages/frontend/tsconfig.json --noEmit` to catch type issues outside `tsconfig.test.json`.
