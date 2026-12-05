import test from 'node:test';
import assert from 'node:assert/strict';
import { canStartCheckout, checkoutStartDeadline, quotePaymentAction } from '../src/lib/quote-payment-window.ts';

test('payment start deadline is exclusive and rounded to the expiry second', () => {
 const expiresAt = Date.parse('2026-12-05T12:00:00.999Z');
 const deadline = Date.parse('2026-12-05T11:29:00Z');
 assert.equal(checkoutStartDeadline(expiresAt), deadline);
 assert.equal(canStartCheckout(expiresAt, deadline - 1000), true);
 assert.equal(canStartCheckout(expiresAt, deadline), false);
 assert.equal(canStartCheckout(expiresAt, deadline + 1000), false);
});

test('quote payment action resumes an existing pending order, reviews uncertain links, and preserves financial locks', () => {
 const base={status:'quoted',expiresAtMs:Date.parse('2026-12-05T12:00:00Z'),nowMs:Date.parse('2026-12-05T11:00:00Z')};
 assert.equal(quotePaymentAction({...base,orderId:null,orderStatus:null}),'start');
 assert.equal(quotePaymentAction({...base,orderId:'order-1',orderStatus:'pending'}),'resume');
 assert.equal(quotePaymentAction({...base,orderId:'order-1',orderStatus:null}),'review');
 assert.equal(quotePaymentAction({...base,orderId:'order-1',orderStatus:'pending',cancellationStatus:'pending'}),'blocked');
 assert.equal(quotePaymentAction({...base,orderId:'order-1',orderStatus:'pending',refundStatus:'pending'}),'blocked');
 assert.equal(quotePaymentAction({...base,orderId:null,orderStatus:null,nowMs:Date.parse('2026-12-05T11:29:00Z')}),'renew');
 assert.equal(quotePaymentAction({...base,status:'cancelled',orderId:null,orderStatus:null}),'none');
});

test('payment window is thirty-one minutes before expiry; invalid and expired inputs fail closed', () => {
 const expiry = Date.parse('2026-12-05T12:00:00Z');
 assert.equal(canStartCheckout(expiry, expiry - 32 * 60_000), true);
 assert.equal(canStartCheckout(expiry, expiry - 31 * 60_000), false);
 assert.equal(canStartCheckout(expiry, expiry - 30 * 60_000), false);
 for (const value of [NaN, Infinity, -Infinity]) {
  assert.equal(Number.isFinite(checkoutStartDeadline(value)), false);
  assert.equal(canStartCheckout(value, expiry - 32 * 60_000), false);
  assert.equal(canStartCheckout(expiry, value), false);
 }
 assert.equal(canStartCheckout(expiry, expiry), false);
});
