import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quoteShipping, quoteShippingWithOffers } from '../src/lib/server/shipping.ts';
import { combinedShippingText } from '../src/i18n/combined-shipping.ts';

const row = (sku: string, slug: string, grams: number, thb: number, extra = {}) => ({ sku, product_id: slug, product_slug: slug, option_codes: [], product_lifecycle: 'published', lifecycle: 'active', sales_mode: 'checkout', on_hand: 10, reserved: 0, weight_grams: grams, price_usd_minor: thb / 30, price_jpy: thb / 20, price_thb_minor: thb, ...extra });
const EMS = [{ maxGrams: 100, thbMinor: 5000 }, { maxGrams: 500, thbMinor: 7000 }, { maxGrams: 1000, thbMinor: 8000 }, { maxGrams: 2000, thbMinor: 10000 }];
const address = { line1: '1', line2: '', city: 'Tokyo', state: '', postal_code: '1', country: 'JP' };
function deps(rows: any[], bands: any[] = EMS) {
  return { config: async () => ({ allowed_countries: ['TH', 'JP'], pickup_enabled: true, shipping_rates: { 'TH:ems_local': bands, 'JP:epacket': bands } }), inventory: async () => rows, exchangeRates: async () => ({ usdThb: 35, jpyThb: .25, date: '2026-12-26', source: 'Frankfurter' as const }) };
}
const buy = (productId: string, quantity = 1) => ({ productId, options: {}, quantity });

test('the box and bubble wrap add 300 g once per parcel, however many items are inside', async () => {
  const d = deps([row('a', 'plug', 100, 30000)]);
  assert.equal((await quoteShipping([buy('plug')], 'th', 'TH', 'ems_local', d)).weightGrams, 400);
  assert.equal((await quoteShipping([buy('plug', 5)], 'th', 'TH', 'ems_local', d)).weightGrams, 800);
  assert.equal((await quoteShipping([buy('plug')], 'th', 'TH', 'pickup', d)).weightGrams, 0);
  const heavy = deps([row('a', 'plug', 1700, 30000)]);
  assert.equal((await quoteShipping([buy('plug')], 'th', 'TH', 'ems_local', heavy)).amount, 10000);
  await assert.rejects(quoteShipping([buy('plug')], 'th', 'TH', 'ems_local', deps([row('a', 'plug', 1701, 30000)])), /shipping_contact_required/);
});
test('one item: the cart shows what adding another really does to shipping per item', async () => {
  const { combine } = await quoteShippingWithOffers([buy('plug')], 'th', 'TH', 'ems_local', deps([row('a', 'plug', 100, 30000), row('b', 'reed', 50, 20000), row('c', 'case', 400, 50000)]));
  assert.deepEqual(combine, { count: 1, perItem: 7000, saved: 0, nextPerItem: 3500, picks: [{ slug: 'reed', from: 20000, extra: 0 }, { slug: 'case', from: 50000, extra: 1000 }] });
});
test('several items: shipping per item, and the saving against one parcel each', async () => {
  const { combine } = await quoteShippingWithOffers([buy('plug', 2), buy('reed')], 'th', 'TH', 'ems_local', deps([row('a', 'plug', 100, 30000), row('b', 'reed', 50, 20000)]));
  assert.equal(combine!.count, 3);
  assert.equal(combine!.perItem, Math.ceil(8000 / 3));
  assert.equal(combine!.saved, 7000 * 3 - 8000);
});
test('a suggestion must be buyable now, fit the parcel and lower shipping per item for every option', async () => {
  const rows = [row('a', 'plug', 100, 30000), row('sold', 'sold-out', 10, 1000, { on_hand: 1, reserved: 1 }), row('draft', 'draft', 10, 1000, { product_lifecycle: 'draft' }), row('off', 'archived-sku', 10, 1000, { lifecycle: 'archived' }), row('ask', 'inquiry', 10, 1000, { sales_mode: 'online_inquiry' }), row('big', 'too-heavy', 1700, 1000), row('free', 'no-price', 10, 1000, { price_thb_minor: null }), row('l', 'mixed', 50, 9000, { option_codes: ['l'] }), row('h', 'mixed', 700, 12000, { option_codes: ['h'] })];
  const { combine } = await quoteShippingWithOffers([buy('plug')], 'th', 'TH', 'ems_local', deps(rows));
  assert.deepEqual(combine!.picks, [{ slug: 'mixed', from: 9000, extra: 3000 }]);
  const steep = await quoteShippingWithOffers([buy('plug')], 'th', 'TH', 'ems_local', deps([row('a', 'plug', 100, 30000, { on_hand: 1 }), row('b', 'reed', 200, 20000)], [{ maxGrams: 500, thbMinor: 7000 }, { maxGrams: 2000, thbMinor: 20000 }]));
  assert.deepEqual([steep.combine!.nextPerItem, steep.combine!.picks], [null, []]);
});
test('offers use the customer\'s own currency and never appear for pickup', async () => {
  const d = deps([row('a', 'plug', 100, 30000), row('b', 'reed', 50, 21000)]);
  const { amount, combine } = await quoteShippingWithOffers([buy('plug')], 'en', 'JP', 'epacket', d, address);
  assert.equal(amount, 1529);
  assert.equal(combine!.nextPerItem, 765);
  assert.deepEqual(combine!.picks, [{ slug: 'reed', from: 700, extra: 0 }]);
  assert.equal((await quoteShippingWithOffers([buy('plug')], 'th', 'TH', 'pickup', d)).combine, null);
});
test('four languages, and customers are not shown the packing weight', () => {
  for (const lang of ['en', 'th', 'ja', 'zh-CN'] as const) {
    assert.match(combinedShippingText(lang, 'next', { from: 'A1', to: 'B2' }), /A1[^]*B2|B2[^]*A1/);
    assert.match(combinedShippingText(lang, 'each', { each: 'C3' }), /C3/);
    assert.match(combinedShippingText(lang, 'saved', { saved: 'D4' }), /D4/);
    assert.match(combinedShippingText(lang, 'extra', { extra: 'E5' }), /E5/);
  }
  assert.doesNotMatch(readFileSync('src/components/account/ShippingQuotes.svelte', 'utf8'), /weightGrams\/1000/);
});
test('"see what fits" always answers a click, even when the list is already on screen', () => {
  const navbar = readFileSync(new URL('../src/components/Navbar.svelte', import.meta.url), 'utf8');
  assert.match(navbar, /function showBoxPicks\(\)\{[^\n]*scrollIntoView[^\n]*boxNoticed=true/);
  assert.match(navbar, /id="same-box" class="same-box" class:noticed=\{boxNoticed\}/);
  assert.match(navbar, /\.same-box\.noticed\{/);
});
