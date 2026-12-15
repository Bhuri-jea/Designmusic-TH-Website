import test from 'node:test';
import assert from 'node:assert/strict';
import { localeRedirect, parseLangCookie } from '../src/lib/locale-detect.ts';

const base = { method: 'GET', pathname: '/', search: '', cookieHeader: null as string | null, country: 'TH' as string | null, userAgent: 'Mozilla/5.0' as string | null };
const go = (over: Partial<typeof base>) => localeRedirect({ ...base, ...over });

test('Thai, Chinese and Japanese visitors are sent to their language', () => {
  assert.equal(go({}), '/th');
  assert.equal(go({ country: 'CN', pathname: '/product/shakuhachi' }), '/zh-CN/product/shakuhachi');
  assert.equal(go({ country: 'JP', pathname: '/about' }), '/ja/about');
});
test('other or unknown countries stay on English', () => {
  for (const country of ['US', 'HK', 'TW', null]) assert.equal(go({ country }), null);
});
test('the saved choice beats the country', () => {
  assert.equal(go({ cookieHeader: 'dm_lang=en' }), null);
  assert.equal(go({ cookieHeader: 'a=1; dm_lang=ja' }), '/ja');
  assert.equal(go({ cookieHeader: 'dm_lang=th', country: 'US', pathname: '/x' }), '/th/x');
});
test('an unknown cookie value is ignored', () => {
  assert.equal(parseLangCookie('dm_lang=xx'), null);
  assert.equal(parseLangCookie('other=th'), null);
  assert.equal(parseLangCookie(null), null);
  assert.equal(go({ cookieHeader: 'dm_lang=xx' }), '/th');
});
test('the query string is kept', () => {
  assert.equal(go({ pathname: '/success', search: '?order_id=abc' }), '/th/success?order_id=abc');
  assert.equal(go({ search: '?a=1' }), '/th?a=1');
});
test('already localized and technical paths are never redirected', () => {
  for (const pathname of ['/th', '/th/about', '/ja/x', '/zh-CN', '/api/admin/royalty', '/admin', '/admin/royalty', '/_astro/a.js', '/favicon.png', '/login'])
    assert.equal(go({ pathname }), null, pathname);
});
test('only real locale prefixes count as localized', () => {
  assert.equal(go({ pathname: '/thailand' }), '/th/thailand');
});
test('only GET and HEAD are redirected', () => {
  assert.equal(go({ method: 'POST' }), null);
  assert.equal(go({ method: 'HEAD' }), '/th');
});
test('bots and requests without a user agent are never redirected', () => {
  for (const userAgent of ['Googlebot/2.1', 'facebookexternalhit/1.1', 'Bingbot', '', null]) assert.equal(go({ userAgent }), null, String(userAgent));
});
