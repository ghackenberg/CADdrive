---
name: caddrive-website-seo-i18n
description: Enforces bilingual en/de i18n parity, type-safe translation keys, SEO/GEO/JSON-LD (including ImageObject), llms.txt, legacy static redirects, and canonical English Plausible tracking across website/. Use when configuring routing, translations, metadata, JSON-LD, or analytics.
---

# CADdrive Website SEO, GEO, i18n & Canonical Plausible Tracking

## 1. Type-Safe Multilingual i18n (`en`, `de`, `es`; planned `zh`)
- Single source of truth: `LOCALES = ['en', 'de', 'es'] as const` (with `zh` planned), `DEFAULT_LOCALE = 'en'`, `x-default` = `en`.
- Secondary locale UI dictionaries (`de`, `es`, etc.) MUST be typed as `Record<TranslationKey, string>` so missing keys fail `npx astro check`.
- Every route must have a symmetric `routeId` mapped via `getLocalizedPath(routeId, locale)` so:
  - `LanguageSwitcher` preserves the current page across all active locales (falling back cleanly if a post is single-locale).
  - `<link rel="alternate" hreflang="en|de|es|x-default">` and `og:locale` / `og:locale:alternate` are emitted automatically for all active locales.
  - Plausible analytics normalizes every localized path via `ROUTE_CANONICAL_PATH` to its canonical English `/en/...` path.
- Static root `/` (`src/pages/index.astro`) performs client-side `navigator.languages` redirect (`de*` -> `/de/`, `es*` -> `/es/`, fallback `/en/`) with `<meta http-equiv="refresh" content="0;url=/en/">` and `<link rel="canonical" href="https://caddrive.org/en/">`.

## 2. SEO, GEO & JSON-LD
- Every page sets unique `<title>`, `<meta name="description">`, `<link rel="canonical">`, `og:*`, and `twitter:*` tags pointing to `1200x630` PNG social previews.
- Emit valid `<script type="application/ld+json">` using a typed builder:
  - Sitewide: `Organization`, `WebSite`
  - Product/Features: `SoftwareApplication`
  - Pages/Legal/Research: `WebPage`, `BreadcrumbList`, `FAQPage` (where Q&A exists)
  - Blog: `BlogPosting`
  - Academy: `LearningResource`
  - **Visuals:** `ImageObject` for key app screenshots and custom diagrams (for image search & GEO).
- Provide `robots.txt`, `llms.txt`, `/rss.xml`, localized `404.html`, and static HTML redirect pages (`<meta http-equiv="refresh">` + `rel="canonical"`) for all legacy `caddrive.org` WordPress URLs.

## 3. Plausible Canonical English Route Normalization
- Use `https://analytics.mentawise.com` (`domain: 'caddrive.org'`) in manual pageview mode.
- Before calling `plausible('pageview', { u: ... })`, normalize any localized URL (e.g. `/de/funktionen/`) via the central `ROUTE_CANONICAL_PATH` map to its **canonical English URL** (`https://caddrive.org/en/features/`) so English and German views are aggregated without double-counting.

## 4. Technical Accuracy & Double-Blind Guard
- **Never** mention outdated WordPress claims (HTTP+MQTT broker, decorator REST/ORM, OpenFOAM CFD, "CostAster", external LeoCAD as primary workflow, paid pro-rata billing, partner data sharing).
- **Double-Blind:** **Never** link or refer to anonymized `BrickCAD` ICED 2027 manuscripts.

## 5. Astro 7 Content Collections & `.gitignore` Hygiene
- In `src/content.config.ts`, set `generateId: ({ entry }) => entry.replace(/\.mdx$/, '')` on `glob()` loaders so `en.mdx` and `de.mdx` files with identical localized `slug` values (e.g., `blog`, `browser-hexa8-fem-simulation`) do not collide.
- Ensure root `.gitignore` anchors `/public` (not unanchored `public`) so `website/public/` (`CNAME`, `robots.txt`, `llms.txt`, `og/`, `posters/`) is never accidentally ignored; verify with `git check-ignore -v website/public/CNAME`.

## 5. 7-Locale Parity (`en`, `de`, `es`, `zh`, `fr`, `ja`, `ar`)
- `LOCALES = ['en', 'de', 'es', 'zh', 'fr', 'ja', 'ar'] as const`, `DEFAULT_LOCALE = 'en'`, `x-default = 'en'`.
- Every locale UI dictionary MUST satisfy `Record<TranslationKey, string>`.
- Every localized URL across all 7 locales MUST normalize to its canonical `/en/...` path in `ROUTE_CANONICAL_PATH` before dispatching `plausible('pageview', { u: ... })`.
- LanguageSwitcher & `LOCALES` order: `['en', 'de', 'es', 'fr', 'zh', 'ja', 'ar']` (Latin-script languages first, then CJK `zh`/`ja`, then RTL `ar`).
