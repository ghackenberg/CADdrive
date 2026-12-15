---
name: caddrive-website-ux-a11y
description: Enforces WCAG 2.2 AA accessibility, scannable cognitive-load-friendly UX, responsive 0px-overflow layouts, and keyboard/screen-reader semantics across website/. Use when building or reviewing navigation, pages, cards, embeds, or mobile drawers.
---

# CADdrive Website UX & Accessibility (WCAG 2.2 AA)

## 1. Scannability & Cognitive Load
- **No Walls of Text:** Break technical explanations into concise lead paragraphs (`<= 3` lines), scannable bullet lists, comparison tables, or paired screenshot/diagram cards.
- **Uniform Feature Sections (`FeaturesPageView`):** Every feature card on `/features/` MUST follow one identical contract: badge + `<h2>` + 1-paragraph `summary` + structured `items` bullet list (`<strong>{title}:</strong> {body}` for every bullet) + 16:10 `diagram`/`screenshot` tabs. Never mix plain-string `bullets`, bullet-less `summary`-only sections, or `summary`-less `items` sections. Within each locale, `title`, `summary`, `item.title` (bold), and `item.body` (non-bold) lengths must stay within `±5%` of that locale's mean. Enforced by `features-section-uniformity` and `features-text-length-balance` in `website/scripts/lint-website.ts`.
- **Balanced Home Capabilities & Showcase Captions (`HomePageView`):** Within each locale, Core Capabilities (`caps[].title`, `caps[].body`) and Showcase Screenshot Captions (`showcaseCards[].title`) must stay within `±5%` of that locale's mean. Enforced by `home-text-length-balance` in `website/scripts/lint-website.ts`.
- **Balanced Docs Overview Cards (`DocsPageView`):** Within each locale, `userTrack`/`devTrack` (`title`, `summary`, `topics[]`) and `quickLinks[]` (`label`, `desc`) must stay within `±5%` of that locale's mean. Enforced by `docs-text-length-balance` in `website/scripts/lint-website.ts`.
- **Balanced & Detailed Academy Videos (`seo.ts` / `AcademyPageView`):** Within each locale (`ACADEMY_VIDEOS_*`), all 10 tutorial `name`s and `description`s must stay within `±5%` of that locale's mean, with detailed multi-clause `description`s (`>= 135` chars in Latin/Arabic, `>= 50` chars in CJK). Enforced by `academy-text-length-balance` in `website/scripts/lint-website.ts`.
- **Clear Above-the-Fold Hierarchy:** Hero must state *what CADdrive is*, *who it is for*, and provide a clear primary CTA (`Try CADdrive.com`) + secondary CTA (`Explore Features` / `GitHub`).
- **Consistent Breadcrumbs:** Every subpage below Home renders a localized breadcrumb (`Home / Section / Page`) linking to the **current locale**, never hardcoding `/en/`.

## 2. Semantic HTML & Landmarks
- Wrap every page in `<header>`, `<nav aria-label="...">`, `<main id="main-content">`, and `<footer>`.
- Include a visible-on-focus skip link (`<a href="#main-content" class="sr-only focus:not-sr-only ...">`).
- Enforce a single `<h1>` per page with sequential `<h2>` -> `<h3>` hierarchy (no skipped levels).
- **No Badges, Eyebrows, or Tag Lists Above `<h1>`:** Never render `rounded-full` pill badges, uppercase eyebrow labels, or tag `<ul>` lists directly above a page's `<h1>` heading (place article tags below the lead/excerpt, matching `BlogIndexView`).

## 3. Contrast, Focus & Touch Targets
- Text contrast >= `4.5:1` (`3:1` for large text `>= 18pt` / `14pt bold` and UI borders/icons).
- Never use `outline-none` without a visible `:focus-visible` ring (`2px solid #2563eb`, `outline-offset: 2px`).
- All buttons, nav links, and mobile drawer controls must have `>= 44x44px` hit targets on touch viewports.
- Zero horizontal overflow (`scrollWidth <= innerWidth`) at `390x844` (mobile) and `1440x900` (desktop).

## 4. Privacy-First Interactive Media
- **2-Click YouTube Embeds:** Render a static poster card with a native `<button type="button">` ("Load video from YouTube (privacy-enhanced)") and only inject the `https://www.youtube-nocookie.com/embed/<id>?autoplay=1` iframe after explicit user click.
- **Mobile Drawer:** Must include primary navigation, ThemeSwitcher, LanguageSwitcher, and primary CTA with `aria-expanded`, `Escape` key close, and focus management.
- **Header Breakpoint Across All 7 Locales:** `Header.astro` (desktop nav, desktop actions, mobile trigger, and mobile drawer) MUST share one synchronized responsive breakpoint (`xl:` / `1280px` or higher when needed) so the single-row header never wraps or overflows in any of the 7 locales (`en`, `de`, `es`, `fr`, `zh`, `ja`, `ar`). Enforced by `header-nav-breakpoint-sync` and `header-nav-breakpoint-fit` in `website/scripts/lint-website.ts`.

## 5. Compact 7-Language Switcher (Dropdown)
- Never render 7 inline language buttons in the header bar.
- Use a compact accessible dropdown trigger (globe icon + current locale short label + chevron, `aria-expanded`, `aria-haspopup="menu"`, `min-h-[44px]` on touch) opening a *Precision Light* popover (`end-0` logical positioning for LTR & RTL) listing all 7 languages in native script (`English`, `Deutsch`, `Español`, `中文`, `Français`, `日本語`, `العربية`), preserving the current route.
- Support `Escape` key and outside-click dismissal; in the mobile drawer, render a clean 2-column or compact pill grid with `44px` touch targets.
