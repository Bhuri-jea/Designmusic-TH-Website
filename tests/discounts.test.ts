import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { applyDiscount, normalizeCode, validateDiscount } from '../src/lib/discount.ts';
import { createDiscountHandlers, previewDiscount } from '../src/lib/server/discounts.ts';
import { runCheckout } from '../src/lib/checkout-client.ts';
import { addCartItem, emptyCart, submitCart } from '../src/lib/cart-storage.ts';
import { renderDesign, validateDesign, type Design } from '../src/lib/email-design.ts';
import { HttpError } from '../src/lib/server/http.ts';
import { SupabaseRequestError } from '../src/lib/server/supabase.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const line = (productId: string, unitAmount: number, quantity = 1) => ({ sku: productId + '-a', productId, variant: 'a', options: {}, quantity, name: productId, unitAmount });
const read = (path: string) => readFileSync(path, 'utf8');

test('codes ignore case and spaces and refuse anything else', () => {
  assert.equal(normalizeCode(' save10 '), 'SAVE10');
  for (const bad of ['', 'AB', 'A'.repeat(21), 'SAVE 10', 'ลด10', '<b>', null, 5]) assert.equal(normalizeCode(bad), null);
});

test('the percentage comes off each piece, so lines always add up to the total', () => {
  const out = applyDiscount([line('plug', 19900, 3), line('flute', 333)], { code: 'SAVE10', percent: 10, productSlugs: null });
  assert.deepEqual(out.lines.map(l => l.unitAmount), [17910, 300]);
  assert.equal(out.subtotal, 17910 * 3 + 300);
  assert.equal(out.amountOff, 19900 * 3 + 333 - out.subtotal);
});

test('a code for chosen products leaves the others at full price, and never makes an item free', () => {
  const out = applyDiscount([line('plug', 1000), line('flute', 1000)], { code: 'PLUG20', percent: 20, productSlugs: ['plug'] });
  assert.deepEqual(out.lines.map(l => l.unitAmount), [800, 1000]);
  assert.equal(applyDiscount([line('flute', 1000)], { code: 'PLUG20', percent: 20, productSlugs: ['plug'] }).amountOff, 0);
  assert.equal(applyDiscount([line('x', 1)], { code: 'BIG', percent: 90, productSlugs: null }).lines[0].unitAmount, 1);
});

const form = { code: 'save10', percent: 10, productSlugs: null, startsOn: null, endsOn: '2026-12-31', maxUses: 100, oncePerCustomer: true, active: true };
test('the admin form is checked and dates mean whole days in Bangkok', () => {
  const ok = validateDiscount(form)!;
  assert.equal(ok.code, 'SAVE10');
  assert.equal(ok.endsAt, '2026-12-31T16:59:59.000Z');
  assert.equal(validateDiscount({ ...form, startsOn: '2026-12-25' })!.startsAt, '2026-12-24T17:00:00.000Z');
  for (const over of [{ code: 'x' }, { percent: 0 }, { percent: 91 }, { percent: 10.5 }, { productSlugs: [] }, { productSlugs: ['a b'] }, { endsOn: '2026-02-31' }, { endsOn: 'soon' }, { startsOn: '2027-01-01' }, { maxUses: 0 }, { maxUses: 1.5 }, { oncePerCustomer: 1 }, { extra: 1 }])
    assert.equal(validateDiscount({ ...form, ...over }), null, JSON.stringify(over));
});

const inventory = [{ sku: 'plug-a', product_slug: 'plug' }];
function preview(state: Record<string, unknown> | null, over = {}) {
  return previewDiscount(new Request('https://s.test'), { code: 'save10', locale: 'th', items: [{ productId: 'saxophone-end-plug', variant: 'plain', quantity: 2 }] }, {
    customer: async () => ({ id: ID }) as never, inventory: async () => [], check: async () => state as never, ...over });
}
test('the cart preview returns the saving in the cart currency', async () => {
  const out = await preview({ state: 'ok', code: 'SAVE10', percent: 10, productSlugs: null });
  assert.deepEqual(out, { code: 'SAVE10', percent: 10, amountOff: 4000, subtotal: 36000, currency: 'thb' });
});
test('every reason a code cannot be used has its own answer', async () => {
  for (const state of ['not_found', 'not_started', 'expired', 'used_up', 'already_used'])
    await assert.rejects(preview({ state }), (e: HttpError) => e.status === 409 && e.code === 'discount_' + state);
  await assert.rejects(preview({ state: 'ok', code: 'P', percent: 10, productSlugs: ['other'] }), (e: HttpError) => e.code === 'discount_no_items');
  await assert.rejects(preview(null, { customer: async () => { throw new HttpError(401, 'unauthenticated'); } }), (e: HttpError) => e.status === 401);
});

test('checkout sends the code, and a changed code starts a new payment instead of reusing the old one', async () => {
  let sent: Record<string, unknown> = {};
  const cart = { submit: async () => ({ requestKey: ID, locale: 'th' as const, items: [] }), bind: () => {} };
  const fetcher = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return Response.json({ orderId: ID, url: 'https://checkout.stripe.com/x' }); }) as unknown as typeof fetch;
  await runCheckout(cart, 'th', { country: 'TH', method: 'ems_local', discount: { code: 'SAVE10', percent: 10 } }, fetcher);
  assert.equal(sent.discountCode, 'SAVE10');
  await runCheckout(cart, 'th', { country: 'TH', method: 'ems_local' }, fetcher);
  assert.equal('discountCode' in sent, false);
  const state = addCartItem(emptyCart(), { productId: 'saxophone-end-plug', variant: 'plain', quantity: 1 });
  const plain = await submitCart(state, 'th', undefined, { country: 'TH', method: 'ems_local' });
  const again = await submitCart(plain.state, 'th', undefined, { country: 'TH', method: 'ems_local' });
  const cheaper = await submitCart(plain.state, 'th', undefined, { country: 'TH', method: 'ems_local', discount: { code: 'SAVE10', percent: 10 } });
  assert.equal(again.request.requestKey, plain.request.requestKey);
  assert.notEqual(cheaper.request.requestKey, plain.request.requestKey);
});

function admin(over = {}) {
  const calls: unknown[][] = [];
  const handlers = createDiscountHandlers({ authorize: async () => 'boss', list: async () => [], save: async (...a: unknown[]) => { calls.push(['save', ...a]); return ID; }, remove: async (...a: unknown[]) => { calls.push(['remove', ...a]); }, ...over } as never);
  return { handlers, calls };
}
const send = (method: string, body: unknown, origin = 'https://s.test') => new Request('https://s.test/api/admin/discounts', { method, headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
test('only the admin manages codes; duplicates and used codes are explained', async () => {
  const denied = admin({ authorize: async () => { throw new HttpError(403, 'forbidden'); } });
  assert.equal((await denied.handlers.save(send('PUT', form))).status, 403);
  assert.equal((await denied.handlers.list(new Request('https://s.test'))).status, 403);
  const { handlers, calls } = admin();
  assert.equal((await handlers.save(send('PUT', { ...form, percent: 500 }))).status, 400);
  assert.equal((await handlers.save(send('PUT', form, 'https://evil.test'))).status, 403);
  assert.equal((await handlers.save(send('PUT', { id: ID, ...form }))).status, 200);
  assert.equal((calls[0][1] as { id: string }).id, ID);
  assert.equal((await handlers.remove(send('DELETE', { id: ID }))).status, 200);
  const clash = admin({ save: async () => { throw new SupabaseRequestError(409, '23505'); }, remove: async () => { throw new SupabaseRequestError(409, '23503'); } });
  assert.equal((await (await clash.handlers.save(send('PUT', form))).json()).error, 'discount_code_exists');
  assert.equal((await (await clash.handlers.remove(send('DELETE', { id: ID }))).json()).error, 'discount_code_used');
});

test('an email with a code shows it and carries it into every shop link', () => {
  const design = { theme: 'sale', preheader: '', blocks: [{ type: 'hero', image: '', alt: '', title: 'Hi', text: '', label: 'Shop', link: '/product' }, { type: 'offer', title: '10% off', text: '', label: '', link: '', code: 'SAVE10' }, { type: 'button', label: 'Out', link: 'https://example.test/x' }] };
  const clean = validateDesign(design) as Design;
  const { html, text } = renderDesign({ design: clean, locale: 'th', origin: 'https://s.test', products: [], unsubscribeUrl: 'https://s.test/u?token=1' });
  assert.match(html, />SAVE10</);
  assert.match(html, /https:\/\/s\.test\/th\/product\?discount=SAVE10"/);
  assert.match(html, /href="https:\/\/example\.test\/x"/);
  assert.match(html, /u\?token=1"/);
  assert.match(text, /SAVE10/);
  assert.equal(validateDesign({ ...design, blocks: [{ type: 'offer', title: 'x', text: '', label: '', link: '', code: 'bad code' }] }), null);
  assert.equal((validateDesign({ ...design, blocks: [{ type: 'offer', title: 'x', text: '', label: '', link: '' }] })!.blocks[0] as { code: string }).code, '', 'drafts saved before codes existed still open');
});

test('pages, menu and cart are wired up', () => {
  for (const file of ['src/pages/admin/discounts.astro', 'src/pages/th/admin/discounts.astro', 'src/pages/api/admin/discounts.ts', 'src/pages/api/discount.ts', 'src/components/account/DiscountManager.svelte']) assert.ok(existsSync(file), file);
  assert.match(read('src/layouts/AdminLayout.astro'), /key: 'discounts'/);
  assert.match(read('src/components/Navbar.svelte'), /<CartDiscount /);
});
