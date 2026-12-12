import Stripe from 'stripe';
import { requireAdmin } from './admin.ts';
import { rpc, select, SupabaseRequestError } from './supabase.ts';
import { HttpError, readSameOriginJson, jsonResponse, errorResponse } from './http.ts';
import { paymentCredentials } from './payments.ts';
import { calculateRoyalty, validateRule, type RoyaltyLine, type RoyaltyRule } from '../royalty.ts';

export type UnsettledOrder = {
  id: string; currency: string; amountTotal: number; shippingAmount: number; paymentIntentId: string | null; paidAt: string | null;
  cancellationStatus: string; hasRefund: boolean; items: { productId: string; quantity: number; lineTotal: number }[];
};
export type BalanceInfo = {
  currency: string; amount: number; fee: number; chargeAmount: number; chargeCurrency: string; refunded: number; disputed: boolean;
};
export type SettleRow = { orderId: string; royaltyMinor: number; rules: RoyaltyRule[] };
export type RoyaltyDependencies = {
  authorize: (request: Request) => Promise<string>;
  rules: () => Promise<RoyaltyRule[]>;
  saveRule: (rule: RoyaltyRule, actor: string) => Promise<void>;
  deleteRule: (productId: string) => Promise<void>;
  orders: () => Promise<UnsettledOrder[]>;
  balance: (paymentIntentId: string) => Promise<BalanceInfo | null>;
  record: (orders: SettleRow[], note: string, actor: string) => Promise<string>;
};
export type ReportRow = {
  orderId: string; paidAt: string | null; status: 'ready' | 'manual_check' | 'pending_data';
  grossThbMinor: number; feeThbMinor: number; shippingThbMinor: number; baseMinor: number; lines: RoyaltyLine[]; royaltyMinor: number;
};

type OrderRow = {
  id: string; currency: string; amount_total: number; shipping_minor: number | null; payment_intent_id: string | null; paid_at: string | null;
  cancellation_status: string; order_items: { product_id: string; quantity: number; line_total: number }[]; order_refunds: { status: string }[];
};
type RuleRow = { product_id: string; active: boolean; deduction_thb_minor: number; rate_numerator: number; rate_denominator: number; bonus_thb_minor: number };


const ORDER_SELECT = 'id,currency,amount_total,shipping_minor,payment_intent_id,paid_at,cancellation_status,order_items(product_id,quantity,line_total),order_refunds(status)';
// Pages through paid orders (500 at a time) and asks for settled ids only for the ids on each page,
// so neither the newest-500 window nor the API row cap can hide an unsettled order.
export async function loadUnsettledOrders(read: typeof select = select, max = 200): Promise<UnsettledOrder[]> {
  const out: UnsettledOrder[] = [];
  for (let offset = 0; offset < 20_000 && out.length < max; offset += 500) {
    const page = await read<OrderRow>('orders', { select: ORDER_SELECT, status: 'eq.paid', order: 'paid_at.desc.nullslast,id.asc', limit: '500', offset: String(offset) });
    const settled = new Set<string>();
    for (let i = 0; i < page.length; i += 100) {
      const ids = page.slice(i, i + 100).map(row => row.id);
      for (const row of await read<{ order_id: string }>('royalty_settlement_orders', { select: 'order_id', order_id: `in.(${ids.join(',')})` })) settled.add(row.order_id);
    }
    for (const r of page) if (!settled.has(r.id)) out.push({
      id: r.id, currency: r.currency, amountTotal: r.amount_total, shippingAmount: r.shipping_minor ?? 0, paymentIntentId: r.payment_intent_id,
      paidAt: r.paid_at, cancellationStatus: r.cancellation_status,
      hasRefund: (r.order_refunds ?? []).some(refund => !['failed', 'canceled'].includes(refund.status)),
      items: (r.order_items ?? []).map(i => ({ productId: i.product_id, quantity: i.quantity, lineTotal: i.line_total })),
    });
    if (page.length < 500) break;
  }
  return out.slice(0, max);
}

const defaults: RoyaltyDependencies = {
  authorize: requireAdmin,
  rules: async () => (await select<RuleRow>('royalty_rules', { order: 'product_id.asc' })).map(r => ({
    productId: r.product_id, active: r.active, deductionMinor: r.deduction_thb_minor, numerator: r.rate_numerator,
    denominator: r.rate_denominator, bonusMinor: r.bonus_thb_minor,
  })),
  saveRule: async (rule, actor) => { await rpc('admin_save_royalty_rule', { p_rule: rule, p_actor: actor }); },
  deleteRule: async productId => { await rpc('admin_delete_royalty_rule', { p_product_id: productId }); },
  orders: () => loadUnsettledOrders(),
  balance: async paymentIntentId => {
    const stripe = new Stripe(paymentCredentials().key, { maxNetworkRetries: 0, timeout: 8000 });
    const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge.balance_transaction'] });
    const charge = intent.latest_charge;
    if (!charge || typeof charge === 'string') return null;
    const bt = charge.balance_transaction;
    if (!bt || typeof bt === 'string') return null;
    return { currency: bt.currency, amount: bt.amount, fee: bt.fee, chargeAmount: charge.amount, chargeCurrency: charge.currency,
      refunded: charge.amount_refunded, disputed: Boolean(charge.disputed) };
  },
  record: async (orders, note, actor) => rpc<string>('admin_record_royalty_settlement', { p_orders: orders, p_note: note, p_actor: actor }),
};

async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const at = next++; out[at] = await work(items[at]); }
  }));
  return out;
}

async function buildReport(deps: RoyaltyDependencies, onlyIds?: string[]) {
  const rules = await deps.rules();
  const earns = (order: UnsettledOrder) => order.items.some(i => rules.some(r => r.active && r.productId === i.productId));
  const orders = (await deps.orders()).filter(order => earns(order) && (!onlyIds || onlyIds.includes(order.id)));
  const blank = { grossThbMinor: 0, feeThbMinor: 0, shippingThbMinor: 0, baseMinor: 0, lines: [] as RoyaltyLine[], royaltyMinor: 0 };
  const rows = await mapLimited(orders, 4, async (order): Promise<ReportRow> => {
    const head = { orderId: order.id, paidAt: order.paidAt };
    if (order.hasRefund || order.cancellationStatus !== 'none') return { ...head, status: 'manual_check', ...blank };
    let balance: Awaited<ReturnType<RoyaltyDependencies['balance']>> = null;
    try { balance = order.paymentIntentId ? await deps.balance(order.paymentIntentId) : null; } catch { balance = null; }
    if (!balance || balance.currency !== 'thb') return { ...head, status: 'pending_data', ...blank };
    // Refunds or disputes made straight in Stripe, or a charge that is not this order's, need a person to look.
    if (balance.refunded > 0 || balance.disputed || balance.chargeAmount !== order.amountTotal || balance.chargeCurrency !== order.currency)
      return { ...head, status: 'manual_check', ...blank };
    const result = calculateRoyalty({
      grossThbMinor: balance.amount, feeThbMinor: balance.fee, orderTotalMinor: order.amountTotal, shippingMinor: order.shippingAmount,
      lines: order.items.map(i => ({ productId: i.productId, quantity: i.quantity, lineTotalMinor: i.lineTotal })), rules,
    });
    return { ...head, status: 'ready', grossThbMinor: balance.amount, feeThbMinor: balance.fee, shippingThbMinor: result.shippingThbMinor,
      baseMinor: result.baseMinor, lines: result.lines, royaltyMinor: result.totalMinor };
  });
  return { rows, rules, totalMinor: rows.filter(r => r.status === 'ready').reduce((sum, r) => sum + r.royaltyMinor, 0) };
}

const baht = (minor: number) => (minor / 100).toFixed(2);
function csv(rows: ReportRow[]): string {
  const head = 'order_id,paid_at,gross_thb,fee_thb,shipping_thb,base_thb,royalty_thb,status';
  return [head, ...rows.map(r => [r.orderId, r.paidAt ?? '', baht(r.grossThbMinor), baht(r.feeThbMinor), baht(r.shippingThbMinor),
    baht(r.baseMinor), baht(r.royaltyMinor), r.status].join(','))].join('\n') + '\n';
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const databaseCode = (error: unknown) => error instanceof SupabaseRequestError ? error.databaseCode : undefined;

export function createRoyaltyHandlers(deps: RoyaltyDependencies = defaults) {
  return {
    report: async (request: Request) => {
      try {
        await deps.authorize(request);
        const report = await buildReport(deps);
        if (new URL(request.url).searchParams.get('format') === 'csv')
          return new Response(csv(report.rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'private, no-store',
            'content-disposition': 'attachment; filename="royalty-unsettled.csv"' } });
        return jsonResponse(report);
      } catch (error) { return errorResponse(error); }
    },
    settle: async (request: Request) => {
      try {
        const actor = await deps.authorize(request), body = await readSameOriginJson(request, 8192);
        const ids = body.orderIds, note = body.note ?? '', expected = body.expectedTotalMinor;
        if (Object.keys(body).some(key => !['orderIds', 'note', 'expectedTotalMinor'].includes(key)) || !Array.isArray(ids) || ids.length < 1 || ids.length > 100
          || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !uuid.test(id)) || typeof note !== 'string' || note.length > 200
          || typeof expected !== 'number' || !Number.isSafeInteger(expected) || expected < 0)
          throw new HttpError(400, 'invalid_royalty_settlement');
        const report = await buildReport(deps, ids as string[]);
        const picked = (ids as string[]).map(id => report.rows.find(row => row.orderId === id));
        if (picked.some(row => !row || row.status !== 'ready')) throw new HttpError(400, 'order_not_ready');
        const total = picked.reduce((sum, row) => sum + row!.royaltyMinor, 0);
        if (total !== expected) throw new HttpError(409, 'amount_changed');
        const settlementId = await deps.record(picked.map(row => ({ orderId: row!.orderId, royaltyMinor: row!.royaltyMinor, rules: report.rules })), note, actor);
        return jsonResponse({ ok: true, settlementId, totalMinor: total });
      } catch (error) {
        if (databaseCode(error) === '23505') return jsonResponse({ error: 'already_settled' }, 409);
        if (databaseCode(error) === '23514') return jsonResponse({ error: 'order_not_ready' }, 409);
        return errorResponse(error);
      }
    },
    rulesList: async (request: Request) => {
      try { await deps.authorize(request); return jsonResponse({ rules: await deps.rules() }); } catch (error) { return errorResponse(error); }
    },
    ruleSave: async (request: Request) => {
      try {
        const actor = await deps.authorize(request), rule = validateRule(await readSameOriginJson(request));
        if (!rule) throw new HttpError(400, 'invalid_royalty_rule');
        await deps.saveRule(rule, actor);
        return jsonResponse({ ok: true });
      } catch (error) { return errorResponse(error); }
    },
    ruleDelete: async (request: Request) => {
      try {
        await deps.authorize(request);
        const body = await readSameOriginJson(request);
        if (Object.keys(body).join() !== 'productId' || typeof body.productId !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(body.productId))
          throw new HttpError(400, 'invalid_royalty_rule');
        await deps.deleteRule(body.productId);
        return jsonResponse({ ok: true });
      } catch (error) { return errorResponse(error); }
    },
  };
}
