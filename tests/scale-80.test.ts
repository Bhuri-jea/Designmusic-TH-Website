import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : /\.(astro|svelte|css)$/.test(name) ? [path] : [];
});

test('public pages render at 80% from 768px up; the admin layout is untouched', () => {
  const css = read('src/styles/scale-80.css');
  assert.match(css, /@media\s*\(min-width:\s*768px\)\s*\{\s*html\s*\{\s*zoom:\s*0?\.8\s*\}/);
  assert.match(read('src/layouts/Layout.astro'), /styles\/scale-80\.css/);
  assert.doesNotMatch(read('src/layouts/AdminLayout.astro'), /scale-80/);
  assert.match(css, /--vw:\s*1\.25vw/);
  assert.match(css, /\.min-h-screen\s*\{\s*min-height:\s*calc\(100\*var\(--vh\)\)/);
});

// Under zoom 0.8 a raw 100vw would be only 80% of the screen, so public styles go through --vw/--vh/--svh/--dvh.
test('public styles and components do not use raw viewport units', () => {
  const skip = [/styles\/admin\.css$/, /styles\/scale-80\.css$/, /components\/account\//];
  const raw = /(?<![\w-])-?\d*\.?\d+(vw|vh|svh|dvh)\b/;
  for (const file of walk(join(root, 'src'))) {
    const rel = relative(root, file);
    if (skip.some((pattern) => pattern.test(rel))) continue;
    const hit = readFileSync(file, 'utf8').split('\n').findIndex((line) => raw.test(line));
    assert.equal(hit, -1, `${rel}:${hit + 1} uses a raw viewport unit`);
  }
});
