import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { localeRedirect } from '../src/lib/locale-detect.ts';

const pages = new URL('../src/pages/', import.meta.url);
const exists = (rel: string) => existsSync(new URL(rel, pages));
const input = (pathname: string, country: string) => ({ method: 'GET', pathname, search: '', cookieHeader: null, country, userAgent: 'Mozilla/5.0' });

test('pages that exist only in English are never redirected', () => {
  for (const pathname of ['/policies', '/privacy', '/terms', '/shipping-returns', '/policies/', '/.well-known/apple-app-site-association'])
    for (const country of ['TH', 'JP', 'CN']) assert.equal(localeRedirect(input(pathname, country)), null, `${country} ${pathname}`);
});

test('every redirect lands on a page that exists', () => {
  const langs: Array<[string, string]> = [['TH', 'th'], ['JP', 'ja'], ['CN', 'zh-CN']];
  for (const file of readdirSync(pages)) {
    if (!file.endsWith('.astro') || file.startsWith('[')) continue;
    const name = file.replace(/\.astro$/, '');
    const pathname = name === 'index' ? '/' : `/${name}`;
    for (const [country, lang] of langs) {
      const target = localeRedirect(input(pathname, country));
      if (target === null) continue;
      const rel = name === 'index' ? `${lang}/index.astro` : `${lang}/${name}.astro`;
      assert.ok(exists(rel) || exists(`[lang]/${name}.astro`), `${country} ${pathname} -> ${target} has no page`);
    }
  }
});
