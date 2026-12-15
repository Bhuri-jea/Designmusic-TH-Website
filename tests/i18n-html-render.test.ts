import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const ui = readFileSync(join(root, 'src/i18n/ui.ts'), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(astro|svelte)$/.test(name) ? [path] : [];
  });
}

// Translation strings that contain HTML tags (<br/>, <span>…) must be rendered as HTML, otherwise visitors see the tag text.
test('every translation with HTML is rendered with set:html or {@html}', () => {
  const keys = new Set<string>();
  for (const m of ui.matchAll(/['"]([\w.-]+)['"]\s*:\s*\n?\s*(['"`])((?:(?!\2)[^\\]|\\.)*)\2/g)) if (/<[a-z/]/i.test(m[3])) keys.add(m[1]);
  assert.ok(keys.size > 0);
  const sources = files(join(root, 'src')).map((path) => readFileSync(path, 'utf8'));
  for (const key of keys) {
    for (const source of sources) {
      for (const use of source.matchAll(new RegExp(`t\\(\\s*['"]${key.replace(/\./g, '\\.')}['"]\\s*\\)`, 'g'))) {
        const before = source.slice(Math.max(0, use.index! - 40), use.index!);
        assert.match(before, /(set:html=\{|\{@html\s+)$/, `${key} contains HTML but is rendered as text`);
      }
    }
  }
});
