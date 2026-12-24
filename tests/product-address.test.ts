import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pageAddressState, RESERVED_ADDRESSES } from '../src/lib/catalog-presentation.ts';
import { followRenamedProducts, type CartState } from '../src/lib/cart-storage.ts';
import { productOptionDescription } from '../src/lib/product-option-copy.ts';
import { shakuhachiPurchaseOptions } from '../src/lib/shakuhachi-options.ts';

test('a page address is open before the first publication and whenever the product is off the shop', () => {
  assert.deepEqual(pageAddressState('draft', false), { locked: false, breaksOldLink: false });
  assert.deepEqual(pageAddressState('published', true), { locked: true, breaksOldLink: false });
  assert.deepEqual(pageAddressState('draft', true), { locked: false, breaksOldLink: true });
  assert.deepEqual(pageAddressState('archived', true), { locked: false, breaksOldLink: true });
});
test('addresses that belong to fixed pages are reserved', () => {
  assert.ok(RESERVED_ADDRESSES.includes('woodwindaccessories'));
  assert.ok(existsSync('src/pages/product/woodwindaccessories.astro'));
});
test('a cart filled before the rename still points at the same item', () => {
  const lot = { entryId: '33333333-3333-4333-8333-333333333333', productId: 'old-name', variant: 'sku-1', quantity: 2 };
  const other = { ...lot, entryId: '44444444-4444-4444-8444-444444444444', productId: 'gone', variant: 'sku-9' };
  const state: CartState = { version: 1, items: [lot, other], attempts: [] };
  const skus = [{ sku: 'sku-1', productSlug: 'new-name' }] as never;
  const next = followRenamedProducts(state, skus);
  assert.deepEqual(next.items.map(item => item.productId), ['new-name', 'gone']);
  assert.equal(next.items[0].quantity, 2);
  assert.equal(followRenamedProducts(next, skus), next, 'nothing to do the second time');
});
test('built-in texts follow the product, not its address', () => {
  assert.equal(productOptionDescription('shakuhachi', 'toneHoles', 'standard', {}, 'en').length > 0, true);
  const product = { slug: 'modern-flute', productKey: 'shakuhachi', optionGroups: [{ code: 'mouthpiece', label: 'M', values: [{ code: 'balance', label: 'B' }] }], skus: [{ optionCodes: ['balance'] }] };
  assert.equal(shakuhachiPurchaseOptions(product).includesBalance, true);
  assert.equal(shakuhachiPurchaseOptions({ ...product, productKey: undefined }).includesBalance, false);
  const page = readFileSync('src/components/pages/Home.astro', 'utf8');
  assert.doesNotMatch(page, /getPath\('\/product\/(shakuhachi|siliconepads)'\)/);
  assert.match(readFileSync('src/lib/server/catalog-public.ts', 'utf8'), /original_slug/);
});
const migration = 'supabase/migrations/20261224000001_product_address.sql';
test('the migration keeps formulas, codes, orders and planned emails on the renamed product', { skip: !existsSync(migration) }, () => {
  const sql = readFileSync(migration, 'utf8');
  for (const needle of ['royalty_rules', 'order_items', 'discount_codes', 'marketing_campaigns', 'original_slug', 'published_slug_immutable', "'SL001'"]) assert.ok(sql.includes(needle), needle);
});
