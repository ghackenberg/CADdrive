import { getCollection, render, type CollectionEntry } from 'astro:content';
import type { Locale } from '../i18n/config';
import { getLocalizedPath, type PageRouteId } from '../i18n/routes';

export interface LoadedPage {
  meta: CollectionEntry<'pageMeta'>;
  entry: CollectionEntry<'pageContent'>;
  Content: Awaited<ReturnType<typeof render>>['Content'];
  headings: Awaited<ReturnType<typeof render>>['headings'];
}

export interface LoadedBlogListItem {
  postId: string;
  meta: CollectionEntry<'blogMeta'>;
  entry: CollectionEntry<'blogContent'>;
  href: string;
}

export interface LoadedBlogPost extends LoadedBlogListItem {
  Content: Awaited<ReturnType<typeof render>>['Content'];
}

export async function getPageData(routeId: PageRouteId, locale: Locale): Promise<LoadedPage> {
  const metas = await getCollection('pageMeta');
  const contents = await getCollection('pageContent');

  const meta = metas.find((m) => m.data.routeId === routeId);
  if (!meta) {
    throw new Error(`Missing pageMeta for routeId "${routeId}"`);
  }

  const folder = meta.id.split('/')[0];
  const entry = contents.find((c) => c.id.startsWith(`${folder}/`) && c.data.locale === locale);
  if (!entry) {
    throw new Error(`Missing pageContent for "${routeId}" (${locale})`);
  }

  const { Content, headings } = await render(entry);
  return { meta, entry, Content, headings };
}

export async function getBlogList(locale: Locale): Promise<LoadedBlogListItem[]> {
  const metas = await getCollection('blogMeta');
  const contents = await getCollection('blogContent');

  const metaByFolder = new Map<string, CollectionEntry<'blogMeta'>>();
  for (const meta of metas) {
    const folder = meta.id.split('/')[0];
    metaByFolder.set(folder, meta);
  }

  const items: LoadedBlogListItem[] = [];
  for (const entry of contents) {
    if (entry.data.locale !== locale) continue;
    const folder = entry.id.split('/')[0];
    const meta = metaByFolder.get(folder);
    if (!meta) continue;

    const postId = meta.data.postId;
    items.push({
      postId,
      meta,
      entry,
      href: getLocalizedPath(`blog:${postId}`, locale),
    });
  }

  return items.sort((a, b) => b.meta.data.pubDate.getTime() - a.meta.data.pubDate.getTime());
}

export async function getBlogPost(postId: string, locale: Locale): Promise<LoadedBlogPost> {
  const metas = await getCollection('blogMeta');
  const contents = await getCollection('blogContent');

  const meta = metas.find((m) => m.data.postId === postId);
  if (!meta) {
    throw new Error(`Missing blogMeta for postId "${postId}"`);
  }

  const folder = meta.id.split('/')[0];
  const entry = contents.find((c) => c.id.startsWith(`${folder}/`) && c.data.locale === locale);
  if (!entry) {
    throw new Error(`Missing blogContent for "${postId}" (${locale})`);
  }

  const { Content } = await render(entry);
  return {
    postId,
    meta,
    entry,
    href: getLocalizedPath(`blog:${postId}`, locale),
    Content,
  };
}
