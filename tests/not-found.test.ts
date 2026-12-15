import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ui } from '../src/i18n/ui.ts';

const keys = ['notFound.code', 'notFound.title', 'notFound.body', 'notFound.home', 'notFound.products', 'notFound.repair'] as const;
const copy = (lang: keyof typeof ui) => ui[lang] as Record<string, string>;

test('the not-found copy exists in all four languages and is translated', () => {
  for (const lang of ['en', 'ja', 'zh-CN', 'th'] as const)
    for (const key of keys) assert.ok(copy(lang)[key]?.trim(), `${lang} ${key}`);
  for (const lang of ['ja', 'zh-CN', 'th'] as const)
    for (const key of ['notFound.title', 'notFound.body', 'notFound.home'])
      assert.notEqual(copy(lang)[key], copy('en')[key], `${lang} ${key}`);
});

test('the branded 404 page is localized from the path, keeps links in the visitor language and is never indexed', () => {
  const file = new URL('../src/pages/404.astro', import.meta.url);
  assert.ok(existsSync(file));
  const page = readFileSync(file, 'utf8');
  assert.match(page, /<Layout[^>]*noindex/);
  assert.match(page, /getCurrentLang\(Astro\.url\)/);
  for (const route of ['/', '/product', '/repair-services']) assert.match(page, new RegExp(`localizedPath\\('${route}'`));
  assert.doesNotMatch(page, /\b\d+(?:\.\d+)?(?:vw|vh|svh|dvh)\b/);
});

test('a missing page is answered with status 404, not 200', () => {
  const page = readFileSync(new URL('../src/pages/404.astro', import.meta.url), 'utf8');
  assert.match(page, /Astro\.response\.status\s*=\s*404/);
});
