// A code with a limit can have one open payment per member, counting shop orders and repair bills together.
// Before a new one starts, the older payment page is closed, so the same code can never be paid with twice.
import type Stripe from 'stripe';
import { HttpError } from './http.ts';
import type { OrderRecord } from './order-state.ts';
import { applySessionEvent, sessionMatches, type PaymentDependencies } from './payments.ts';

type OpenPayment = { kind: 'order' | 'bill'; id: string; sessionId: string | null };
type CloseDependencies = {
  live: boolean; now: () => number; rpc: PaymentDependencies['rpc'];
  sessions: { retrieve: (id: string) => Promise<unknown>; expire: (id: string) => Promise<unknown> };
};
const inUse = () => new HttpError(409, 'discount_in_use');

export async function closeOtherDiscountPayments(use: { code: string; customerId: string; requestKey?: string; billId?: string }, deps: CloseDependencies): Promise<void> {
  // Asked again after closing, because another tab may have moved on in the meantime.
  for (let pass = 0; pass < 3; pass++) {
    const open = await deps.rpc<OpenPayment[]>('open_discount_payments', { p_code: use.code, p_customer_id: use.customerId, p_request_key: use.requestKey ?? null, p_bill_id: use.billId ?? null });
    if (!open?.length) return;
    for (const payment of open) await close(payment, deps);
  }
  throw inUse();
}

async function close(payment: OpenPayment, deps: CloseDependencies): Promise<void> {
  if (!payment.sessionId) {
    // The page was never shown to anyone. Releasing it also stops it from opening later.
    await (payment.kind === 'order' ? deps.rpc('release_unstarted_order', { p_order_id: payment.id }) : deps.rpc('release_repair_discount', { p_id: payment.id, p_session_id: null }));
    return;
  }
  const order = payment.kind === 'order' ? await deps.rpc<OrderRecord>('order_record', { p_id: payment.id }) : null;
  const check = (session: Stripe.Checkout.Session) => {
    if (order) sessionMatches(session, order, deps.live);
    else if (session.livemode !== deps.live || session.metadata?.repair_bill_id !== payment.id) throw new HttpError(503, 'payment_metadata_mismatch');
    return session;
  };
  let session = check(await deps.sessions.retrieve(payment.sessionId) as Stripe.Checkout.Session);
  if (session.status === 'open') {
    try { session = check(await deps.sessions.expire(payment.sessionId) as Stripe.Checkout.Session); }
    catch { session = check(await deps.sessions.retrieve(payment.sessionId) as Stripe.Checkout.Session); }
  }
  // Only Stripe knows whether money is on its way. Unless it says no, the code stays with the older payment.
  const intent = session.payment_intent;
  const failed = session.status === 'complete' && typeof intent === 'object' && ['requires_payment_method', 'canceled'].includes(intent?.status ?? '');
  if (session.payment_status === 'paid' || (session.status !== 'expired' && !failed)) throw inUse();
  if (order) await applySessionEvent(order, session, `discount:${failed ? 'failed' : 'expired'}:${session.id}`, failed ? 'checkout.session.async_payment_failed' : 'checkout.session.expired', Math.floor(deps.now() / 1000), { rpc: deps.rpc } as PaymentDependencies);
  else await deps.rpc('release_repair_discount', { p_id: payment.id, p_session_id: payment.sessionId });
}
