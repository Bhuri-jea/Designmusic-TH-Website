/** Exclusive start cutoff for creating a new Checkout session. */
export function checkoutStartDeadline(expiresAtMs: number): number {
 return (Math.floor(expiresAtMs / 1000) - 1860) * 1000;
}

export function canStartCheckout(expiresAtMs: number, nowMs: number): boolean {
 return Number.isFinite(expiresAtMs) && Number.isFinite(nowMs)
  && nowMs < checkoutStartDeadline(expiresAtMs);
}

export type QuotePaymentAction = 'start' | 'resume' | 'renew' | 'review' | 'blocked' | 'none';
export function quotePaymentAction(input: {
 status: string; orderId: string | null; orderStatus: string | null;
 expiresAtMs: number; nowMs: number; cancellationStatus?: string | null;
 refundStatus?: string | null; refundedAmount?: number | null;
}): QuotePaymentAction {
 if (input.status !== 'quoted') return 'none';
 if (input.orderId) {
  if (input.cancellationStatus && input.cancellationStatus !== 'none' || input.refundStatus || (input.refundedAmount ?? 0) > 0) return 'blocked';
  if (input.orderStatus === 'paid') return 'none';
  return input.orderStatus === 'pending' ? 'resume' : 'review';
 }
 if (!Number.isFinite(input.expiresAtMs) || input.expiresAtMs <= input.nowMs) return 'renew';
 return canStartCheckout(input.expiresAtMs, input.nowMs) ? 'start' : 'renew';
}
