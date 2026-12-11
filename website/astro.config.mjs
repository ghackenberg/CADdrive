// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

const REDIRECT_STUB_PATTERNS = [
  /^\/$/,
  /^\/404(?:\.html|\/)?$/,
  /^\/(en|de)\/(technology|technologie|applications|anwendungen|team|sitemap)\/$/,
  /^\/(en|de)\/blog\/\d{4}\//,
  /^\/(en|de)\/(category|author|feed|comments)\//,
];

/**
 * Exclude root language-negotiation redirect, 404, and legacy WordPress
 * static redirect stubs (`noindex`) from the generated XML sitemap.
 * @param {string} page
 * @returns {boolean}
 */
function isRedirectStub(page) {
  const { pathname } = new URL(page);
  return REDIRECT_STUB_PATTERNS.some((pattern) => pattern.test(pathname));
}

export default defineConfig({
  site: 'https://caddrive.org',
  trailingSlash: 'always',
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'de', 'es', 'zh', 'fr', 'ja', 'ar'],
    routing: {
      prefixDefaultLocale: true,
      redirectToDefaultLocale: false,
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
  integrations: [
    mdx(),
    sitemap({
      i18n: {
        defaultLocale: 'en',
        locales: {
          en: 'en-US',
          de: 'de-DE',
          es: 'es-ES',
          zh: 'zh-CN',
          fr: 'fr-FR',
          ja: 'ja-JP',
          ar: 'ar',
        },
      },
      filter: (page) => !isRedirectStub(page),
    }),
  ],
});
