import fs from 'node:fs';
import path from 'node:path';

interface LintIssue {
  file: string;
  line: number;
  rule: string;
  message: string;
}

const websiteRoot = path.resolve(import.meta.dirname, '..');
const srcDir = path.join(websiteRoot, 'src');
const pagesViewDir = path.join(srcDir, 'components', 'pages');
const i18nDir = path.join(srcDir, 'i18n');

const issues: LintIssue[] = [];

function rel(filePath: string): string {
  return path.relative(websiteRoot, filePath).replaceAll('\\', '/');
}

function collectFiles(dir: string, ext: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath, ext));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      results.push(fullPath);
    }
  }
  return results;
}

function lineNumberAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

// 1. Page view checks: single <h1> and no pill badges / tag lists above <h1>
for (const filePath of collectFiles(pagesViewDir, '.astro')) {
  const content = fs.readFileSync(filePath, 'utf8');
  const h1Matches = [...content.matchAll(/<h1\b/g)];

  if (h1Matches.length !== 1) {
    issues.push({
      file: rel(filePath),
      line: h1Matches[0] ? lineNumberAt(content, h1Matches[0].index ?? 0) : 1,
      rule: 'single-h1',
      message: `Expected exactly 1 <h1> in page view, found ${h1Matches.length}.`,
    });
  }

  if (h1Matches.length > 0) {
    const h1Index = h1Matches[0].index ?? 0;
    const beforeH1 = content.slice(0, h1Index);
    const sectionStart = Math.max(
      beforeH1.lastIndexOf('<section'),
      beforeH1.lastIndexOf('<header'),
      beforeH1.lastIndexOf('<Breadcrumbs')
    );
    const headerSlice = sectionStart >= 0 ? beforeH1.slice(sectionStart) : beforeH1;

    const pillMatch = headerSlice.match(/class="[^"]*\brounded-full\b[^"]*"/);
    if (pillMatch && pillMatch.index !== undefined) {
      issues.push({
        file: rel(filePath),
        line: lineNumberAt(content, (sectionStart >= 0 ? sectionStart : 0) + pillMatch.index),
        rule: 'no-pill-above-h1',
        message: 'Pill badges or tag pills (rounded-full) must not appear above <h1>.',
      });
    }

    const eyebrowMatch = headerSlice.match(/class="[^"]*\buppercase\b[^"]*"/);
    if (eyebrowMatch && eyebrowMatch.index !== undefined) {
      issues.push({
        file: rel(filePath),
        line: lineNumberAt(content, (sectionStart >= 0 ? sectionStart : 0) + eyebrowMatch.index),
        rule: 'no-eyebrow-above-h1',
        message: 'Uppercase eyebrow labels must not appear above <h1>.',
      });
    }
  }
}

// 2. Tailwind v4 @theme collision check: disallow max-w-sm / max-w-md / max-w-lg
const forbiddenMaxW = /\bmax-w-(sm|md|lg)\b/g;
for (const filePath of collectFiles(srcDir, '.astro')) {
  const content = fs.readFileSync(filePath, 'utf8');
  let match: RegExpExecArray | null;
  while ((match = forbiddenMaxW.exec(content)) !== null) {
    issues.push({
      file: rel(filePath),
      line: lineNumberAt(content, match.index),
      rule: 'no-spacing-max-w-collision',
      message: `Avoid "${match[0]}" (collides with @theme --spacing-* tokens); use arbitrary max-w-[...] or max-w-prose/max-w-7xl.`,
    });
  }
}

// 3. 7-locale i18n key parity check against en.ts
function extractTranslationKeys(filePath: string): Set<string> {
  const content = fs.readFileSync(filePath, 'utf8');
  const keys = new Set<string>();
  const keyRegex = /^\s*'([^']+)':/gm;
  let match: RegExpExecArray | null;
  while ((match = keyRegex.exec(content)) !== null) {
    keys.add(match[1]);
  }
  return keys;
}

const enKeys = extractTranslationKeys(path.join(i18nDir, 'en.ts'));
for (const locale of ['de', 'es', 'fr', 'zh', 'ja', 'ar']) {
  const localePath = path.join(i18nDir, `${locale}.ts`);
  const localeKeys = extractTranslationKeys(localePath);
  for (const key of enKeys) {
    if (!localeKeys.has(key)) {
      issues.push({
        file: rel(localePath),
        line: 1,
        rule: 'i18n-key-parity',
        message: `Missing translation key "${key}" present in en.ts.`,
      });
    }
  }
}

// 4. Every blog postId in content/blog/*/meta.yml must be registered in i18n/routes.ts
const blogContentDir = path.join(srcDir, 'content', 'blog');
const routesFilePath = path.join(i18nDir, 'routes.ts');
const routesContent = fs.readFileSync(routesFilePath, 'utf8');
if (fs.existsSync(blogContentDir)) {
  for (const entry of fs.readdirSync(blogContentDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const metaPath = path.join(blogContentDir, entry.name, 'meta.yml');
    if (!fs.existsSync(metaPath)) continue;
    const metaContent = fs.readFileSync(metaPath, 'utf8');
    const postIdMatch = metaContent.match(/^postId:\s*([^\s#]+)/m);
    if (!postIdMatch) continue;
    const postId = postIdMatch[1].replace(/^['"]|['"]$/g, '');
    if (!routesContent.includes(`'blog:${postId}'`)) {
      issues.push({
        file: rel(metaPath),
        line: lineNumberAt(metaContent, postIdMatch.index ?? 0),
        rule: 'blog-route-registered',
        message: `Blog postId "${postId}" must be registered as 'blog:${postId}' in src/i18n/routes.ts so links do not fall back to home.`,
      });
    }
  }
}

// 5. Illustrated blog posts must weave <Figure> inline into MDX prose (never stacked back-to-back)
const blogVisualsPath = path.join(srcDir, 'lib', 'blog-visuals.ts');
if (fs.existsSync(blogVisualsPath) && fs.existsSync(blogContentDir)) {
  const visualsContent = fs.readFileSync(blogVisualsPath, 'utf8');
  const visualEntryRegex = /^\s*'([^']+)':\s*\{([\s\S]*?)^\s*\},/gm;
  const expectedKindsByPost = new Map<string, Array<'screenshot' | 'diagram'>>();
  let vMatch: RegExpExecArray | null;
  while ((vMatch = visualEntryRegex.exec(visualsContent)) !== null) {
    const [, postId, block] = vMatch;
    const kinds: Array<'screenshot' | 'diagram'> = [];
    if (/\bscreenshot\s*:/.test(block)) kinds.push('screenshot');
    if (/\bdiagram\s*:/.test(block)) kinds.push('diagram');
    if (kinds.length > 0) {
      expectedKindsByPost.set(postId, kinds);
    }
  }

  for (const entry of fs.readdirSync(blogContentDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folderPath = path.join(blogContentDir, entry.name);
    const metaPath = path.join(folderPath, 'meta.yml');
    if (!fs.existsSync(metaPath)) continue;
    const metaContent = fs.readFileSync(metaPath, 'utf8');
    const postIdMatch = metaContent.match(/^postId:\s*([^\s#]+)/m);
    if (!postIdMatch) continue;
    const postId = postIdMatch[1].replace(/^['"]|['"]$/g, '');
    const expectedKinds = expectedKindsByPost.get(postId);
    if (!expectedKinds) continue;

    for (const file of fs.readdirSync(folderPath)) {
      if (!file.endsWith('.mdx')) continue;
      const mdxPath = path.join(folderPath, file);
      const mdxContent = fs.readFileSync(mdxPath, 'utf8');

      for (const kind of expectedKinds) {
        const figurePattern = new RegExp(`<Figure\\b[^>]*\\bkind=["']${kind}["']`);
        if (!figurePattern.test(mdxContent)) {
          issues.push({
            file: rel(mdxPath),
            line: 1,
            rule: 'blog-inline-figures',
            message: `Illustrated blog post "${postId}" must embed <Figure ... kind="${kind}" /> inline in the article text.`,
          });
        }
      }

      const stackedFigures = /<Figure\b[^>]*\/>\s*\r?\n(?:\s*\r?\n)*<Figure\b/;
      const stackedMatch = stackedFigures.exec(mdxContent);
      if (stackedMatch) {
        issues.push({
          file: rel(mdxPath),
          line: lineNumberAt(mdxContent, stackedMatch.index),
          rule: 'blog-inline-figures',
          message: 'Never stack two <Figure /> blocks back-to-back; weave explanatory prose between them.',
        });
      }
    }
  }
}

// 6. Blog prose rhythm: headings must be followed by a paragraph; figures, lists, tables, and code blocks
//    must always be preceded and followed by a prose paragraph.
type BlockKind = 'heading' | 'figure' | 'code' | 'table' | 'list' | 'paragraph';
interface MdxBlock {
  kind: BlockKind;
  line: number;
}

function parseBlogBlocks(mdxContent: string): MdxBlock[] {
  const lines = mdxContent.split(/\r?\n/);
  let i = 0;
  // Skip YAML frontmatter
  if (lines[0]?.trim() === '---') {
    i = 1;
    while (i < lines.length && lines[i].trim() !== '---') i++;
    i++;
  }

  const blocks: MdxBlock[] = [];
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    const startLine = i + 1;
    if (trimmed.startsWith('```')) {
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) i++;
      i++;
      blocks.push({ kind: 'code', line: startLine });
      continue;
    }

    if (/^#{1,6}\s+/.test(trimmed)) {
      blocks.push({ kind: 'heading', line: startLine });
      i++;
      continue;
    }

    if (/^<Figure\b/.test(trimmed)) {
      while (i < lines.length && lines[i].trim() && !lines[i].includes('/>')) i++;
      i++;
      blocks.push({ kind: 'figure', line: startLine });
      continue;
    }

    if (trimmed.startsWith('|')) {
      while (i < lines.length && lines[i].trim().startsWith('|')) i++;
      blocks.push({ kind: 'table', line: startLine });
      continue;
    }

    if (/^(?:[-*+]|\d+\.)\s+/.test(trimmed)) {
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^#{1,6}\s+/.test(lines[i].trim()) &&
        !/^<Figure\b/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith('```') &&
        !lines[i].trim().startsWith('|')
      ) {
        i++;
      }
      blocks.push({ kind: 'list', line: startLine });
      continue;
    }

    // Otherwise consume contiguous paragraph lines
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,6}\s+/.test(lines[i].trim()) &&
      !/^<Figure\b/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !/^(?:[-*+]|\d+\.)\s+/.test(lines[i].trim())
    ) {
      i++;
    }
    blocks.push({ kind: 'paragraph', line: startLine });
  }
  return blocks;
}

if (fs.existsSync(blogContentDir)) {
  for (const entry of fs.readdirSync(blogContentDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folderPath = path.join(blogContentDir, entry.name);
    for (const file of fs.readdirSync(folderPath)) {
      if (!file.endsWith('.mdx')) continue;
      const mdxPath = path.join(folderPath, file);
      const blocks = parseBlogBlocks(fs.readFileSync(mdxPath, 'utf8'));

      for (let idx = 0; idx < blocks.length; idx++) {
        const block = blocks[idx];
        const prev = blocks[idx - 1];
        const next = blocks[idx + 1];

        if (block.kind === 'heading') {
          if (!next || next.kind !== 'paragraph') {
            issues.push({
              file: rel(mdxPath),
              line: block.line,
              rule: 'blog-prose-rhythm',
              message: `Heading must be followed by a prose paragraph (found ${next ? next.kind : 'end of file'}).`,
            });
          }
        } else if (
          block.kind === 'figure' ||
          block.kind === 'list' ||
          block.kind === 'table' ||
          block.kind === 'code'
        ) {
          if (!prev || prev.kind !== 'paragraph') {
            issues.push({
              file: rel(mdxPath),
              line: block.line,
              rule: 'blog-prose-rhythm',
              message: `${block.kind} must be preceded by a prose paragraph (found ${prev ? prev.kind : 'start of file'}).`,
            });
          }
          if (!next || next.kind !== 'paragraph') {
            issues.push({
              file: rel(mdxPath),
              line: block.line,
              rule: 'blog-prose-rhythm',
              message: `${block.kind} must be followed by a prose paragraph (found ${next ? next.kind : 'end of file'}).`,
            });
          }
        }
      }
    }
  }
}

// 7. FeaturesPageView uniform feature-section contract: every feature must have summary + structured items ({ title, body }[])
const featuresViewPath = path.join(srcDir, 'components', 'pages', 'FeaturesPageView.astro');
if (fs.existsSync(featuresViewPath)) {
  const featuresContent = fs.readFileSync(featuresViewPath, 'utf8');
  if (/\bbullets\s*:/.test(featuresContent) || /\bbullets\?\s*:/.test(featuresContent)) {
    issues.push({
      file: rel(featuresViewPath),
      line: 1,
      rule: 'features-section-uniformity',
      message: 'FeaturesPageView.astro must not use unstructured "bullets"; every feature must use uniform "summary" + "items: { title, body }[]".',
    });
  }
  if (/\bsummary\?\s*:/.test(featuresContent) || /\bitems\?\s*:/.test(featuresContent)) {
    issues.push({
      file: rel(featuresViewPath),
      line: 1,
      rule: 'features-section-uniformity',
      message: 'FeaturesPageView.astro must require both "summary" and "items" on every feature section (no optional ? escape hatches).',
    });
  }

  // 8. FeaturesPageView per-locale text-length balance (±5% max deviation from locale mean for title, summary, item.title, item.body)
  const MAX_FEATURE_LENGTH_DEVIATION = 0.05;
  const localeBlockRe = /^  (de|en|es|zh|fr|ja|ar): \{([\s\S]*?)^  \},/gm;
  let locMatch: RegExpExecArray | null;
  while ((locMatch = localeBlockRe.exec(featuresContent)) !== null) {
    const [, loc, block] = locMatch;
    const blockStartOffset = locMatch.index;

    const checkLengthBalance = (
      fieldLabel: string,
      entries: Array<{ text: string; offset: number }>,
    ) => {
      if (entries.length === 0) return;
      const mean = entries.reduce((sum, e) => sum + e.text.length, 0) / entries.length;
      for (const entry of entries) {
        const deviation = Math.abs(entry.text.length - mean) / mean;
        if (deviation > MAX_FEATURE_LENGTH_DEVIATION) {
          issues.push({
            file: rel(featuresViewPath),
            line: lineNumberAt(featuresContent, blockStartOffset + entry.offset),
            rule: 'features-text-length-balance',
            message: `[${loc}] ${fieldLabel} length (${entry.text.length} chars) deviates ${Math.round(deviation * 100)}% from locale mean (${Math.round(mean)} chars; max ±${Math.round(MAX_FEATURE_LENGTH_DEVIATION * 100)}%): "${entry.text.slice(0, 48)}..."`,
          });
        }
      }
    };

    const titles = [...block.matchAll(/\n        title:\s*\r?\n?\s*'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: m.index ?? 0,
    }));
    const summaries = [...block.matchAll(/\n        summary:\s*\r?\n?\s*'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: m.index ?? 0,
    }));
    const itemMatches = [
      ...block.matchAll(/title:\s*'([^']+)',\s*\r?\n\s*body:\s*(?:\r?\n\s*)?'([^']+)'/g),
    ];
    const itemTitles = itemMatches.map((m) => ({ text: m[1], offset: m.index ?? 0 }));
    const itemBodies = itemMatches.map((m) => ({ text: m[2], offset: m.index ?? 0 }));

    checkLengthBalance('feature.title', titles);
    checkLengthBalance('feature.summary', summaries);
    checkLengthBalance('feature.item.title', itemTitles);
    checkLengthBalance('feature.item.body', itemBodies);
  }
}

// 9. HomePageView per-locale text-length balance (±5% max deviation from locale mean for caps.title, caps.body, showcaseCards.title)
const homeViewPath = path.join(srcDir, 'components', 'pages', 'HomePageView.astro');
if (fs.existsSync(homeViewPath)) {
  const homeContent = fs.readFileSync(homeViewPath, 'utf8');
  const MAX_HOME_LENGTH_DEVIATION = 0.05;
  const homeLocaleRe = /^  (de|en|es|zh|fr|ja|ar): \{([\s\S]*?)^ {2,4}\},/gm;
  const checkedHomeLocales = new Set<string>();
  let hMatch: RegExpExecArray | null;
  while ((hMatch = homeLocaleRe.exec(homeContent)) !== null) {
    const [, loc, block] = hMatch;
    checkedHomeLocales.add(loc);
    const blockStartOffset = hMatch.index;

    const checkHomeBalance = (
      fieldLabel: string,
      entries: Array<{ text: string; offset: number }>,
    ) => {
      if (entries.length === 0) return;
      const mean = entries.reduce((sum, e) => sum + e.text.length, 0) / entries.length;
      for (const entry of entries) {
        const deviation = Math.abs(entry.text.length - mean) / mean;
        if (deviation > MAX_HOME_LENGTH_DEVIATION) {
          issues.push({
            file: rel(homeViewPath),
            line: lineNumberAt(homeContent, blockStartOffset + entry.offset),
            rule: 'home-text-length-balance',
            message: `[${loc}] ${fieldLabel} length (${entry.text.length} chars) deviates ${Math.round(deviation * 100)}% from locale mean (${Math.round(mean)} chars; max ±${Math.round(MAX_HOME_LENGTH_DEVIATION * 100)}%): "${entry.text.slice(0, 48)}..."`,
          });
        }
      }
    };

    const capsMatch = block.match(/caps:\s*\[([\s\S]*?)\],\s*\r?\n\s*showcaseHeading:/);
    const capsBlock = capsMatch?.[1] ?? '';
    const capsOffset = capsMatch?.index ?? 0;

    const showcaseMatch = block.match(/showcaseCards:\s*\[([\s\S]*?)\],\s*\r?\n\s*faqHeading:/);
    const showcaseBlock = showcaseMatch?.[1] ?? '';
    const showcaseOffset = showcaseMatch?.index ?? 0;

    const capTitles = [...capsBlock.matchAll(/title:\s*(?:\r?\n\s*)?'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: capsOffset + (m.index ?? 0),
    }));
    const capBodies = [...capsBlock.matchAll(/body:\s*(?:\r?\n\s*)?'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: capsOffset + (m.index ?? 0),
    }));
    const showcaseTitles = [...showcaseBlock.matchAll(/title:\s*(?:\r?\n\s*)?'([^']+)'/g)].map(
      (m) => ({
        text: m[1],
        offset: showcaseOffset + (m.index ?? 0),
      }),
    );

    checkHomeBalance('caps.title', capTitles);
    checkHomeBalance('caps.body', capBodies);
    checkHomeBalance('showcaseCards.title', showcaseTitles);
  }
}

// 10. DocsPageView per-locale text-length balance (±5% max deviation from locale mean for tracks and quickLinks)
const docsViewPath = path.join(srcDir, 'components', 'pages', 'DocsPageView.astro');
if (fs.existsSync(docsViewPath)) {
  const docsContent = fs.readFileSync(docsViewPath, 'utf8');
  const MAX_DOCS_LENGTH_DEVIATION = 0.05;
  const docsLocaleStarts = [...docsContent.matchAll(/^  (de|en|es|zh|fr|ja|ar): \{/gm)];
  const copyEndMatch = docsContent.slice(docsLocaleStarts[0]?.index ?? 0).match(/^\};/m);
  const copyEndOffset = (docsLocaleStarts[0]?.index ?? 0) + (copyEndMatch?.index ?? docsContent.length);

  for (let i = 0; i < docsLocaleStarts.length; i++) {
    const loc = docsLocaleStarts[i][1];
    const startOffset = docsLocaleStarts[i].index ?? 0;
    const endOffset = i + 1 < docsLocaleStarts.length ? (docsLocaleStarts[i + 1].index ?? copyEndOffset) : copyEndOffset;
    const block = docsContent.slice(startOffset, endOffset);

    const checkDocsBalance = (
      fieldLabel: string,
      entries: Array<{ text: string; offset: number }>,
    ) => {
      if (entries.length === 0) return;
      const mean = entries.reduce((sum, e) => sum + e.text.length, 0) / entries.length;
      for (const entry of entries) {
        const deviation = Math.abs(entry.text.length - mean) / mean;
        if (deviation > MAX_DOCS_LENGTH_DEVIATION) {
          issues.push({
            file: rel(docsViewPath),
            line: lineNumberAt(docsContent, startOffset + entry.offset),
            rule: 'docs-text-length-balance',
            message: `[${loc}] ${fieldLabel} length (${entry.text.length} chars) deviates ${Math.round(deviation * 100)}% from locale mean (${Math.round(mean)} chars; max ±${Math.round(MAX_DOCS_LENGTH_DEVIATION * 100)}%): "${entry.text.slice(0, 48)}..."`,
          });
        }
      }
    };

    const trackTitles = [...block.matchAll(/(?:userTrack|devTrack):\s*\{\s*\r?\n\s*title:\s*(?:\r?\n\s*)?'([^']+)'/g)].map(
      (m) => ({ text: m[1], offset: m.index ?? 0 }),
    );
    const trackSummaries = [...block.matchAll(/\bsummary:\s*(?:\r?\n\s*)?'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: m.index ?? 0,
    }));
    const topicEntries: Array<{ text: string; offset: number }> = [];
    for (const tm of block.matchAll(/topics:\s*\[([\s\S]*?)\]/g)) {
      const tOffset = tm.index ?? 0;
      for (const item of tm[1].matchAll(/'([^']+)'/g)) {
        topicEntries.push({ text: item[1], offset: tOffset + (item.index ?? 0) });
      }
    }
    const quickLinkLabels = [...block.matchAll(/label:\s*(?:\r?\n\s*)?'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: m.index ?? 0,
    }));
    const quickLinkDescs = [...block.matchAll(/desc:\s*(?:\r?\n\s*)?'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: m.index ?? 0,
    }));

    checkDocsBalance('track.title', trackTitles);
    checkDocsBalance('track.summary', trackSummaries);
    checkDocsBalance('track.topic', topicEntries);
    checkDocsBalance('quickLinks.label', quickLinkLabels);
    checkDocsBalance('quickLinks.desc', quickLinkDescs);
  }
}

// 11. Academy videos per-locale text-length balance (±5% max deviation from locale mean for name and description, plus min description length)
const seoLibPath = path.join(srcDir, 'lib', 'seo.ts');
if (fs.existsSync(seoLibPath)) {
  const seoContent = fs.readFileSync(seoLibPath, 'utf8');
  const MAX_ACADEMY_LENGTH_DEVIATION = 0.05;
  const academyRe = /export const ACADEMY_VIDEOS_(EN|DE|ES|ZH|FR|JA|AR): VideoObjectInput\[\] = \[([\s\S]*?)\];/g;
  let aMatch: RegExpExecArray | null;
  while ((aMatch = academyRe.exec(seoContent)) !== null) {
    const [, locUpper, block] = aMatch;
    const loc = locUpper.toLowerCase();
    const blockStartOffset = aMatch.index;
    const minDescLen = loc === 'zh' || loc === 'ja' ? 50 : 135;

    const names = [...block.matchAll(/name:\s*(?:\r?\n\s*)?'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: m.index ?? 0,
    }));
    const descs = [...block.matchAll(/description:\s*(?:\r?\n\s*)?'([^']+)'/g)].map((m) => ({
      text: m[1],
      offset: m.index ?? 0,
    }));

    const checkAcademyBalance = (
      fieldLabel: string,
      entries: Array<{ text: string; offset: number }>,
      minLen = 0,
    ) => {
      if (entries.length === 0) return;
      const mean = entries.reduce((sum, e) => sum + e.text.length, 0) / entries.length;
      for (const entry of entries) {
        if (minLen > 0 && entry.text.length < minLen) {
          issues.push({
            file: rel(seoLibPath),
            line: lineNumberAt(seoContent, blockStartOffset + entry.offset),
            rule: 'academy-text-length-balance',
            message: `[${loc}] ${fieldLabel} length (${entry.text.length} chars) is below minimum detailed length (${minLen} chars): "${entry.text.slice(0, 48)}..."`,
          });
        }
        const deviation = Math.abs(entry.text.length - mean) / mean;
        if (deviation > MAX_ACADEMY_LENGTH_DEVIATION) {
          issues.push({
            file: rel(seoLibPath),
            line: lineNumberAt(seoContent, blockStartOffset + entry.offset),
            rule: 'academy-text-length-balance',
            message: `[${loc}] ${fieldLabel} length (${entry.text.length} chars) deviates ${Math.round(deviation * 100)}% from locale mean (${Math.round(mean)} chars; max ±${Math.round(MAX_ACADEMY_LENGTH_DEVIATION * 100)}%): "${entry.text.slice(0, 48)}..."`,
          });
        }
      }
    };

    checkAcademyBalance('video.name', names);
    checkAcademyBalance('video.description', descs, minDescLen);
  }
}

// 12. Header navigation breakpoint fit across all 7 locales
const headerPath = path.join(srcDir, 'components', 'Header.astro');
if (fs.existsSync(headerPath)) {
  const headerContent = fs.readFileSync(headerPath, 'utf8');
  const BREAKPOINT_PX: Record<string, number> = {
    sm: 640,
    md: 768,
    lg: 1024,
    xl: 1280,
    '2xl': 1536,
  };

  const navBp = headerContent.match(/<nav\b[^>]*class="[^"]*\b(sm|md|lg|xl|2xl):flex\b/)?.[1];
  const actionsBp = headerContent.match(/<!-- Desktop Actions -->[\s\S]*?class="[^"]*\b(sm|md|lg|xl|2xl):flex\b/)?.[1];
  const triggerBp = headerContent.match(/id="mobile-menu-open"[\s\S]*?class="[^"]*\b(sm|md|lg|xl|2xl):hidden\b/)?.[1];
  const drawerBp = headerContent.match(/id="mobile-nav-drawer"[\s\S]*?class="[^"]*\b(sm|md|lg|xl|2xl):hidden\b/)?.[1];

  const foundBps = [navBp, actionsBp, triggerBp, drawerBp].filter((bp): bp is string => Boolean(bp));
  const uniqueBps = [...new Set(foundBps)];

  if (foundBps.length !== 4 || uniqueBps.length !== 1) {
    issues.push({
      file: rel(headerPath),
      line: 1,
      rule: 'header-nav-breakpoint-sync',
      message: `Desktop nav (${navBp ?? 'missing'}), desktop actions (${actionsBp ?? 'missing'}), mobile trigger (${triggerBp ?? 'missing'}), and mobile drawer (${drawerBp ?? 'missing'}) must share the exact same responsive breakpoint.`,
    });
  } else {
    const activeBp = uniqueBps[0];
    const bpWidth = BREAKPOINT_PX[activeBp];
    const availableWidth = Math.min(bpWidth, 1152); // max-w-6xl = 72rem = 1152px

    const estimateTextPx = (text: string): number => {
      let width = 0;
      for (const ch of text) {
        width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 14.5 : 8.2;
      }
      return width;
    };

    const requiredLocales = ['en', 'de', 'es', 'fr', 'zh', 'ja', 'ar'] as const;
    const navKeys = ['nav.features', 'nav.docs', 'nav.academy', 'nav.blog', 'nav.research'] as const;

    for (const loc of requiredLocales) {
      const dictPath = path.join(i18nDir, `${loc}.ts`);
      if (!fs.existsSync(dictPath)) continue;
      const dictContent = fs.readFileSync(dictPath, 'utf8');

      const getDictValue = (key: string): string => {
        const escaped = key.replace('.', '\\.');
        const match = dictContent.match(new RegExp(`'${escaped}':\\s*'([^']+)'`));
        return match?.[1] ?? '';
      };

      const navWidth = navKeys.reduce((sum, key) => sum + estimateTextPx(getDictValue(key)) + 24, 0) + (navKeys.length - 1) * 4;
      const ctaWidth = estimateTextPx(getDictValue('nav.cta')) + 28 + 22;
      const switcherWidth = 64 + 84 + 16; // ThemeSwitcher + LanguageSwitcher + gaps
      const chromeWidth = 48 + 128 + 32 + 24; // container px + brand + outer gaps + safety margin
      const estimatedTotal = Math.ceil(chromeWidth + navWidth + switcherWidth + ctaWidth);

      if (estimatedTotal > availableWidth) {
        const recommended = Object.entries(BREAKPOINT_PX).find(([, px]) => Math.min(px, 1152) >= estimatedTotal)?.[0] ?? '2xl';
        issues.push({
          file: rel(headerPath),
          line: 1,
          rule: 'header-nav-breakpoint-fit',
          message: `[${loc}] Estimated desktop header width (${estimatedTotal}px) exceeds "${activeBp}:" viewport budget (${availableWidth}px). Raise Header.astro breakpoint to "${recommended}:" or shorten nav labels.`,
        });
      }
    }
  }
}

if (issues.length > 0) {
  console.error(`Website lint failed with ${issues.length} issue(s):\n`);
  for (const issue of issues) {
    console.error(`  ${issue.file}:${issue.line} [${issue.rule}] ${issue.message}`);
  }
  process.exit(1);
}

console.log('Website lint passed (0 issues).');
