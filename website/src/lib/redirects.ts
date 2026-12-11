import type { Locale } from '../i18n/config';

export interface LegacyRedirect {
  from: string;
  to: string;
  locale: Locale;
}

export const LEGACY_REDIRECTS: readonly LegacyRedirect[] = [
  // Category A: Retired WordPress top-level pages
  { from: '/en/technology/', to: '/en/features/', locale: 'en' },
  { from: '/de/technologie/', to: '/de/funktionen/', locale: 'de' },
  { from: '/en/applications/', to: '/en/research/', locale: 'en' },
  { from: '/de/anwendungen/', to: '/de/forschung/', locale: 'de' },
  { from: '/en/team/', to: '/en/research/', locale: 'en' },
  { from: '/de/team/', to: '/de/forschung/', locale: 'de' },
  { from: '/en/sitemap/', to: '/en/', locale: 'en' },
  { from: '/de/sitemap/', to: '/de/', locale: 'de' },

  // Category B: Legacy WordPress blog posts
  {
    from: '/en/blog/2025/05/the-caddrive-academy-goes-online/',
    to: '/en/academy/',
    locale: 'en',
  },
  {
    from: '/de/blog/2025/05/die-caddrive-akademie-geht-online/',
    to: '/de/akademie/',
    locale: 'de',
  },
  {
    from: '/en/blog/2024/07/computational-fluid-dynamics-for-ldraw/',
    to: '/en/blog/',
    locale: 'en',
  },
  {
    from: '/de/blog/2024/07/computational-fluid-dynamics-fuer-ldraw/',
    to: '/de/blog/',
    locale: 'de',
  },
  {
    from: '/en/blog/2024/07/incremental-loading-of-cad-models/',
    to: '/en/blog/incremental-loading-of-cad-models/',
    locale: 'en',
  },
  {
    from: '/de/blog/2024/07/inkrementelles-laden-von-cad-modellen/',
    to: '/de/blog/inkrementelles-laden-von-cad-modellen/',
    locale: 'de',
  },
  {
    from: '/en/blog/2024/07/caddrive-workshop-at-the-kinderuni-ooe/',
    to: '/en/blog/caddrive-workshop-at-the-kinderuni-ooe/',
    locale: 'en',
  },
  {
    from: '/de/blog/2024/07/caddrive-workshop-bei-der-kinderuni-ooe/',
    to: '/de/blog/caddrive-workshop-bei-der-kinderuni-ooe/',
    locale: 'de',
  },
  {
    from: '/en/blog/2024/03/lego-fem-simulation-using-codeaster/',
    to: '/en/blog/browser-hexa8-fem-simulation/',
    locale: 'en',
  },
  {
    from: '/de/blog/2024/03/lego-fem-simulation-mit-codeaster/',
    to: '/de/blog/browser-hexa8-fem-simulation/',
    locale: 'de',
  },
  {
    from: '/en/blog/2024/01/website-relaunch/',
    to: '/en/blog/',
    locale: 'en',
  },
  {
    from: '/de/blog/2024/01/relaunch-der-webseite/',
    to: '/de/blog/',
    locale: 'de',
  },

  // Category C: WordPress category, author, date archives, and feeds
  { from: '/en/category/en/', to: '/en/blog/', locale: 'en' },
  { from: '/de/category/de/', to: '/de/blog/', locale: 'de' },
  { from: '/en/author/georg/', to: '/en/research/', locale: 'en' },
  { from: '/de/author/georg/', to: '/de/forschung/', locale: 'de' },
  { from: '/en/blog/2024/', to: '/en/blog/', locale: 'en' },
  { from: '/en/blog/2025/', to: '/en/blog/', locale: 'en' },
  { from: '/en/blog/2025/05/', to: '/en/blog/', locale: 'en' },
  { from: '/en/blog/2024/07/', to: '/en/blog/', locale: 'en' },
  { from: '/en/blog/2024/03/', to: '/en/blog/', locale: 'en' },
  { from: '/en/blog/2024/01/', to: '/en/blog/', locale: 'en' },
  { from: '/de/blog/2024/', to: '/de/blog/', locale: 'de' },
  { from: '/de/blog/2025/', to: '/de/blog/', locale: 'de' },
  { from: '/de/blog/2025/05/', to: '/de/blog/', locale: 'de' },
  { from: '/de/blog/2024/07/', to: '/de/blog/', locale: 'de' },
  { from: '/de/blog/2024/03/', to: '/de/blog/', locale: 'de' },
  { from: '/de/blog/2024/01/', to: '/de/blog/', locale: 'de' },
  { from: '/en/feed/', to: '/rss.xml', locale: 'en' },
  { from: '/de/feed/', to: '/rss.xml', locale: 'de' },
  { from: '/en/comments/feed/', to: '/rss.xml', locale: 'en' },
  { from: '/de/comments/feed/', to: '/rss.xml', locale: 'de' },
];
