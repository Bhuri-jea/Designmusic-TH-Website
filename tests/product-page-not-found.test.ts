import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : /\.astro$/.test(name) ? [path] : [];
});

// Astro ignores a Response returned from a component: the visitor gets an empty page with status 200.
test('only pages, never components or layouts, return a Response', () => {
  for (const file of [...walk(join(root, 'src/components')), ...walk(join(root, 'src/layouts'))])
    assert.doesNotMatch(readFileSync(file, 'utf8'), /return\s+new Response/, file);
});

test('every page that renders CatalogProductPage answers 404 itself when the product is not published', () => {
  const pages = walk(join(root, 'src/pages')).filter((file) => /<CatalogProductPage/.test(readFileSync(file, 'utf8')));
  assert.ok(pages.length >= 10);
  for (const file of pages) assert.match(readFileSync(file, 'utf8'), /if\(!product\)return new Response\(null,\{status:404\}\)/, file);
});
