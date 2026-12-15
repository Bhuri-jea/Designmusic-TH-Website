import test from 'node:test';
import assert from 'node:assert/strict';
import { langCookieValue, parseLangCookie } from '../src/lib/locale-detect.ts';

test('the language cookie is a one-year, site-wide, Lax cookie', () => {
  assert.equal(langCookieValue('th'), 'dm_lang=th; Path=/; Max-Age=31536000; SameSite=Lax');
});
test('every language round-trips through the parser', () => {
  for (const lang of ['en', 'th', 'ja', 'zh-CN'] as const) assert.equal(parseLangCookie(langCookieValue(lang).split(';')[0]), lang);
});
