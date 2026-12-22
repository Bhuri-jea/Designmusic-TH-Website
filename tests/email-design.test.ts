import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { designProblems, designSlugs, designText, fromPlainText, productCards, renderDesign, validateDesign, type Design } from '../src/lib/email-design.ts';
import { TEMPLATE_IDS, buildTemplate } from '../src/lib/email-templates.ts';

const design = (blocks: unknown[], over = {}) => ({ theme: 'classic', preheader: '', blocks, ...over }) as Design;
const hero = { type: 'hero', image: 'https://cdn.example.test/a.jpg', alt: 'Sax', title: 'Big <sale>', text: 'Line 1\nLine 2', label: 'Shop now', link: '/product' };
const cards = [
  { slug: 'plug', name: 'End <Plug>', image: '/images/product1.jpg', price: '฿500.00', from: true, badge: 'New' },
  { slug: 'flute', name: 'Flute', image: 'https://cdn.example.test/f.jpg', price: '฿9,000.00', from: false, badge: '' },
];
const render = (d: Design, locale: 'en' | 'th' | 'ja' | 'zh-CN' = 'th', products = cards) => renderDesign({ design: d, locale, origin: 'https://shop.example.test', products, unsubscribeUrl: 'https://shop.example.test/th/unsubscribe?token=x' });

test('a complete design is accepted and cleaned', () => {
  const ok = validateDesign(design([hero, { type: 'text', title: '', text: ' Hi ' }, { type: 'products', title: 'Picks', slugs: ['plug', 'flute'] }, { type: 'button', label: 'Go', link: 'https://example.test/x' }]));
  assert.equal(ok?.blocks.length, 4);
  assert.equal((ok!.blocks[1] as { text: string }).text, 'Hi');
});

test('designs that would send a broken or unsafe email are refused', () => {
  const bad = [
    design([]), design([{ type: 'script', text: 'x' }]), design([hero], { theme: 'nope' }), design([hero], { extra: 1 }), design([{ ...hero, extra: 1 }]),
    design([{ ...hero, title: '' }]), design([{ ...hero, image: 'http://insecure.test/a.jpg' }]), design([{ ...hero, image: 'javascript:alert(1)' }]),
    design([{ ...hero, link: 'javascript:alert(1)' }]), design([{ ...hero, link: '//evil.test' }]), design([{ ...hero, label: 'Go', link: '' }]),
    design([{ type: 'image', image: '', alt: '', link: '' }]), design([{ type: 'text', title: '', text: '' }]), design([{ type: 'products', title: '', slugs: [] }]),
    design([{ type: 'products', title: '', slugs: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }]), design([{ type: 'button', label: '', link: '/product' }]),
    design(Array.from({ length: 21 }, () => hero)), null, 'x',
  ];
  for (const value of bad) assert.equal(validateDesign(value), null, JSON.stringify(value)?.slice(0, 120));
});

test('the editor can say which block still needs something', () => {
  assert.deepEqual(designProblems(design([hero, { type: 'image', image: '', alt: '', link: '' }, { type: 'products', title: '', slugs: [] }])), [{ index: 1, code: 'image' }, { index: 2, code: 'products' }]);
});

test('the email shows pictures, prices and buttons, escapes what the admin typed and links to the member language', () => {
  const { html, text } = render(design([hero, { type: 'products', title: 'Picks', slugs: ['plug', 'flute'] }]));
  assert.match(html, /Big &lt;sale&gt;/);
  assert.doesNotMatch(html, /<sale>|<Plug>/);
  assert.match(html, /Line 1<br>Line 2/);
  assert.match(html, /src="https:\/\/cdn\.example\.test\/a\.jpg"/);
  assert.match(html, /src="https:\/\/shop\.example\.test\/images\/product1\.jpg"/);
  assert.match(html, /href="https:\/\/shop\.example\.test\/th\/product\/plug"/);
  assert.match(html, /href="https:\/\/shop\.example\.test\/th\/product"/);
  assert.match(html, /เริ่มต้น ฿500\.00/);
  assert.match(html, /unsubscribe\?token=x/);
  assert.match(text, /Big <sale>/);
  assert.match(text, /End <Plug> - เริ่มต้น ฿500\.00/);
  assert.match(text, /unsubscribe\?token=x/);
  assert.match(render(design([hero]), 'en').html, /href="https:\/\/shop\.example\.test\/product"/);
  assert.doesNotMatch(html, /<script|<style[^>]*>[^<]*@import/);
});

test('products taken off the shop are left out, and an empty product row disappears', () => {
  const { html } = render(design([hero, { type: 'products', title: 'Picks', slugs: ['gone'] }]));
  assert.doesNotMatch(html, /Picks|gone/);
});

test('product cards show the lowest price in the member currency', () => {
  const raw = [{ slug: 'plug', name: 'Plug', badge: '', thumbnail: '/a.jpg', skus: [{ prices: { usd: 2500, jpy: 3000, thb: 90000 } }, { prices: { usd: 1500, jpy: 2000, thb: 50000 } }] }, { slug: 'ask', name: 'Ask', badge: '', thumbnail: '', skus: [{ prices: { usd: null, jpy: null, thb: null } }] }];
  const th = productCards(raw, 'th'), ja = productCards(raw, 'ja');
  assert.match(th[0].price!, /500/); assert.equal(th[0].from, true);
  assert.match(ja[0].price!, /2,000/);
  assert.equal(th[1].price, null);
});

test('older plain-text drafts open as one text block', () => {
  const d = fromPlainText('Hello\n\nWorld');
  assert.deepEqual(d.blocks, [{ type: 'text', title: '', text: 'Hello\n\nWorld' }]);
  assert.match(designText(d), /Hello/);
  assert.deepEqual(designSlugs(design([{ type: 'products', title: '', slugs: ['a', 'b'] }, { type: 'products', title: '', slugs: ['b'] }])), ['a', 'b']);
});

test('every ready-made template is a valid email in all four languages', () => {
  for (const id of TEMPLATE_IDS) for (const locale of ['en', 'th', 'ja', 'zh-CN'] as const) {
    const made = buildTemplate(id, locale, ['plug', 'flute']);
    assert.ok(made.subject.length > 0 && made.subject.length <= 150);
    assert.ok(validateDesign(made.design), `${id} ${locale}`);
  }
  for (const id of TEMPLATE_IDS) assert.ok(validateDesign(buildTemplate(id, 'en', []).design), `${id} without products`);
  const source = readFileSync('src/lib/email-templates.ts', 'utf8');
  for (const [, file] of source.matchAll(/'(\/images\/[^']+)'/g)) assert.ok(existsSync('public' + file), file);
});

const migration = 'supabase/migrations/20261223000001_marketing_design.sql';
test('the migration stores the design and passes it to each queued email', { skip: !existsSync(migration) }, () => {
  const sql = readFileSync(migration, 'utf8');
  for (const needle of ['add column if not exists design jsonb', "'design', campaign.design", 'p_design jsonb', 'drop function if exists public.admin_save_marketing_campaign(uuid, text, text, text, text)', 'marketing_campaigns_body_check', 'to service_role'])
    assert.ok(sql.includes(needle), needle);
});

test('photos are made small enough for email and never enlarged', async () => {
  const { fitWidth } = await import('../src/lib/shrink-image.ts');
  assert.deepEqual(fitWidth(4000, 3000), { width: 1200, height: 900 });
  assert.deepEqual(fitWidth(600, 400), { width: 600, height: 400 });
});
