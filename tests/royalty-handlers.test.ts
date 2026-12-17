import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoyaltyHandlers, loadUnsettledOrders } from '../src/lib/server/royalty.ts';
import { SHARE_RULE_DEFAULTS, DEFAULT_PAYEE_ID, calculateRoyalty } from '../src/lib/royalty.ts';
import { HttpError } from '../src/lib/server/http.ts';
import { SupabaseRequestError } from '../src/lib/server/supabase.ts';

const P = DEFAULT_PAYEE_ID, P2 = '33333333-3333-4333-8333-333333333333';
const ID1 = '11111111-1111-4111-8111-111111111111', ID2 = '22222222-2222-4222-8222-222222222222';
const order = (id: string, extra: Record<string, unknown> = {}) => ({
  id, currency: 'usd', amountTotal: 3000, shippingAmount: 500, paymentIntentId: 'pi_' + id.slice(0, 4), paidAt: '2030-01-01T00:00:00Z',
  cancellationStatus: 'none', hasRefund: false, items: [{ productId: 'shakuhachi', quantity: 1, lineTotal: 2500 }], ...extra,
});
function setup(overrides: Record<string, unknown> = {}, orders = [order(ID1)]) {
  const good = { currency: 'thb', amount: 105_000, fee: 3_000, chargeAmount: 3_000, chargeCurrency: 'usd', refunded: 0, disputed: false };
  const calls: Record<string, unknown[][]> = { balance: [], record: [], saveRule: [], deleteRule: [], orders: [], savePayee: [], deletePayee: [] };
  const deps = {
    authorize: async () => 'admin-subject',
    rules: async () => SHARE_RULE_DEFAULTS,
    payees: async () => [{ id: P, name: 'ภูรี', active: true }],
    savePayee: async (...a: unknown[]) => { calls.savePayee.push(a); },
    deletePayee: async (...a: unknown[]) => { calls.deletePayee.push(a); },
    saveRule: async (...a: unknown[]) => { calls.saveRule.push(a); },
    deleteRule: async (...a: unknown[]) => { calls.deleteRule.push(a); },
    orders: async (...a: unknown[]) => { calls.orders.push(a); return orders; },
    balance: async (...a: unknown[]) => { calls.balance.push(a); return good; },
    record: async (...a: unknown[]) => { calls.record.push(a); return 'settlement-1'; },
    ...overrides,
  } as Parameters<typeof createRoyaltyHandlers>[0];
  return { handlers: createRoyaltyHandlers(deps), calls };
}
const get = (path = `?payee=${P}`) => new Request('https://shop.test/api/admin/royalty' + path);
const send = (method: string, body: unknown, path = 'royalty') => new Request('https://shop.test/api/admin/' + path, {
  method, headers: { origin: 'https://shop.test', 'content-type': 'application/json' }, body: JSON.stringify(body),
});

test('unauthorized requests do nothing', async () => {
  const { handlers, calls } = setup({ authorize: async () => { throw new HttpError(401, 'unauthorized'); } });
  assert.equal((await handlers.report(get())).status, 401);
  assert.equal(calls.orders.length + calls.balance.length, 0);
});

test('report computes from Stripe figures and totals only ready rows', async () => {
  const { handlers } = setup();
  const body = await (await handlers.report(get())).json();
  const expected = calculateRoyalty({ grossThbMinor: 105_000, feeThbMinor: 3_000, orderTotalMinor: 3_000, shippingMinor: 500,
    lines: [{ productId: 'shakuhachi', quantity: 1, lineTotalMinor: 2_500 }], rules: SHARE_RULE_DEFAULTS });
  assert.equal(body.rows.length, 1);
  assert.deepEqual([body.rows[0].status, body.rows[0].grossThbMinor, body.rows[0].feeThbMinor, body.rows[0].shippingThbMinor, body.rows[0].baseMinor],
    ['ready', 105_000, 3_000, 17_500, 84_500]);
  assert.equal(body.rows[0].royaltyMinor, expected.totalMinor);
  assert.equal(body.totalMinor, expected.totalMinor);
});

test('refunded or cancelled orders need a manual check and are not totalled', async () => {
  const { handlers, calls } = setup({}, [order(ID1, { hasRefund: true }), order(ID2, { cancellationStatus: 'requested' })]);
  const body = await (await handlers.report(get())).json();
  assert.deepEqual(body.rows.map((r: { status: string }) => r.status), ['manual_check', 'manual_check']);
  assert.equal(body.totalMinor, 0);
  assert.equal(calls.balance.length, 0);
});

test('missing, non-baht or failing Stripe data marks only that order pending_data', async () => {
  for (const balance of [async () => null, async () => ({ currency: 'usd', amount: 3000, fee: 100, chargeAmount: 3_000, chargeCurrency: 'usd', refunded: 0, disputed: false }), async () => { throw new Error('stripe down'); }]) {
    const { handlers } = setup({ balance: async (pi: string) => pi === 'pi_1111' ? balance() : { currency: 'thb', amount: 105_000, fee: 3_000, chargeAmount: 3_000, chargeCurrency: 'usd', refunded: 0, disputed: false } },
      [order(ID1), order(ID2)]);
    const body = await (await handlers.report(get())).json();
    assert.deepEqual(body.rows.map((r: { status: string }) => r.status), ['pending_data', 'ready']);
    assert.equal(body.totalMinor, body.rows[1].royaltyMinor);
  }
});

test('orders without a royalty product are left out and never hit Stripe', async () => {
  const { handlers, calls } = setup({}, [order(ID1, { items: [{ productId: 'endplug', quantity: 1, lineTotal: 2500 }] })]);
  const body = await (await handlers.report(get())).json();
  assert.equal(body.rows.length, 0);
  assert.equal(calls.balance.length, 0);
});

test('settle records server-computed amounts and a rules snapshot, ignoring client numbers', async () => {
  const { handlers, calls } = setup();
  const report = await (await handlers.report(get())).json();
  const res = await handlers.settle(send('POST', { payeeId: P, orderIds: [ID1], note: 'Dec', expectedTotalMinor: report.rows[0].royaltyMinor }));
  assert.equal(res.status, 200);
  const [payee, orders, note, actor] = calls.record[0] as [string, { orderId: string; royaltyMinor: number; rules: unknown }[], string, string];
  assert.equal(orders[0].royaltyMinor, report.rows[0].royaltyMinor);
  assert.deepEqual([payee, orders[0].orderId, note, actor], [P, ID1, 'Dec', 'admin-subject']);
  assert.deepEqual(orders[0].rules, SHARE_RULE_DEFAULTS);
  const forged = await handlers.settle(send('POST', { payeeId: P, orderIds: [ID1], expectedTotalMinor: report.rows[0].royaltyMinor, royaltyMinor: 999_999 }));
  assert.equal(forged.status, 400);
  assert.equal(calls.record.length, 1);
});

test('settle refuses orders that are not ready or unknown', async () => {
  const { handlers, calls } = setup({}, [order(ID1, { hasRefund: true })]);
  for (const ids of [[ID1], [ID2]]) {
    const res = await handlers.settle(send('POST', { payeeId: P, orderIds: ids, expectedTotalMinor: 0 }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'order_not_ready');
  }
  assert.equal(calls.record.length, 0);
});

test('settle maps an already-settled order to 409', async () => {
  const { handlers } = setup({ record: async () => { throw new SupabaseRequestError(409, '23505'); } });
  const total = (await (await handlers.report(get())).json()).totalMinor;
  const res = await handlers.settle(send('POST', { payeeId: P, orderIds: [ID1], expectedTotalMinor: total }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'already_settled');
});

test('rule save validates before writing; delete needs a payee and a slug', async () => {
  const { handlers, calls } = setup();
  const rule = { payeeId: P, productId: 'shakuhachi', active: true, formula: 'max(0, (share - 1500 * qty) * 13 / 30) + 400 * qty' };
  assert.equal((await handlers.ruleSave(send('PUT', { ...rule, formula: 'share +' }, 'royalty-rules'))).status, 400);
  assert.equal((await handlers.ruleSave(send('PUT', { ...rule, payeeId: 'x' }, 'royalty-rules'))).status, 400);
  assert.equal(calls.saveRule.length, 0);
  assert.equal((await handlers.ruleSave(send('PUT', rule, 'royalty-rules'))).status, 200);
  assert.deepEqual(calls.saveRule[0], [rule, 'admin-subject']);
  assert.equal((await handlers.ruleDelete(send('DELETE', { payeeId: P, productId: 'Bad Slug' }, 'royalty-rules'))).status, 400);
  assert.equal((await handlers.ruleDelete(send('DELETE', { productId: 'old-product' }, 'royalty-rules'))).status, 400);
  assert.equal((await handlers.ruleDelete(send('DELETE', { payeeId: P, productId: 'old-product' }, 'royalty-rules'))).status, 200);
  assert.deepEqual(calls.deleteRule[0], [P, 'old-product']);
});

test('rulesList returns the people and every rule', async () => {
  const { handlers } = setup();
  const body = await (await handlers.rulesList(get())).json();
  assert.deepEqual(body.payees, [{ id: P, name: 'ภูรี', active: true }]);
  assert.deepEqual(body.rules, SHARE_RULE_DEFAULTS);
});

test('a person is added with a new id, renamed, and deleted only through a valid id', async () => {
  const { handlers, calls } = setup();
  assert.equal((await handlers.payeeSave(send('PUT', { name: '', active: true }, 'royalty-payees'))).status, 400);
  assert.equal(calls.savePayee.length, 0);
  const added = await handlers.payeeSave(send('PUT', { name: 'Mai', active: true }, 'royalty-payees'));
  assert.equal(added.status, 200);
  const created = (await added.json()).id as string;
  assert.match(created, /^[0-9a-f-]{36}$/);
  assert.deepEqual(calls.savePayee[0], [{ id: created, name: 'Mai', active: true }, 'admin-subject']);
  assert.equal((await handlers.payeeSave(send('PUT', { id: P, name: 'Bhuri', active: false }, 'royalty-payees'))).status, 200);
  assert.deepEqual(calls.savePayee[1], [{ id: P, name: 'Bhuri', active: false }, 'admin-subject']);
  assert.equal((await handlers.payeeDelete(send('DELETE', { id: 'nope' }, 'royalty-payees'))).status, 400);
  assert.equal((await handlers.payeeDelete(send('DELETE', { id: P2 }, 'royalty-payees'))).status, 200);
  assert.deepEqual(calls.deletePayee[0], [P2]);
});

test('a person who already has settlements cannot be deleted (409), deactivate instead', async () => {
  const { handlers } = setup({ deletePayee: async () => { throw new SupabaseRequestError(409, '23503'); } });
  const res = await handlers.payeeDelete(send('DELETE', { id: P }, 'royalty-payees'));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'payee_has_history');
});

test('each person has their own list, rules and settlement; the report needs a payee', async () => {
  const second = [...SHARE_RULE_DEFAULTS, { payeeId: P2, productId: 'shakuhachi', active: true, formula: 'share * 0.1' }];
  const { handlers, calls } = setup({ rules: async () => second });
  assert.equal((await handlers.report(get(''))).status, 400);
  assert.equal((await handlers.report(get('?payee=nope'))).status, 400);
  const mine = await (await handlers.report(get())).json();
  const theirs = await (await handlers.report(get(`?payee=${P2}`))).json();
  assert.equal(theirs.rows[0].royaltyMinor, Math.round(84_500 * 0.1));
  assert.notEqual(theirs.rows[0].royaltyMinor, mine.rows[0].royaltyMinor);
  assert.deepEqual(calls.orders.map(a => a[0]), [P, P2]);
  const settled = await handlers.settle(send('POST', { payeeId: P2, orderIds: [ID1], expectedTotalMinor: theirs.rows[0].royaltyMinor }));
  assert.equal(settled.status, 200);
  const [payee, orders] = calls.record[0] as [string, { royaltyMinor: number; rules: { payeeId: string }[] }[]];
  assert.equal(payee, P2);
  assert.equal(orders[0].royaltyMinor, theirs.rows[0].royaltyMinor);
  assert.deepEqual(orders[0].rules.map(r => r.payeeId), [P2]);
});

test('settle without a valid payee id is refused', async () => {
  const { handlers, calls } = setup();
  for (const payeeId of [undefined, 'nope', 5]) assert.equal((await handlers.settle(send('POST', { payeeId, orderIds: [ID1], expectedTotalMinor: 1 }))).status, 400);
  assert.equal(calls.record.length, 0);
});

test('an order whose formula cannot be worked out needs a manual check and is not totalled', async () => {
  const broken = [{ payeeId: P, productId: 'shakuhachi', active: true, formula: 'share / (qty - 1)' }];
  const { handlers } = setup({ rules: async () => broken });
  const body = await (await handlers.report(get())).json();
  assert.equal(body.rows[0].status, 'manual_check');
  assert.equal(body.totalMinor, 0);
});

test('csv has a header and one line per order in baht', async () => {
  const { handlers } = setup({}, [order(ID1), order(ID2, { hasRefund: true })]);
  const res = await handlers.report(get(`?payee=${P}&format=csv`));
  assert.match(res.headers.get('content-type') ?? '', /^text\/csv/);
  const lines = (await res.text()).trim().split('\n');
  assert.equal(lines[0], 'order_id,paid_at,gross_thb,fee_thb,shipping_thb,base_thb,royalty_thb,status');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /,1050\.00,30\.00,175\.00,845\.00,[0-9]+\.[0-9]{2},ready$/);
  assert.match(lines[2], /,manual_check$/);
});

test('settle needs the total the owner saw and refuses when it has changed', async () => {
  const { handlers, calls } = setup();
  assert.equal((await handlers.settle(send('POST', { payeeId: P, orderIds: [ID1] }))).status, 400);
  const changed = await handlers.settle(send('POST', { payeeId: P, orderIds: [ID1], expectedTotalMinor: 1 }));
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).error, 'amount_changed');
  assert.equal(calls.record.length, 0);
});

test('settle only asks Stripe about the requested orders', async () => {
  const { handlers, calls } = setup({}, [order(ID1), order(ID2)]);
  const total = (await (await handlers.report(get())).json()).rows[0].royaltyMinor;
  calls.balance.length = 0;
  assert.equal((await handlers.settle(send('POST', { payeeId: P, orderIds: [ID1], expectedTotalMinor: total }))).status, 200);
  assert.equal(calls.balance.length, 1);
});

test('refunds or disputes seen in Stripe, and a charge that does not match the order, need a manual check', async () => {
  const good = { currency: 'thb', amount: 105_000, fee: 3_000, chargeAmount: 3_000, chargeCurrency: 'usd', refunded: 0, disputed: false };
  for (const bad of [{ refunded: 500 }, { disputed: true }, { chargeAmount: 2_999 }, { chargeCurrency: 'jpy' }]) {
    const { handlers } = setup({ balance: async () => ({ ...good, ...bad }) });
    const body = await (await handlers.report(get())).json();
    assert.equal(body.rows[0].status, 'manual_check', JSON.stringify(bad));
    assert.equal(body.totalMinor, 0);
  }
});

test('loadUnsettledOrders finds old unsettled orders beyond the first page and the settled-id limit', async () => {
  const paid = Array.from({ length: 1200 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, currency: 'usd', amount_total: 1000, shipping_minor: 0, payment_intent_id: 'pi',
    paid_at: '2030-01-01T00:00:00Z', cancellation_status: 'none', order_items: [], order_refunds: [],
  }));
  const open = new Set(paid.slice(1150).map(o => o.id));
  const settledRows = paid.filter(o => !open.has(o.id)).map(o => ({ order_id: o.id }));
  const read = (async (table: string, filters: Record<string, string>) => {
    if (table === 'orders') return paid.slice(Number(filters.offset ?? 0), Number(filters.offset ?? 0) + Math.min(Number(filters.limit), 1000));
    assert.equal(filters.payee_id, `eq.${P}`);
    const wanted = new Set(filters.order_id.slice(4, -1).split(','));
    return settledRows.filter(row => wanted.has(row.order_id)).slice(0, 1000);
  }) as unknown as Parameters<typeof loadUnsettledOrders>[0];
  const found = await loadUnsettledOrders(P, read);
  assert.equal(found.length, 50);
  assert.deepEqual(new Set(found.map(o => o.id)), open);
});
