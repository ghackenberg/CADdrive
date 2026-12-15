---
name: caddrive-website-assets-svg
description: Governs creation and mandatory pixel-level review of all visual assets (app screenshots, 1200x630 social previews, and custom Precision Light SVGs) for website/. Use whenever generating, embedding, or reviewing raster images or SVGs.
---

# CADdrive Website Visual Assets & Custom SVG Standard

## 1. Consistent *Precision Light / Sheet* Asset Style
All visual assets must be freshly created in one cohesive technical-sheet aesthetic:
- **App Screenshots:** High-DPI (`deviceScaleFactor: 2`), clean window framing, zero dev-console/toast clutter, crisp `1px solid #d0d7de` frame and `rounded-xl` border in UI.
- **Custom SVGs (Architecture, 3-Tier UVR, Browser HEXA8 FEM, 3-Pane Merge, Version Tree):**
  - Explicit `viewBox` (integer coordinates), `shape-rendering="geometricPrecision"`.
  - Use *Precision Light* palette: `#ffffff` nodes, `#f6f8fa` subtle bands, `#d0d7de`/`#cbd5e1` strokes (`1.5px`), `#1f2328` primary text, `#475569` secondary labels, `#15803d` green / `#2563eb` blue / `#d97706` amber / `#dc2626` red semantic accents.
  - Every informative SVG MUST include `role="img"`, `aria-labelledby="<id>"`, `<title id="<id>">`, and `<desc>` (or `aria-hidden="true"` if purely decorative).
  - Never allow text clipping, overlapping labels, or truncated arrows inside SVG `viewBox` bounds.
- **Social Preview Images (`1200x630` PNG):** Clean *Precision Light* card layout with CADdrive mark, crisp title/category badge, and subtle grid/schematic accent.

## 2. Mandatory Asset Review Gate (Rasterize SVGs to PNG!)
- **Every** newly created raster image (`screenshots/*.png`, `og/*.png`, `posters/*.png`) AND **every** custom SVG MUST be visually inspected before shipping.
- **SVG Rasterization Rule:** Render every standalone or inline SVG to a PNG using Playwright/Headless Chromium (`deviceScaleFactor: 2`) and inspect the rendered PNG pixels directly via `read_file` to verify zero text overlap, zero clipping (give SVG pill `<rect>` elements >= `24px` horizontal padding beyond text width), crisp strokes, and balanced whitespace.
- **Screenshot Double-Blind & Diff Check:** When capturing live app screenshots from local emulator seed data, verify that breadcrumbs, version messages, and author names contain zero `ICED27`/`ICED 2027`/`BrickCAD`/`EXP-*` benchmark strings, and that compare/merge views show expanded diff trees rather than collapsed `0 bricks` stubs.

## 3. Inline Blog Figure Placement & Prose Rhythm
- **Weave Visuals Into Prose:** Never stack screenshots and diagrams in a generic block above a blog article. Register each illustrated post's assets in `website/src/lib/blog-visuals.ts` and embed them directly in the relevant MDX sections via `<Figure postId="<postId>" locale="<locale>" kind="screenshot|diagram" />` (injected by `BlogPostView.astro` using `BlogFigure.astro`).
- **Paragraph Framing (Calm Reading Rhythm):**
  - Every heading (`#`, `##`, `###`, …) MUST be followed immediately by a prose paragraph (never directly by a list, table, code snippet, `<Figure />`, or another heading).
  - Every `<Figure />`, list, table, and fenced code snippet MUST be both preceded and followed by a prose paragraph (never stacked back-to-back and never left as the final block without a closing paragraph).
  - Enforced by `blog-inline-figures` and `blog-prose-rhythm` in `website/scripts/lint-website.ts`.
