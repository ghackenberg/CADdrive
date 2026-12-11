import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';
import { LOCALES } from './i18n/config';

const faqItemSchema = z.object({
  question: z.string(),
  answer: z.string(),
});

const pageMeta = defineCollection({
  loader: glob({ pattern: '**/meta.yml', base: './src/content/pages' }),
  schema: z.object({
    routeId: z.enum([
      'home',
      'features',
      'academy',
      'blog',
      'research',
      'terms',
      'privacy',
      'imprint',
    ]),
    layout: z.enum(['home', 'page', 'academy', 'blog-index', 'legal']),
    canonicalPath: z.string().startsWith('/en/'),
    updatedDate: z.coerce.date().optional(),
  }),
});

const pageContent = defineCollection({
  loader: glob({
    pattern: '**/{en,de,es,zh,fr,ja,ar}.mdx',
    base: './src/content/pages',
    generateId: ({ entry }) => entry.replace(/\.mdx$/, ''),
  }),
  schema: z.object({
    locale: z.enum(LOCALES),
    slug: z.string(),
    title: z.string(),
    seoTitle: z.string(),
    seoDescription: z.string(),
    ogImage: z.string().optional(),
    faq: z.array(faqItemSchema).optional(),
  }),
});

const blogMeta = defineCollection({
  loader: glob({ pattern: '**/meta.yml', base: './src/content/blog' }),
  schema: z.object({
    postId: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    author: z.string().default('Dr. Georg Hackenberg'),
    canonicalPath: z.string().startsWith('/en/blog/'),
    heroImage: z.string(),
    tags: z.array(z.string()).default([]),
  }),
});

const blogContent = defineCollection({
  loader: glob({
    pattern: '**/{en,de,es,zh,fr,ja,ar}.mdx',
    base: './src/content/blog',
    generateId: ({ entry }) => entry.replace(/\.mdx$/, ''),
  }),
  schema: z.object({
    locale: z.enum(LOCALES),
    slug: z.string(),
    title: z.string(),
    seoTitle: z.string(),
    seoDescription: z.string(),
    excerpt: z.string(),
    faq: z.array(faqItemSchema).optional(),
  }),
});

export const collections = {
  pageMeta,
  pageContent,
  blogMeta,
  blogContent,
};
