---
name: caddrive-website-visual-system
description: Enforces the CADdrive Precision Light / Sheet visual system, Tailwind CSS v4 @theme tokens, self-hosted typography, and visual hierarchy across website/. Use when styling layouts, components, cards, headers, footers, or prose in website/.
---

# CADdrive Website Visual System (*Precision Light / Sheet*)

## 1. Color & Surface Tokens (Tailwind v4 `@theme`)
Mirror `packages/frontend/src/styles/root.css` so the marketing site feels like a seamless extension of the CADdrive app:
- **Canvas & Surfaces:**
  - `--color-canvas: #eef1f5` (page background)
  - `--color-surface: #ffffff` (cards, sheets, elevated panels)
  - `--color-subtle: #f6f8fa` (header bar, subtle callouts, table headers)
  - `--color-muted: #f8fafc` (secondary containers)
  - `--color-hover: #f1f5f9` (interactive hover states)
- **Borders:**
  - `--color-border-subtle: #e2e8f0`
  - `--color-border-default: #d0d7de`
  - `--color-border-control: #cbd5e1`
  - `--color-border-control-hover: #94a3b8`
- **Typography & Inks:**
  - `--color-ink-strong: #0f172a` (headings, primary metrics)
  - `--color-ink-primary: #1f2328` (body copy)
  - `--color-ink-label: #334155` (labels, metadata)
  - `--color-ink-secondary: #475569` (subtitles, captions)
  - `--color-ink-muted: #656d76` (footnotes, timestamps)
- **Accents & Semantic Status:**
  - `--color-accent-primary: #15803d` (primary CTA & Precision Green, >= 4.5:1 with white text)
  - `--color-accent-focus: #2563eb` (focus rings, technical links)
  - `--color-accent-indigo: #4f46e5` (FEM / engineering highlights)
  - `--color-accent-warning: #d97706` (caution / FEM yellow)
  - `--color-accent-danger: #dc2626` (error / FEM red)
  - `--color-header-underline: #fd8c73` (active nav indicator)

## 2. Self-Hosted Typography
- **Zero external font CDNs:** Load `@fontsource/plus-jakarta-sans` (400, 500, 600, 700) and `@fontsource/jetbrains-mono` (400, 500) locally.
- **Scale & Measure:** Prose width max `65ch–72ch` for comfortable reading; generous section rhythm (`py-16 lg:py-24`) and card padding (`p-6 lg:p-8`).

## 3. Card & Sheet Craft
- Crisp `1px solid var(--color-border-default)` borders, `rounded-xl` (`12px`) or `rounded-lg` (`8px`), subtle `shadow-xs` (`0 1px 2px rgba(15, 23, 42, 0.04)`).
- Never use generic heavy drop shadows, neon gradients, or dark-mode marketing clichés.
- Align multi-column card grids cleanly (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`, equal-height cards with `flex flex-col justify-between`).

## 4. Tailwind v4 `@theme` Pitfall
- Never use `max-w-sm` or `max-w-md` (or `max-w-lg`) when `--spacing-sm` / `--spacing-md` / `--spacing-lg` are defined in `@theme` (`global.css`), because Tailwind v4 resolves those `max-w-*` utilities from the `--spacing-*` token (e.g., `max-w-sm` collapses to `0.5rem`!). Use explicit arbitrary widths like `max-w-[22rem]` or container scale tokens that do not collide with `--spacing-*` (such as `max-w-prose` or `max-w-7xl`).

## 5. Multilingual & RTL Support (`dir="rtl"`)
- Set `dir="rtl"` on `<html>` for `ar` and `dir="ltr"` for `en`, `de`, `es`, `zh`, `fr`, `ja`.
- Prefer CSS/Tailwind logical utilities (`ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`, `text-end`, `start-*`, `end-*`) over physical `ml-*`/`mr-*`/`text-left` in shared components.
- Keep `<code>`, `<pre>`, CLI commands, and technical package/token names `dir="ltr"`.
- Extend sans font-family after `Plus Jakarta Sans` with crisp local/system CJK & Arabic fallbacks (never external font CDNs).
