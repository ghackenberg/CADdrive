import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import { ROUTE_PATHS } from '../i18n/routes';

export async function GET(context: APIContext) {
  let metas: CollectionEntry<'blogMeta'>[] = [];
  let contents: CollectionEntry<'blogContent'>[] = [];

  try {
    metas = await getCollection('blogMeta');
    contents = await getCollection('blogContent');
  } catch {
    metas = [];
    contents = [];
  }

  const metaByFolder = new Map<string, CollectionEntry<'blogMeta'>>();
  for (const meta of metas) {
    const folder = meta.id.split('/')[0];
    metaByFolder.set(folder, meta);
    metaByFolder.set(meta.data.postId, meta);
  }

  const items = contents
    .map((entry) => {
      const folder = entry.id.split('/')[0];
      const meta = metaByFolder.get(folder);
      if (!meta) {
        return null;
      }

      const routeKey = `blog:${meta.data.postId}`;
      const link =
        ROUTE_PATHS[routeKey]?.[entry.data.locale] ??
        `/${entry.data.locale}/blog/${entry.data.slug}/`;

      return {
        title: entry.data.title,
        pubDate: meta.data.pubDate,
        description: entry.data.excerpt,
        link,
        author: meta.data.author,
        categories: meta.data.tags,
        customData: `<language>${entry.data.locale}</language>`,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.pubDate.getTime() - a.pubDate.getTime());

  return rss({
    title: 'CADdrive Blog',
    description:
      'Engineering articles on collaborative 3D CAD, 3-tier UVR/UVL product lines, Browser HEXA8 FEM simulation, and versioned CAD workflows.',
    site: context.site ?? 'https://caddrive.org',
    items,
  });
}
