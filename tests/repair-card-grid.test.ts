import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('every repair-services section lays its cards out through the same row of at most three, in all four languages', () => {
  for (const file of ['repair-services', 'th/repair-services', 'ja/repair-services', 'zh-CN/repair-services']) {
    const page = read(`src/pages/${file}.astro`);
    assert.equal(page.match(/<div class="repair-cards">/g)?.length, 3, file);
    assert.doesNotMatch(page, /md:grid-cols-2|max-w-4xl/, file);
  }
});

test('on PC and iPad a row holds three cards, a short last row stays centred, and a phone shows one card per row', () => {
  const css = read('src/styles/repair-editorial.css');
  assert.match(css, /\.repair-cards\{display:flex;flex-wrap:wrap;justify-content:center;gap:2rem;\}/);
  assert.match(css, /\.repair-cards>\.card\{width:100%;\}/);
  assert.match(css, /@media \(min-width:768px\)\{\.repair-cards>\.card\{width:calc\(\(100% - 4rem\)\/3\);\}\}/);
});
