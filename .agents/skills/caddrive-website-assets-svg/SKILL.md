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
