import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { billPath, toMinor, validateBill, type Bill } from '../src/lib/repair-bill.ts';
import { createBillHandlers, handlePublicBill, payBill, previewBillCode, reconcileRepairBills, syncBillRefund, viewBill } from '../src/lib/server/repair-bills.ts';
import { notification } from '../src/lib/server/notifications.ts';
import { HttpError } from '../src/lib/server/http.ts';
import { SupabaseRequestError } from '../src/lib/server/supabase.ts';
import { isPrivateRoute } from '../src/lib/seo.ts';

const NOW = Date.parse('2026-12-23T03:00:00Z'), TOKEN = 'a'.repeat(32), ID = '11111111-1111-4111-8111-111111111111', MEMBER = '33333333-3333-4333-8333-333333333333';
const form = { customerName: 'คุณเอ', customerEmail: 'a@example.test', locale: 'th', currency: 'thb', items: [{ description: 'เปลี่ยนนวม', unitAmount: 50000, quantity: 2 }], note: '', dueOn: null, allowCode: true };

test('typed prices become exact amounts', () => {
  assert.equal(toMinor('1,250.50', 'thb'), 125050);
  assert.equal(toMinor('19.99', 'usd'), 1999);
  assert.equal(toMinor('3500', 'jpy'), 3500);
  for (const [value, currency] of [['35.5', 'jpy'], ['1.999', 'thb'], ['-5', 'thb'], ['abc', 'thb'], ['', 'thb'], ['1e5', 'thb']] as const) assert.equal(toMinor(value, currency), null, value);
});
test('a bill needs a name, real items, a payable total and a due date still ahead', () => {
  assert.equal(validateBill(form, NOW)?.customerName, 'คุณเอ');
  assert.equal(validateBill({ ...form, customerEmail: '' }, NOW)?.customerEmail, null);
  assert.equal(validateBill({ ...form, dueOn: '2026-12-23' }, NOW)?.dueAt, '2026-12-23T16:59:59.000Z');
  for (const over of [{ customerName: ' ' }, { customerEmail: 'nope' }, { locale: 'fr' }, { currency: 'eur' }, { items: [] }, { items: [{ description: 'x', unitAmount: 0, quantity: 1 }] }, { items: [{ description: 'x', unitAmount: 500, quantity: 1 }] },
    { items: [{ description: '', unitAmount: 50000, quantity: 1 }] }, { items: [{ description: 'x', unitAmount: 99.5, quantity: 1000 }] }, { dueOn: '2026-12-22' }, { allowCode: 'yes' }, { extra: 1 }]) assert.equal(validateBill({ ...form, ...over }, NOW), null, JSON.stringify(over));
});

function shop(over: Partial<Bill> = {}) {
  let bill: Bill = { id: ID, number: 12, token: TOKEN, customerName: 'A', customerEmail: 'a@example.test', locale: 'th', currency: 'thb', items: form.items, note: '', dueAt: null, allowCode: true, status: 'open', subtotal: 100000,
    discountCode: null, discountPercent: null, discountAmount: 0, total: 100000, attempt: 0, sessionId: null, paymentIntentId: null, paidAt: null, paidAmount: null, refundedAmount: 0, needsReview: false, emailedAt: null, createdAt: '', ...over };
  const sessions = new Map<string, any>(), created: any[] = [], expired: string[] = [], calls: string[] = [], sent: Record<string, any> = {};
  const hooks: { attach?: () => void; code?: unknown } = {};
  const deps = {
    env: (n: string) => ({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', APP_ORIGIN: 'https://s.test' } as Record<string, string>)[n], now: () => NOW,
    customer: async () => ({ id: MEMBER }),
    rates: async () => ({ usdThb: 36, jpyThb: 0.24, date: '2026-12-22', source: 'Frankfurter' as const }),
    rpc: async (name: string, a: any) => {
      calls.push(name); sent[name] = a;
      if (name === 'repair_bill_by_token') return a.p_token === TOKEN ? { ...bill } : null;
      if (name === 'check_repair_discount') return hooks.code ?? { state: 'ok', code: String(a.p_code), percent: 10, maxOffBaht: null, forRepair: true, forProducts: false };
      if (name === 'begin_repair_payment') { if (bill.sessionId !== a.p_previous_session) throw new SupabaseRequestError(502, '40001'); bill = { ...bill, attempt: bill.attempt + 1, sessionId: null, discountCode: a.p_code, discountPercent: a.p_percent, discountAmount: a.p_discount, total: bill.subtotal - a.p_discount }; return { ...bill }; }
      if (name === 'attach_repair_session') { hooks.attach?.(); if (bill.attempt !== a.p_attempt) throw new SupabaseRequestError(502, '40001'); bill = { ...bill, sessionId: a.p_session_id }; return true; }
      if (name === 'apply_repair_payment') { bill = { ...bill, status: 'paid', paidAmount: a.p_amount, paidAt: '2026-12-23', paymentIntentId: a.p_payment_intent }; return { ...bill }; }
      if (name === 'admin_cancel_repair_bill') { bill = { ...bill, status: 'canceled' }; return { ...bill }; }
      return { ...bill };
    },
    stripe: () => ({
      create: async (params: any, options: any) => { const id = 'cs_' + (created.length + 1); created.push({ params, options }); const s = { id, status: 'open', payment_status: 'unpaid', amount_total: params.line_items.reduce((n: number, l: any) => n + l.quantity * l.price_data.unit_amount, 0), currency: params.line_items[0].price_data.currency, url: 'https://checkout.stripe.com/' + id, expires_at: params.expires_at, metadata: params.metadata, livemode: false, payment_intent: null, created: 1 }; sessions.set(id, s); return s; },
      retrieve: async (id: string) => sessions.get(id),
      expire: async (id: string) => { const s = sessions.get(id); if (s.status !== 'open') throw Error('not open'); s.status = 'expired'; expired.push(id); return s; },
    }),
  };
  return { deps: deps as any, sessions, created, expired, calls, sent, hooks, bill: () => bill, set: (v: Partial<Bill>) => { bill = { ...bill, ...v }; } };
}

test('paying opens Stripe for the exact bill, with PromptPay on baht bills only', async () => {
  const s = shop();
  assert.deepEqual(await payBill(TOKEN, undefined, s.deps), { url: 'https://checkout.stripe.com/cs_1' });
  const p = s.created[0].params;
  assert.deepEqual(p.payment_method_types, ['card', 'promptpay']);
  assert.equal(p.line_items[0].price_data.unit_amount, 50000);
  assert.equal(p.metadata.repair_bill_id, ID);
  assert.equal(p.success_url, `https://s.test/th/pay/${TOKEN}?done=1`);
  const usd = shop({ currency: 'usd', locale: 'en' });
  await payBill(TOKEN, undefined, usd.deps);
  assert.deepEqual(usd.created[0].params.payment_method_types, ['card']);
});
test('one bill never has two open payment pages', async () => {
  const s = shop();
  await payBill(TOKEN, undefined, s.deps);
  assert.deepEqual(await payBill(TOKEN, undefined, s.deps), { url: 'https://checkout.stripe.com/cs_1' }, 'pressing pay again reuses the page');
  assert.equal(s.created.length, 1);
  await payBill(TOKEN, 'fix10', s.deps, MEMBER);
  assert.deepEqual(s.expired, ['cs_1'], 'a new price closes the old page first');
  assert.equal(s.created[1].params.line_items[0].price_data.unit_amount, 45000);
  assert.notEqual(s.created[1].options.idempotencyKey, s.created[0].options.idempotencyKey);
});
test('two tabs at the same moment: the slower page is closed, not left open', async () => {
  const s = shop();
  s.hooks.attach = () => s.set({ attempt: 99 });
  await assert.rejects(payBill(TOKEN, undefined, s.deps), (e: HttpError) => e.code === 'bill_busy');
  assert.deepEqual(s.expired, ['cs_1']);
});
test('a payment Stripe already has is found even without its message, and is not asked for twice', async () => {
  const s = shop();
  await payBill(TOKEN, undefined, s.deps);
  Object.assign(s.sessions.get('cs_1'), { status: 'complete', payment_status: 'paid', payment_intent: { id: 'pi_1', status: 'succeeded' } });
  assert.deepEqual(await payBill(TOKEN, undefined, s.deps), { paid: true });
  assert.equal((await viewBill(TOKEN, s.deps)).status, 'paid');
  assert.equal(s.bill().paymentIntentId, 'pi_1');
});
test('a transfer still being confirmed blocks a second payment; a failed one may be tried again', async () => {
  const s = shop();
  await payBill(TOKEN, undefined, s.deps);
  Object.assign(s.sessions.get('cs_1'), { status: 'complete', payment_intent: { id: 'pi_1', status: 'processing' } });
  await assert.rejects(payBill(TOKEN, undefined, s.deps), (e: HttpError) => e.code === 'bill_processing');
  s.sessions.get('cs_1').payment_intent.status = 'requires_payment_method';
  assert.deepEqual(await payBill(TOKEN, undefined, s.deps), { url: 'https://checkout.stripe.com/cs_2' });
});
test('cancelled, late and unknown bills cannot be paid, and codes follow the bill settings', async () => {
  const code = (c: string) => (e: HttpError) => e.code === c;
  await assert.rejects(payBill(TOKEN, undefined, shop({ status: 'canceled' }).deps), code('bill_canceled'));
  await assert.rejects(payBill(TOKEN, undefined, shop({ dueAt: '2026-12-01T00:00:00Z' }).deps), code('bill_past_due'));
  await assert.rejects(payBill('b'.repeat(32), undefined, shop().deps), code('bill_not_found'));
  await assert.rejects(payBill('../x', undefined, shop().deps), code('bill_not_found'));
  await assert.rejects(payBill(TOKEN, 'FIX10', shop({ allowCode: false }).deps, MEMBER), code('discount_not_found'));
  const s = shop();
  assert.deepEqual(await previewBillCode(TOKEN, 'fix10', s.deps, MEMBER), { code: 'FIX10', percent: 10, amountOff: 10000, total: 90000, maxOff: null });
  s.hooks.code = { state: 'ok', code: 'SHOP', percent: 10, forRepair: false, forProducts: true };
  await assert.rejects(previewBillCode(TOKEN, 'SHOP', s.deps, MEMBER), code('discount_no_items'));
  s.hooks.code = { state: 'ok', code: 'MAX', percent: 50, forRepair: true, maxOffBaht: 100 };
  assert.equal((await previewBillCode(TOKEN, 'MAX', s.deps, MEMBER)).amountOff, 10000);
  const tiny = shop({ subtotal: 1000, items: [{ description: 'x', unitAmount: 1000, quantity: 1 }] });
  await assert.rejects(previewBillCode(TOKEN, 'FIX10', tiny.deps, MEMBER), code('bill_total_too_small'));
});
const publicPost = (body: unknown) => new Request('https://s.test/api/pay', { method: 'POST', headers: { origin: 'https://s.test', 'content-type': 'application/json' }, body: JSON.stringify(body) });
test('a code on a repair bill needs a signed-in member, while paying without a code does not', async () => {
  const s = shop();
  s.deps.customer = async () => { throw new HttpError(401, 'unauthenticated'); };
  for (const action of ['check', 'pay']) assert.equal((await handlePublicBill(publicPost({ action, token: TOKEN, code: 'FIX10' }), s.deps)).status, 401, action);
  assert.equal(s.calls.includes('check_repair_discount'), false, 'a guest cannot even find out whether a code exists');
  assert.equal(s.created.length, 0);
  assert.equal((await handlePublicBill(publicPost({ action: 'pay', token: TOKEN }), s.deps)).status, 200);
  assert.equal('p_customer_id' in s.sent.begin_repair_payment, false);
  await assert.rejects(payBill(TOKEN, 'FIX10', s.deps), (e: HttpError) => e.status === 401);
});
test('the member who uses a code on a repair bill is recorded with it', async () => {
  const s = shop();
  assert.equal((await handlePublicBill(publicPost({ action: 'check', token: TOKEN, code: 'FIX10' }), s.deps)).status, 200);
  assert.equal(s.sent.check_repair_discount.p_customer_id, MEMBER);
  assert.equal((await handlePublicBill(publicPost({ action: 'pay', token: TOKEN, code: 'FIX10' }), s.deps)).status, 200);
  assert.equal(s.sent.begin_repair_payment.p_customer_id, MEMBER);
});
test('the public page never exposes the email, the internal id or Stripe ids', async () => {
  const s = shop();
  const response = await handlePublicBill(new Request('https://s.test/api/pay?token=' + TOKEN), s.deps);
  assert.doesNotMatch(await response.text(), /example\.test|11111111-1111|cs_|sessionId/);
  const evil = await handlePublicBill(new Request('https://s.test/api/pay', { method: 'POST', headers: { origin: 'https://evil.test', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'pay', token: TOKEN }) }), s.deps);
  assert.equal(evil.status, 403);
  assert.ok(isPrivateRoute('/pay/x'));
});

const send = (method: string, body: unknown) => new Request('https://s.test/api/admin/repair-bills', { method, headers: { origin: 'https://s.test', 'content-type': 'application/json' }, body: JSON.stringify(body) });
const admin = (s: ReturnType<typeof shop>, over = {}) => createBillHandlers({ ...s.deps, authorize: async () => 'boss', token: () => TOKEN, flush: async () => {}, ...over });
test('only the admin makes, emails and cancels bills', async () => {
  const s = shop();
  const denied = admin(s, { authorize: async () => { throw new HttpError(403, 'forbidden'); } });
  for (const r of [await denied.create(send('PUT', form)), await denied.act(send('POST', { action: 'cancel', token: TOKEN })), await denied.list(new Request('https://s.test'))]) assert.equal(r.status, 403);
  assert.equal(s.calls.length, 0);
  assert.equal((await admin(s).create(send('PUT', { ...form, items: [] }))).status, 400);
  assert.equal((await admin(s).create(send('PUT', form))).status, 201);
  assert.equal((await admin(s).act(send('POST', { action: 'email', token: TOKEN }))).status, 200);
  assert.ok(s.calls.includes('queue_repair_bill_email'));
  assert.equal((await admin(shop({ customerEmail: null })).act(send('POST', { action: 'email', token: TOKEN }))).status, 409);
});
test('cancelling closes the open payment page first, and a paid bill cannot be cancelled', async () => {
  const s = shop();
  await payBill(TOKEN, undefined, s.deps);
  assert.equal((await admin(s).act(send('POST', { action: 'cancel', token: TOKEN }))).status, 200);
  assert.deepEqual(s.expired, ['cs_1']);
  const paid = shop();
  await payBill(TOKEN, undefined, paid.deps);
  Object.assign(paid.sessions.get('cs_1'), { status: 'complete', payment_status: 'paid', payment_intent: 'pi_1' });
  const r = await admin(paid).act(send('POST', { action: 'cancel', token: TOKEN }));
  assert.equal((await r.json()).error, 'bill_already_paid');
});
test('the scheduler finds missed payments, and Stripe refunds appear on the bill', async () => {
  const s = shop();
  await payBill(TOKEN, undefined, s.deps);
  Object.assign(s.sessions.get('cs_1'), { status: 'complete', payment_status: 'paid', payment_intent: 'pi_1' });
  assert.deepEqual(await reconcileRepairBills(s.deps, async () => [{ token: TOKEN }]), { checked: 1, errors: 0 });
  assert.equal(s.bill().status, 'paid');
  let recorded: any = null;
  const stripe = { refunds: { list: async () => ({ data: [{ id: 're_1', status: 'succeeded', amount: 300, created: 1798000000 }, { id: 're_2', status: 'failed', amount: 999, created: 1798000001 }] }) } } as never;
  assert.equal(await syncBillRefund('pi_1', stripe, { rpc: (async (_n: string, a: any) => { recorded = a; }) as never, select: (async () => [{ id: ID }]) as never }), true);
  assert.deepEqual(recorded, { p_id: ID, p_refunds: [{ id: 're_1', amount: 300, createdAt: new Date(1798000000000).toISOString() }] });
  assert.equal(await syncBillRefund('pi_other', stripe, { rpc: (async () => {}) as never, select: (async () => []) as never }), false);
});
test('bill emails carry the private link, escape the text and reach the right person', () => {
  const env = (n: string) => ({ EMAIL_FROM: 'shop@example.test', SELLER_EMAIL: 'owner@example.test', APP_ORIGIN: 'https://s.test' } as Record<string, string>)[n];
  const payload = { ...shop().bill(), items: [{ description: '<b>Pads</b>', unitAmount: 50000, quantity: 2 }], note: 'Hi <i>', recipient: 'a@example.test' };
  const mail = notification('repair_bill_buyer', payload as never, env);
  assert.equal(mail.to, 'a@example.test');
  assert.match(mail.html, new RegExp(`https://s\\.test/th/pay/${TOKEN}`));
  assert.match(mail.html, /&lt;b&gt;Pads/);
  assert.match(mail.html, /฿1,000\.00/);
  assert.doesNotMatch(mail.html, /<i>|<b>Pads/);
  assert.match(mail.subject, /R-00012/);
  const seller = notification('repair_bill_paid_seller', payload as never, env);
  assert.equal(seller.to, 'owner@example.test');
  assert.doesNotMatch(seller.html, new RegExp(TOKEN));
});
test('pages, menu and routes exist', () => {
  assert.equal(billPath(TOKEN, 'en'), '/pay/' + TOKEN);
  for (const file of ['src/pages/pay/[token].astro', 'src/pages/[lang]/pay/[token].astro', 'src/pages/admin/repair-bills.astro', 'src/pages/th/admin/repair-bills.astro', 'src/components/account/RepairBillManager.svelte', 'src/components/account/PayRepairBill.svelte']) assert.ok(existsSync(file), file);
  assert.match(readFileSync('src/layouts/AdminLayout.astro', 'utf8'), /key: 'repair-bills'/);
});
