import { DEFAULT_LOCALE, type Locale } from './config';

export type PageRouteId =
  | 'home'
  | 'features'
  | 'docs'
  | 'docs:user'
  | 'docs:developer'
  | 'academy'
  | 'blog'
  | 'research'
  | 'terms'
  | 'privacy'
  | 'imprint';

export type BlogPostId =
  | '3-tier-uvr-uvl'
  | 'browser-hexa8-fem'
  | 'operation-sequencing-merge'
  | 'incremental-cad-loading'
  | 'kinderuni-workshop'
  | 'issue-tracking-milestones'
  | 'open-geometry-export-pipeline'
  | 'zero-install-browser-cad'
  | 'modular-ldraw-assemblies'
  | 'team-roles-and-governance';

export type RouteKey = PageRouteId | `blog:${BlogPostId}` | `blog:${string}`;

export const ROUTE_PATHS: Record<string, Record<Locale, string>> = {
  home: {
    en: '/en/',
    de: '/de/',
    es: '/es/',
    zh: '/zh/',
    fr: '/fr/',
    ja: '/ja/',
    ar: '/ar/',
  },
  features: {
    en: '/en/features/',
    de: '/de/funktionen/',
    es: '/es/funciones/',
    zh: '/zh/features/',
    fr: '/fr/fonctionnalites/',
    ja: '/ja/features/',
    ar: '/ar/features/',
  },
  docs: {
    en: '/en/docs/',
    de: '/de/doku/',
    es: '/es/documentacion/',
    zh: '/zh/docs/',
    fr: '/fr/documentation/',
    ja: '/ja/docs/',
    ar: '/ar/docs/',
  },
  'docs:user': {
    en: '/en/docs/user/',
    de: '/de/doku/benutzer/',
    es: '/es/documentacion/usuario/',
    zh: '/zh/docs/user/',
    fr: '/fr/documentation/utilisateur/',
    ja: '/ja/docs/user/',
    ar: '/ar/docs/user/',
  },
  'docs:developer': {
    en: '/en/docs/developer/',
    de: '/de/doku/entwickler/',
    es: '/es/documentacion/desarrollador/',
    zh: '/zh/docs/developer/',
    fr: '/fr/documentation/developpeur/',
    ja: '/ja/docs/developer/',
    ar: '/ar/docs/developer/',
  },
  academy: {
    en: '/en/academy/',
    de: '/de/akademie/',
    es: '/es/academia/',
    zh: '/zh/academy/',
    fr: '/fr/academie/',
    ja: '/ja/academy/',
    ar: '/ar/academy/',
  },
  blog: {
    en: '/en/blog/',
    de: '/de/blog/',
    es: '/es/blog/',
    zh: '/zh/blog/',
    fr: '/fr/blog/',
    ja: '/ja/blog/',
    ar: '/ar/blog/',
  },
  research: {
    en: '/en/research/',
    de: '/de/forschung/',
    es: '/es/investigacion/',
    zh: '/zh/research/',
    fr: '/fr/recherche/',
    ja: '/ja/research/',
    ar: '/ar/research/',
  },
  terms: {
    en: '/en/terms/',
    de: '/de/bedingungen/',
    es: '/es/terminos/',
    zh: '/zh/terms/',
    fr: '/fr/conditions/',
    ja: '/ja/terms/',
    ar: '/ar/terms/',
  },
  privacy: {
    en: '/en/privacy/',
    de: '/de/datenschutz/',
    es: '/es/privacidad/',
    zh: '/zh/privacy/',
    fr: '/fr/confidentialite/',
    ja: '/ja/privacy/',
    ar: '/ar/privacy/',
  },
  imprint: {
    en: '/en/imprint/',
    de: '/de/impressum/',
    es: '/es/aviso-legal/',
    zh: '/zh/imprint/',
    fr: '/fr/mentions-legales/',
    ja: '/ja/imprint/',
    ar: '/ar/imprint/',
  },
  'blog:3-tier-uvr-uvl': {
    en: '/en/blog/3-tier-uvr-uvl-product-lines/',
    de: '/de/blog/3-stufige-uvr-uvl-produktlinien/',
    es: '/es/blog/lineas-de-productos-uvr-uvl-3-niveles/',
    zh: '/zh/blog/3-tier-uvr-uvl-product-lines/',
    fr: '/fr/blog/lignes-de-produits-uvr-uvl-3-niveaux/',
    ja: '/ja/blog/3-tier-uvr-uvl-product-lines/',
    ar: '/ar/blog/3-tier-uvr-uvl-product-lines/',
  },
  'blog:browser-hexa8-fem': {
    en: '/en/blog/browser-hexa8-fem-simulation/',
    de: '/de/blog/browser-hexa8-fem-simulation/',
    es: '/es/blog/simulacion-fem-hexa8-en-navegador/',
    zh: '/zh/blog/browser-hexa8-fem-simulation/',
    fr: '/fr/blog/simulation-fem-hexa8-navigateur/',
    ja: '/ja/blog/browser-hexa8-fem-simulation/',
    ar: '/ar/blog/browser-hexa8-fem-simulation/',
  },
  'blog:operation-sequencing-merge': {
    en: '/en/blog/operation-sequencing-merge-and-dual-tree-compare/',
    de: '/de/blog/operationssequenz-merge-und-dual-tree-vergleich/',
    es: '/es/blog/fusion-por-secuencia-de-operaciones-y-comparacion-dual/',
    zh: '/zh/blog/operation-sequencing-merge-and-dual-tree-compare/',
    fr: '/fr/blog/fusion-par-sequencement-operations-comparaison-double-arbre/',
    ja: '/ja/blog/operation-sequencing-merge-and-dual-tree-compare/',
    ar: '/ar/blog/operation-sequencing-merge-and-dual-tree-compare/',
  },
  'blog:incremental-cad-loading': {
    en: '/en/blog/incremental-loading-of-cad-models/',
    de: '/de/blog/inkrementelles-laden-von-cad-modellen/',
    es: '/es/blog/carga-incremental-de-modelos-cad/',
    zh: '/zh/blog/incremental-loading-of-cad-models/',
    fr: '/fr/blog/chargement-incrementiel-modeles-cao/',
    ja: '/ja/blog/incremental-loading-of-cad-models/',
    ar: '/ar/blog/incremental-loading-of-cad-models/',
  },
  'blog:kinderuni-workshop': {
    en: '/en/blog/caddrive-workshop-at-the-kinderuni-ooe/',
    de: '/de/blog/caddrive-workshop-bei-der-kinderuni-ooe/',
    es: '/es/blog/taller-caddrive-en-la-kinderuni-ooe/',
    zh: '/zh/blog/caddrive-workshop-at-the-kinderuni-ooe/',
    fr: '/fr/blog/atelier-caddrive-kinderuni-ooe/',
    ja: '/ja/blog/caddrive-workshop-at-the-kinderuni-ooe/',
    ar: '/ar/blog/caddrive-workshop-at-the-kinderuni-ooe/',
  },
  'blog:issue-tracking-milestones': {
    en: '/en/blog/issue-tracking-and-milestones-in-3d-cad/',
    de: '/de/blog/issue-tracking-and-milestones-in-3d-cad/',
    es: '/es/blog/issue-tracking-and-milestones-in-3d-cad/',
    zh: '/zh/blog/issue-tracking-and-milestones-in-3d-cad/',
    fr: '/fr/blog/issue-tracking-and-milestones-in-3d-cad/',
    ja: '/ja/blog/issue-tracking-and-milestones-in-3d-cad/',
    ar: '/ar/blog/issue-tracking-and-milestones-in-3d-cad/',
  },
  'blog:open-geometry-export-pipeline': {
    en: '/en/blog/open-geometry-export-pipeline-ldraw-step-stl/',
    de: '/de/blog/open-geometry-export-pipeline-ldraw-step-stl/',
    es: '/es/blog/open-geometry-export-pipeline-ldraw-step-stl/',
    zh: '/zh/blog/open-geometry-export-pipeline-ldraw-step-stl/',
    fr: '/fr/blog/open-geometry-export-pipeline-ldraw-step-stl/',
    ja: '/ja/blog/open-geometry-export-pipeline-ldraw-step-stl/',
    ar: '/ar/blog/open-geometry-export-pipeline-ldraw-step-stl/',
  },
  'blog:zero-install-browser-cad': {
    en: '/en/blog/zero-install-browser-cad-for-teams-and-education/',
    de: '/de/blog/zero-install-browser-cad-for-teams-and-education/',
    es: '/es/blog/zero-install-browser-cad-for-teams-and-education/',
    zh: '/zh/blog/zero-install-browser-cad-for-teams-and-education/',
    fr: '/fr/blog/zero-install-browser-cad-for-teams-and-education/',
    ja: '/ja/blog/zero-install-browser-cad-for-teams-and-education/',
    ar: '/ar/blog/zero-install-browser-cad-for-teams-and-education/',
  },
  'blog:modular-ldraw-assemblies': {
    en: '/en/blog/modular-ldraw-assemblies-best-practices/',
    de: '/de/blog/modular-ldraw-assemblies-best-practices/',
    es: '/es/blog/modular-ldraw-assemblies-best-practices/',
    zh: '/zh/blog/modular-ldraw-assemblies-best-practices/',
    fr: '/fr/blog/modular-ldraw-assemblies-best-practices/',
    ja: '/ja/blog/modular-ldraw-assemblies-best-practices/',
    ar: '/ar/blog/modular-ldraw-assemblies-best-practices/',
  },
  'blog:team-roles-and-governance': {
    en: '/en/blog/team-roles-and-governance-in-collaborative-cad/',
    de: '/de/blog/team-roles-and-governance-in-collaborative-cad/',
    es: '/es/blog/team-roles-and-governance-in-collaborative-cad/',
    zh: '/zh/blog/team-roles-and-governance-in-collaborative-cad/',
    fr: '/fr/blog/team-roles-and-governance-in-collaborative-cad/',
    ja: '/ja/blog/team-roles-and-governance-in-collaborative-cad/',
    ar: '/ar/blog/team-roles-and-governance-in-collaborative-cad/',
  },
};

function normalizePath(pathname: string): string {
  if (!pathname) return '/';
  const withLeading = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

const PATH_TO_ROUTE_KEY: Record<string, string> = Object.entries(ROUTE_PATHS).reduce(
  (acc, [routeKey, paths]) => {
    for (const path of Object.values(paths)) {
      acc[path] = routeKey;
    }
    return acc;
  },
  {} as Record<string, string>,
);

/**
 * Maps every localized path (EN, DE, ES, ZH, FR, JA, AR) and routeKey to its canonical English path
 * for Plausible URL normalization and hreflang x-default resolution.
 */
export const ROUTE_CANONICAL_PATH: Record<string, string> = Object.entries(ROUTE_PATHS).reduce(
  (acc, [routeKey, paths]) => {
    acc[routeKey] = paths.en;
    for (const path of Object.values(paths)) {
      acc[path] = paths.en;
    }
    return acc;
  },
  {} as Record<string, string>,
);

/**
 * Resolves the symmetric localized URL for a routeKey or current pathname.
 * Falls back cleanly to the target locale's home page if no symmetric route exists.
 */
export function getLocalizedPath(routeKeyOrPath: string, targetLocale: Locale): string {
  if (routeKeyOrPath in ROUTE_PATHS) {
    return ROUTE_PATHS[routeKeyOrPath][targetLocale];
  }

  const normalized = normalizePath(routeKeyOrPath);
  const matchedKey = PATH_TO_ROUTE_KEY[normalized];
  if (matchedKey && matchedKey in ROUTE_PATHS) {
    return ROUTE_PATHS[matchedKey][targetLocale];
  }

  return ROUTE_PATHS.home[targetLocale];
}

/**
 * Resolves the canonical English path for Plausible analytics normalization.
 */
export function getCanonicalEnglishPath(routeKeyOrPath: string): string {
  if (routeKeyOrPath in ROUTE_CANONICAL_PATH) {
    return ROUTE_CANONICAL_PATH[routeKeyOrPath];
  }

  const normalized = normalizePath(routeKeyOrPath);
  if (normalized in ROUTE_CANONICAL_PATH) {
    return ROUTE_CANONICAL_PATH[normalized];
  }

  return ROUTE_PATHS.home[DEFAULT_LOCALE];
}
