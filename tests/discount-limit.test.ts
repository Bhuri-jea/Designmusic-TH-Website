// A code with a limit has one open payment per member. Starting another one closes the older page first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeOtherDiscountPayments } from '../src/lib/server/open-discounts.ts';
import { payBill } from '../src/lib/server/repair-bills.ts';
import { HttpError } from '../src/lib/server/http.ts';
import { SupabaseRequestError } from '../src/lib/server/supabase.ts';
import { discountCopy } from '../src/i18n/discount.ts';

const MEMBER = '33333333-3333-4333-8333-333333333333', ORDER = '44444444-4444-4444-8444-444444444444', BILL = '55555555-5555-4555-8555-555555555555', KEY = '66666666-6666-4666-8666-666666666666';
type Use = { kind: 'order' | 'bill'; id: string; sessionId: string | null };
function world(uses: Use[], session: Record<string, unknown> = {}) {
  let open = [...uses];
  const calls: { name: string; args: any }[] = [], expired: string[] = [];
  const order = { id: ORDER, customerId: MEMBER, currency: 'thb', amountTotal: 23000, checkoutSessionId: 'cs_order', checkoutParameters: {}, status: 'pending' };
  const sessions: Record<string, any> = {
    cs_order: { id: 'cs_order', object: 'checkout.session', mode: 'payment', livemode: false, currency: 'thb', amount_total: 23000, status: 'open', payment_status: 'unpaid', payment_intent: null, client_reference_id: ORDER, metadata: { order_id: ORDER, customer_id: MEMBER }, ...session },
    cs_bill: { id: 'cs_bill', object: 'checkout.session', livemode: false, status: 'open', payment_status: 'unpaid', payment_intent: null, metadata: { repair_bill_id: BILL }, ...session },
  };
  const hooks: { expire?: (id: string) => void } = {};
  const deps = {
    live: false, now: () => 1_800_000_000_000,
    rpc: async (name: string, args: any) => {
      calls.push({ name, args });
      if (name === 'open_discount_payments') return [...open];
      if (name === 'order_record') return order;
      if (name === 'apply_stripe_event') open = open.filter(use => use.id !== args.p_order_id);
      if (name === 'release_unstarted_order') open = open.filter(use => use.id !== args.p_order_id);
      if (name === 'release_repair_discount') open = open.filter(use => use.id !== args.p_id);
      return {};
    },
    sessions: {
      retrieve: async (id: string) => ({ ...sessions[id] }),
      expire: async (id: string) => { hooks.expire?.(id); if (sessions[id].status !== 'open') throw Error('not open'); sessions[id].status = 'expired'; expired.push(id); return { ...sessions[id] }; },
    },
  };
  const names = () => calls.map(call => call.name);
  return { deps: deps as any, calls, names, expired, sessions, hooks, find: (name: string) => calls.find(call => call.name === name)?.args };
}
const start = (w: ReturnType<typeof world>) => closeOtherDiscountPayments({ code: 'SAVE10', customerId: MEMBER, requestKey: KEY }, w.deps);
const inUse = (error: HttpError) => error.status === 409 && error.code === 'discount_in_use';

test('nothing else open: Stripe is not asked anything', async () => {
  const w = world([]);
  await start(w);
  assert.deepEqual(w.names(), ['open_discount_payments']);
  assert.deepEqual(w.find('open_discount_payments'), { p_code: 'SAVE10', p_customer_id: MEMBER, p_request_key: KEY, p_bill_id: null });
});
test('an older unpaid shop payment is closed at Stripe and recorded as expired', async () => {
  const w = world([{ kind: 'order', id: ORDER, sessionId: 'cs_order' }]);
  await start(w);
  assert.deepEqual(w.expired, ['cs_order']);
  assert.equal(w.find('apply_stripe_event').p_event_type, 'checkout.session.expired');
});
test('an older unpaid repair payment is closed and its code is taken off the bill', async () => {
  const w = world([{ kind: 'bill', id: BILL, sessionId: 'cs_bill' }]);
  await start(w);
  assert.deepEqual(w.expired, ['cs_bill']);
  assert.deepEqual(w.find('release_repair_discount'), { p_id: BILL, p_session_id: 'cs_bill' });
});
test('a payment page that never opened is released without asking Stripe', async () => {
  const w = world([{ kind: 'order', id: ORDER, sessionId: null }, { kind: 'bill', id: BILL, sessionId: null }]);
  await start(w);
  assert.deepEqual(w.expired, []);
  assert.deepEqual(w.find('release_unstarted_order'), { p_order_id: ORDER });
  assert.deepEqual(w.find('release_repair_discount'), { p_id: BILL, p_session_id: null });
});
test('money already received or on its way keeps the code taken', async () => {
  for (const session of [{ status: 'complete', payment_status: 'paid', payment_intent: { status: 'succeeded' } }, { status: 'complete', payment_status: 'unpaid', payment_intent: { status: 'processing' } }])
    for (const use of [{ kind: 'order', id: ORDER, sessionId: 'cs_order' }, { kind: 'bill', id: BILL, sessionId: 'cs_bill' }] as Use[]) {
      const w = world([use], session);
      await assert.rejects(start(w), inUse);
      assert.equal(w.names().some(name => /apply_stripe_event|release/.test(name)), false);
    }
});
test('paying in the same second as the older page is being closed counts as paid', async () => {
  const w = world([{ kind: 'order', id: ORDER, sessionId: 'cs_order' }]);
  w.hooks.expire = id => Object.assign(w.sessions[id], { status: 'complete', payment_status: 'paid' });
  await assert.rejects(start(w), inUse);
});
test('a transfer that failed frees the code', async () => {
  const w = world([{ kind: 'order', id: ORDER, sessionId: 'cs_order' }], { status: 'complete', payment_intent: { status: 'requires_payment_method' } });
  await start(w);
  assert.equal(w.find('apply_stripe_event').p_event_type, 'checkout.session.async_payment_failed');
});
test('a payment that cannot be closed stops the new one instead of allowing both', async () => {
  const w = world([{ kind: 'order', id: ORDER, sessionId: null }]);
  const rpc = w.deps.rpc;
  w.deps.rpc = async (name: string, args: any) => name === 'release_unstarted_order' ? {} : rpc(name, args);
  await assert.rejects(start(w), inUse);
});
test('a session that belongs to something else is never closed', async () => {
  const w = world([{ kind: 'bill', id: BILL, sessionId: 'cs_bill' }], { metadata: { repair_bill_id: 'other' } });
  await assert.rejects(start(w));
  assert.deepEqual(w.expired, []);
});

test('paying a repair bill with a code closes the member\'s other payment first; without a code nothing is touched', async () => {
  const bill = { id: BILL, number: 1, token: 'a'.repeat(32), customerName: 'A', customerEmail: null, locale: 'th', currency: 'thb', items: [{ description: 'x', unitAmount: 50000, quantity: 1 }], note: '', dueAt: null, allowCode: true, status: 'open', subtotal: 50000, discountCode: null, sessionId: null, attempt: 0 };
  const steps: string[] = [];
  const make = (begin?: () => void) => ({
    env: (n: string) => ({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', APP_ORIGIN: 'https://s.test' } as Record<string, string>)[n], now: () => 1_800_000_000_000, customer: async () => ({ id: MEMBER }), rates: async () => ({}),
    rpc: async (name: string, args: any) => {
      steps.push(name);
      if (name === 'repair_bill_by_token') return bill;
      if (name === 'check_repair_discount') return { state: 'ok', code: 'SAVE10', percent: 10, forRepair: true };
      if (name === 'open_discount_payments') { assert.deepEqual(args, { p_code: 'SAVE10', p_customer_id: MEMBER, p_request_key: null, p_bill_id: BILL }); return []; }
      if (name === 'begin_repair_payment') { begin?.(); return { ...bill, attempt: 1 }; }
      return true;
    },
    stripe: () => ({ create: async (p: any) => ({ id: 'cs', status: 'open', url: 'https://checkout.stripe.com/x', currency: 'thb', expires_at: p.expires_at, amount_total: p.line_items[0].price_data.unit_amount }), retrieve: async () => { throw Error(); }, expire: async () => { throw Error(); } }),
  }) as any;
  await payBill(bill.token, 'SAVE10', make(), MEMBER);
  assert.ok(steps.indexOf('open_discount_payments') > 0 && steps.indexOf('open_discount_payments') < steps.indexOf('begin_repair_payment'));
  steps.length = 0;
  await payBill(bill.token, undefined, make());
  assert.equal(steps.includes('open_discount_payments'), false);
  await assert.rejects(payBill(bill.token, 'SAVE10', make(() => { throw new SupabaseRequestError(502, 'DC002'); }), MEMBER), inUse);
});
test('the reason is explained in every language', () => {
  for (const words of Object.values(discountCopy)) assert.ok((words as Record<string, string>).discount_in_use);
});
