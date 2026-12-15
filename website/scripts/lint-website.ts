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

if (issues.length > 0) {
  console.error(`Website lint failed with ${issues.length} issue(s):\n`);
  for (const issue of issues) {
    console.error(`  ${issue.file}:${issue.line} [${issue.rule}] ${issue.message}`);
  }
  process.exit(1);
}

console.log('Website lint passed (0 issues).');
