import test from 'node:test';
import assert from 'node:assert/strict';
import { alternateLinks, buildRobots, buildSitemap, canonicalHref, isPrivateRoute, siteOrigin } from '../src/lib/seo.ts';

const origin = 'https://designmusic-th.com';

test('the sitemap lists every page in all four languages with hreflang alternates', () => {
  const xml = buildSitemap(origin, ['shakuhachi']);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  for (const loc of [`${origin}/`, `${origin}/th`, `${origin}/ja`, `${origin}/zh-CN`, `${origin}/th/about`, `${origin}/zh-CN/repair-services`, `${origin}/ja/booking`, `${origin}/product`, `${origin}/th/product/shakuhachi`])
    assert.ok(xml.includes(`<loc>${loc}</loc>`), loc);
  assert.match(xml, /<xhtml:link rel="alternate" hreflang="th" href="https:\/\/designmusic-th\.com\/th\/about"\/>/);
  assert.match(xml, /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/designmusic-th\.com\/about"\/>/);
});
test('the legal page appears once, without language copies, and private pages never appear', () => {
  const xml = buildSitemap(origin, []);
  assert.equal(xml.split(`<loc>${origin}/policies</loc>`).length - 1, 1);
  assert.ok(!xml.includes('/th/policies'));
  for (const hidden of ['/login', '/signup', '/profile', '/admin', '/success', '/api/']) assert.ok(!xml.includes(hidden), hidden);
});
test('product slugs are escaped in the XML', () => {
  assert.ok(buildSitemap(origin, ['a&b']).includes('/product/a&amp;b'));
});
test('robots.txt allows crawling, hides private areas in every language and points to the sitemap', () => {
  const txt = buildRobots(origin);
  assert.match(txt, /^User-agent: \*\nAllow: \//);
  for (const prefix of ['', '/th', '/ja', '/zh-CN']) for (const area of ['/admin', '/profile', '/login', '/signup', '/success'])
    assert.ok(txt.includes(`Disallow: ${prefix}${area}\n`), prefix + area);
  assert.ok(txt.includes('Disallow: /api/\n'));
  assert.match(txt, /Sitemap: https:\/\/designmusic-th\.com\/sitemap\.xml\n$/);
});
test('canonical link drops the query string and trailing slash', () => {
  assert.equal(canonicalHref(origin, '/th/about/'), `${origin}/th/about`);
  assert.equal(canonicalHref(origin, '/'), `${origin}/`);
  assert.equal(canonicalHref(origin, '/product'), `${origin}/product`);
});
test('alternate links exist for translated routes only', () => {
  assert.equal(alternateLinks(origin, '/policies').length, 0);
  assert.equal(alternateLinks(origin, '/th/login').length, 0);
  const links = alternateLinks(origin, '/ja/product/shakuhachi');
  assert.deepEqual(links.map((l) => l.hreflang), ['en', 'th', 'ja', 'zh-CN', 'x-default']);
  assert.equal(links[4].href, `${origin}/product/shakuhachi`);
});
test('account, checkout and admin routes are private', () => {
  for (const route of ['/login', '/signup', '/profile', '/profile/orders', '/success', '/cancel', '/cart-cancelled', '/admin', '/admin/royalty']) assert.ok(isPrivateRoute(route), route);
  for (const route of ['/', '/about', '/product/shakuhachi', '/booking']) assert.ok(!isPrivateRoute(route), route);
});
test('the site origin comes from APP_ORIGIN only when it is a public https address', () => {
  assert.equal(siteOrigin(() => 'https://designmusic-th.com/'), origin);
  assert.equal(siteOrigin(() => 'http://127.0.0.1:4322'), origin);
  assert.equal(siteOrigin(() => undefined), origin);
});

test('the layout emits canonical, hreflang and noindex tags and the endpoints exist', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const layout = readFileSync(new URL('../src/layouts/Layout.astro', import.meta.url), 'utf8');
  assert.match(layout, /rel="canonical"/);
  assert.match(layout, /hreflang=\{link\.hreflang\}/);
  assert.match(layout, /name="robots" content="noindex, nofollow"/);
  assert.ok(existsSync(new URL('../src/pages/robots.txt.ts', import.meta.url)));
  assert.ok(existsSync(new URL('../src/pages/sitemap.xml.ts', import.meta.url)));
});
