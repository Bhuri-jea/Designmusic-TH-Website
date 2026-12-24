import type { CartInput, Locale } from './catalog.ts';
import type {FulfillmentContext} from './cart-storage.ts';

type Submission = { requestKey: string; locale: Locale; items: CartInput[] };
type CheckoutCart = { submit: (locale: Locale, fulfillment?:FulfillmentContext) => Promise<Submission>; bind: (key: string, id: string) => void; retire?:(key:string)=>void };
export class CheckoutError extends Error {
 readonly code: string;
 constructor(code: string) { super(code); this.code = code; }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function isCheckoutOrderId(value: unknown): value is string {
 return typeof value === 'string' && uuid.test(value);
}

export function canResumeOwnedOrder(order: {
 status: string;
 checkoutSessionId?: string | null;
 cancellationStatus?: string | null;
 refundStatus?: string | null;
 refundedAmount?: number;
} | null): boolean {
 return order?.status === 'pending' && Boolean(order.checkoutSessionId)
  && (order.cancellationStatus == null || order.cancellationStatus === 'none')
  && !order.refundStatus && !(order.refundedAmount && order.refundedAmount > 0);
}
function hostedUrl(value: unknown): value is string {
 if (typeof value !== 'string') return false;
 try {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && (url.hostname === 'checkout.stripe.com' || url.hostname.endsWith('.checkout.stripe.com'));
 } catch { return false; }
}
export async function resumeHostedCheckout(orderId: string, fetcher: typeof fetch = fetch): Promise<string> {
 if (!uuid.test(orderId)) throw new CheckoutError('checkout_unavailable');
 const response = await fetcher('/api/orders/resume-checkout', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId }),
 });
 let data: any;
 try { data = await response.json(); } catch { throw new CheckoutError('checkout_unavailable'); }
 if (!response.ok) {
  if (response.status === 401 || response.status === 403) throw new CheckoutError('sign_in_required');
  throw new CheckoutError(typeof data?.error === 'string' ? data.error : 'checkout_unavailable');
 }
 if (data?.orderId !== orderId || !hostedUrl(data.url)) throw new CheckoutError('checkout_unavailable');
 return data.url;
}
export async function runCheckout(cart: CheckoutCart, locale: Locale, shipping: FulfillmentContext & { method:'ems_local'|'ems_world'|'epacket'|'flash'|'pickup' }, fetcher: typeof fetch = fetch, retryExpired=true): Promise<string> {
 const request = await cart.submit(locale,shipping);
 const response = await fetcher('/api/checkout', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({...request,shippingCountry:shipping.country,shippingMethod:shipping.method,...(shipping.discount?{discountCode:shipping.discount.code}:{}),...(shipping.contact?{contact:shipping.contact}:{})}),
 });
 let data: any;
 try { data = await response.json(); } catch { throw new CheckoutError('checkout_unavailable'); }
 if (!response.ok) {
  if (response.status === 401 || response.status === 403) throw new CheckoutError('sign_in_required');
  if(data?.error==='checkout_expired'&&retryExpired&&cart.retire){cart.retire(request.requestKey);return runCheckout(cart,locale,shipping,fetcher,false);}
  throw new CheckoutError(typeof data?.error === 'string' ? data.error : 'checkout_unavailable');
 }
 if (typeof data?.orderId !== 'string' || !uuid.test(data.orderId) || !hostedUrl(data.url)) throw new CheckoutError('checkout_unavailable');
 cart.bind(request.requestKey, data.orderId);
 return data.url;
}
