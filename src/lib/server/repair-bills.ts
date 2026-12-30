import Stripe from 'stripe';
import { requireAdmin } from './admin.ts';
import { requireCustomer } from './customer.ts';
import { requireDiscount } from './discounts.ts';
import { HttpError, assertSameOrigin, errorResponse, jsonResponse, readSameOriginJson } from './http.ts';
import { paymentConfig, requireCheckoutEnabled } from './payments.ts';
import { getEnv } from './env.ts';
import { closeOtherDiscountPayments } from './open-discounts.ts';
import { rpc, select, SupabaseRequestError } from './supabase.ts';
import { loadExchangeRates, type ExchangeRates } from './exchange-rates.ts';
import type { Discount } from '../discount.ts';
import { MINIMUM, billNumber, billPath, discountBill, isBillToken, validateBill, type Bill, type BillInput, type PublicBill } from '../repair-bill.ts';

type Rpc = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
type Session = Pick<Stripe.Checkout.Session, 'id' | 'status' | 'payment_status' | 'amount_total' | 'currency' | 'url' | 'expires_at' | 'payment_intent' | 'metadata' | 'livemode' | 'created'>;
export type BillDependencies = {
  env: (name: string) => string | undefined; now: () => number; rpc: Rpc; rates: () => Promise<ExchangeRates>; customer: (request: Request) => Promise<{ id: string }>;
  stripe: (key: string) => { create: (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => Promise<Session>; retrieve: (id: string) => Promise<Session>; expire: (id: string) => Promise<Session> };
};
export const billDependencies: BillDependencies = {
  env: getEnv, now: Date.now, rpc, rates: loadExchangeRates, customer: requireCustomer,
  stripe: key => {
    const client = new Stripe(key, { maxNetworkRetries: 1, timeout: 15000 });
    return { create: (params, options) => client.checkout.sessions.create(params, options), retrieve: id => client.checkout.sessions.retrieve(id, { expand: ['payment_intent'] }), expire: id => client.checkout.sessions.expire(id) };
  },
};

const settings = (deps: BillDependencies) => paymentConfig(deps.env, ['TH']);
const pastDue = (bill: Bill, now: number) => bill.status === 'open' && bill.dueAt !== null && Date.parse(bill.dueAt) < now;
export function publicBill(bill: Bill, now: number): PublicBill {
  // A code only counts once it was really used to pay; before that the customer chooses it on the page.
  const used = bill.status === 'paid' && bill.discountCode;
  return { number: billNumber(bill.number), customerName: bill.customerName, locale: bill.locale, currency: bill.currency, items: bill.items, note: bill.note, dueAt: bill.dueAt, allowCode: bill.allowCode, status: bill.status,
    subtotal: bill.subtotal, total: used ? bill.total : bill.subtotal, paidAt: bill.paidAt, refundedAmount: bill.refundedAmount, pastDue: pastDue(bill, now),
    discount: used ? { code: bill.discountCode!, percent: bill.discountPercent ?? 0, amount: bill.discountAmount } : null };
}

async function findBill(token: unknown, deps: BillDependencies): Promise<Bill> {
  if (!isBillToken(token)) throw new HttpError(404, 'bill_not_found');
  const bill = await deps.rpc<Bill | null>('repair_bill_by_token', { p_token: token });
  if (!bill) throw new HttpError(404, 'bill_not_found');
  return bill;
}

// Records a payment Stripe confirms. Safe to repeat: the database marks a bill paid once.
export async function applyBillSession(session: Session, deps: Pick<BillDependencies, 'rpc'>): Promise<Bill | null> {
  const id = session.metadata?.repair_bill_id;
  if (!id || session.payment_status !== 'paid') return null;
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
  return deps.rpc<Bill>('apply_repair_payment', { p_id: id, p_session_id: session.id, p_amount: session.amount_total, p_currency: session.currency, p_payment_intent: intent });
}

// Asks Stripe about the open payment page, in case its confirmation message was late or lost.
async function refreshBill(bill: Bill, deps: BillDependencies): Promise<{ bill: Bill; session: Session | null }> {
  if (bill.status !== 'open' || !bill.sessionId) return { bill, session: null };
  const config = settings(deps);
  const session = await deps.stripe(config.key).retrieve(bill.sessionId);
  if (session.livemode !== config.live || session.metadata?.repair_bill_id !== bill.id) throw new HttpError(503, 'payment_metadata_mismatch');
  return { bill: await applyBillSession(session, deps) ?? bill, session };
}

export async function viewBill(token: unknown, deps = billDependencies): Promise<PublicBill> {
  let bill = await findBill(token, deps);
  try { bill = (await refreshBill(bill, deps)).bill; } catch { /* the bill can still be read when Stripe is unreachable */ }
  return publicBill(bill, deps.now());
}

const noCode = (code: unknown) => code === undefined || code === null || code === '';
// Codes are for signed-in members, so each use belongs to an account. A bill without a code can be paid by anyone with the link.
async function billDiscount(bill: Bill, code: unknown, deps: BillDependencies, customerId?: string): Promise<Discount | null> {
  if (noCode(code)) return null;
  if (!customerId) throw new HttpError(401, 'unauthenticated');
  if (!bill.allowCode) throw new HttpError(409, 'discount_not_found');
  return requireDiscount(code, customerId, bill.currency, ((_name, args) => deps.rpc('check_repair_discount', { p_code: args.p_code, p_bill_id: bill.id, p_customer_id: args.p_customer_id })) as Rpc, deps.rates, 'repair');
}
function requireOpen(bill: Bill, deps: BillDependencies) {
  if (bill.status === 'canceled') throw new HttpError(409, 'bill_canceled');
  if (pastDue(bill, deps.now())) throw new HttpError(409, 'bill_past_due');
}
function priced(bill: Bill, discount: Discount | null) {
  if (!discount) return { items: bill.items, total: bill.subtotal, amountOff: 0 };
  const result = discountBill(bill.items, discount);
  if (result.total < MINIMUM[bill.currency]) throw new HttpError(409, 'bill_total_too_small');
  return result;
}

export async function previewBillCode(token: unknown, code: unknown, deps = billDependencies, customerId?: string) {
  const bill = await findBill(token, deps);
  requireOpen(bill, deps);
  const discount = await billDiscount(bill, code, deps, customerId);
  if (!discount) throw new HttpError(409, 'discount_not_found');
  const result = priced(bill, discount);
  return { code: discount.code, percent: discount.percent, amountOff: result.amountOff, total: result.total, maxOff: discount.maxOff ?? null };
}

// Finished on the customer's side but not confirmed yet, for example a PromptPay transfer. A failed transfer may be tried again.
const stillProcessing = (session: Session) => session.status === 'complete' && !(typeof session.payment_intent === 'object' && ['requires_payment_method', 'canceled'].includes(session.payment_intent?.status ?? ''));

export async function payBill(token: unknown, code: unknown, deps = billDependencies, customerId?: string): Promise<{ url: string } | { paid: true }> {
  const config = settings(deps);
  requireCheckoutEnabled(config.live, deps.env);
  const { bill, session: current } = await refreshBill(await findBill(token, deps), deps);
  if (bill.status === 'paid') return { paid: true };
  requireOpen(bill, deps);
  const discount = await billDiscount(bill, code, deps, customerId);
  const price = priced(bill, discount);
  const stripe = deps.stripe(config.key);
  if (discount) await closeOtherDiscountPayments({ code: discount.code, customerId: customerId!, billId: bill.id }, { live: config.live, now: deps.now, rpc: deps.rpc, sessions: stripe });
  // One bill, one open payment page. The same choice reuses it; a different one closes it first, so nobody can pay twice.
  if (current?.status === 'open') {
    if (current.url && (bill.discountCode ?? null) === (discount?.code ?? null) && current.amount_total === price.total && current.expires_at * 1000 > deps.now() + 300_000) return { url: current.url };
    try { await stripe.expire(current.id); }
    catch {
      const again = await refreshBill(bill, deps);
      if (again.bill.status === 'paid') return { paid: true };
      if (again.session?.status !== 'expired') throw new HttpError(409, 'bill_busy');
    }
  } else if (current && stillProcessing(current)) throw new HttpError(409, 'bill_processing');
  let started: Bill;
  try {
    started = await deps.rpc<Bill>('begin_repair_payment', { p_id: bill.id, p_previous_session: bill.sessionId, p_code: discount?.code ?? null, p_percent: discount?.percent ?? null, p_discount: price.amountOff, ...(discount ? { p_customer_id: customerId } : {}) });
  } catch (error) { throw mapped(error); }
  const label = `${{ en: 'Repair bill', th: 'ใบแจ้งค่าซ่อม', ja: '修理代金', 'zh-CN': '维修账单' }[bill.locale]} ${billNumber(bill.number)}`;
  const page = config.origin + billPath(bill.token, bill.locale);
  const metadata = { repair_bill_id: bill.id, repair_bill_number: billNumber(bill.number) };
  const session = await stripe.create({
    mode: 'payment', ui_mode: 'hosted_page', payment_method_types: bill.currency === 'thb' ? ['card', 'promptpay'] : ['card'], adaptive_pricing: { enabled: false },
    ...(bill.customerEmail ? { customer_email: bill.customerEmail } : {}),
    client_reference_id: bill.id, metadata, payment_intent_data: { metadata, description: label },
    line_items: price.items.map((item, i) => ({ quantity: item.quantity, price_data: { currency: bill.currency, unit_amount: item.unitAmount, product_data: { name: item.description, description: discount && item.unitAmount < bill.items[i].unitAmount ? `${label} · ${discount.code}` : label } } })),
    expires_at: Math.floor(deps.now() / 1000) + 3600, locale: bill.locale === 'zh-CN' ? 'zh' : bill.locale, success_url: page + '?done=1', cancel_url: page,
  }, { idempotencyKey: `repair:${bill.id}:${started.attempt}` });
  if (session.status !== 'open' || !session.url || session.amount_total !== price.total || session.currency !== bill.currency) throw new HttpError(503, 'checkout_unavailable');
  try {
    await deps.rpc('attach_repair_session', { p_id: bill.id, p_attempt: started.attempt, p_session_id: session.id, p_expires_at: new Date(session.expires_at * 1000).toISOString() });
  } catch (error) {
    // Another tab started a newer payment page: close this one instead of leaving two open.
    try { await stripe.expire(session.id); } catch { /* it closes by itself within an hour, and its link was never shown */ }
    throw mapped(error);
  }
  return { url: session.url };
}
function mapped(error: unknown): unknown {
  if (!(error instanceof SupabaseRequestError)) return error;
  if (error.databaseCode === 'DC001') return new HttpError(409, 'discount_changed');
  if (error.databaseCode === 'DC002') return new HttpError(409, 'discount_in_use');
  if (error.databaseCode === '40001') return new HttpError(409, 'bill_busy');
  if (error.databaseCode === '23514') return new HttpError(409, 'bill_closed');
  return error;
}

// Run by the scheduler: catches payments whose Stripe message never arrived, even if nobody opens the bill again.
export async function reconcileRepairBills(deps = billDependencies, open: () => Promise<{ token: string }[]> = () => select<{ token: string }>('repair_bills', { status: 'eq.open', session_id: 'not.is.null', session_expires_at: `gt.${new Date(Date.now() - 86_400_000).toISOString()}`, order: 'updated_at', limit: '5' })) {
  let errors = 0;
  const bills = await open();
  for (const { token } of bills) { try { await refreshBill(await findBill(token, deps), deps); } catch { errors++; } }
  return { checked: bills.length, errors };
}

// Refunds are made in Stripe; this keeps the bill list truthful.
export async function syncBillRefund(paymentIntent: string, stripe: Pick<Stripe, 'refunds'>, deps: { rpc: Rpc; select: <T>(table: string, filters: Record<string, string>) => Promise<T[]> }): Promise<boolean> {
  const rows = await deps.select<{ id: string }>('repair_bills', { payment_intent_id: `eq.${paymentIntent}`, limit: '1' });
  if (!rows.length) return false;
  const refunds = await stripe.refunds.list({ payment_intent: paymentIntent, limit: 100 });
  await deps.rpc('record_repair_refunds', { p_id: rows[0].id, p_refunds: refunds.data.filter(refund => refund.status === 'succeeded').map(refund => ({ id: refund.id, amount: refund.amount, createdAt: new Date(refund.created * 1000).toISOString() })) });
  return true;
}

export type BillAdminDependencies = BillDependencies & { authorize: (request: Request) => Promise<string>; token: () => string; flush: () => Promise<unknown> };
const adminDefaults: BillAdminDependencies = {
  ...billDependencies, authorize: request => requireAdmin(request),
  token: () => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url'),
  flush: async () => { const { dispatchOutbox } = await import('./outbox.ts'); return dispatchOutbox(undefined, { maxBatch: 5, budgetMs: 15000 }); },
};
export function createBillHandlers(deps: BillAdminDependencies = adminDefaults) {
  const guarded = (action: (request: Request, actor: string) => Promise<Response>) => async (request: Request) => {
    try { return await action(request, await deps.authorize(request)); } catch (error) { return errorResponse(mapped(error)); }
  };
  return {
    list: guarded(async () => jsonResponse({ bills: await deps.rpc<Bill[]>('admin_repair_bills', {}) })),
    create: guarded(async (request, actor) => {
      const bill: BillInput | null = validateBill(await readSameOriginJson(request, 32768), deps.now());
      if (!bill) throw new HttpError(400, 'invalid_bill');
      return jsonResponse({ bill: await deps.rpc<Bill>('admin_create_repair_bill', { p_token: deps.token(), p_bill: bill, p_actor: actor }) }, 201);
    }),
    act: guarded(async (request) => {
      const body = await readSameOriginJson(request);
      if (Object.keys(body).sort().join() !== 'action,token' || !['email', 'cancel'].includes(String(body.action))) throw new HttpError(400, 'invalid_action');
      const found = await findBill(body.token, deps);
      if (body.action === 'email') {
        if (!found.customerEmail) throw new HttpError(409, 'bill_email_missing');
        requireOpen(found, deps);
        const bill = await deps.rpc<Bill>('queue_repair_bill_email', { p_id: found.id });
        try { await deps.flush(); } catch { /* the scheduler sends it */ }
        return jsonResponse({ bill });
      }
      const { bill, session } = await refreshBill(found, deps);
      if (bill.status === 'paid') throw new HttpError(409, 'bill_already_paid');
      if (session && stillProcessing(session)) throw new HttpError(409, 'bill_processing');
      if (session?.status === 'open') await deps.stripe(settings(deps).key).expire(session.id);
      return jsonResponse({ bill: await deps.rpc<Bill>('admin_cancel_repair_bill', { p_id: bill.id }) });
    }),
  };
}

export async function handlePublicBill(request: Request, deps = billDependencies): Promise<Response> {
  try {
    if (request.method === 'GET') return jsonResponse(await viewBill(new URL(request.url).searchParams.get('token'), deps));
    assertSameOrigin(request);
    const body = await readSameOriginJson(request);
    if (Object.keys(body).some(key => !['action', 'token', 'code'].includes(key))) throw new HttpError(400, 'invalid_action');
    const customerId = noCode(body.code) ? undefined : (await deps.customer(request)).id;
    if (body.action === 'check') return jsonResponse(await previewBillCode(body.token, body.code, deps, customerId));
    if (body.action === 'pay') return jsonResponse(await payBill(body.token, body.code, deps, customerId));
    throw new HttpError(400, 'invalid_action');
  } catch (error) { return errorResponse(error); }
}
