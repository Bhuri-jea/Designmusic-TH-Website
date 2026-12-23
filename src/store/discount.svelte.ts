import type { CartInput, Locale } from '../lib/catalog.ts';
import { normalizeCode } from '../lib/discount.ts';

const KEY = 'designmusic.discount.v1';
export type DiscountResult = { code: string; percent: number; amountOff: number; subtotal: number; maxOff: number | null };
class DiscountStore {
  code = $state('');
  result = $state<DiscountResult | null>(null);
  error = $state('');
  checking = $state(false);
  justSaved = $state('');
  sequence = 0;
  init() {
    try { this.code = normalizeCode(localStorage.getItem(KEY)) ?? ''; } catch { /* the code can be typed again */ }
    // Links in emails carry the code: /product?discount=SAVE10
    const url = new URL(window.location.href);
    if (!url.searchParams.has('discount')) return;
    const code = normalizeCode(url.searchParams.get('discount'));
    url.searchParams.delete('discount');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    if (code) { this.set(code); this.justSaved = code; }
  }
  set(code: string) {
    this.sequence++; this.code = code; this.result = null; this.error = ''; this.checking = false;
    try { if (code) localStorage.setItem(KEY, code); else localStorage.removeItem(KEY); } catch { /* kept for this page only */ }
  }
  // The server works out the saving; the browser only shows it.
  async refresh(items: CartInput[], locale: Locale) {
    const sequence = ++this.sequence;
    this.result = null; this.error = '';
    if (!this.code || !items.length) { this.checking = false; return; }
    this.checking = true;
    try {
      const response = await fetch('/api/discount', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ code: this.code, locale, items: items.map(({ productId, variant, options, quantity }) => ({ productId, variant, options, quantity })) }) });
      const data = await response.json().catch(() => ({}));
      if (sequence !== this.sequence) return;
      if (response.ok) this.result = data;
      else this.error = response.status === 401 || response.status === 403 ? 'signIn' : typeof data.error === 'string' && data.error.startsWith('discount_') ? data.error : 'failed';
    } catch { if (sequence === this.sequence) this.error = 'failed'; }
    if (sequence === this.sequence) this.checking = false;
  }
}
export const discount = new DiscountStore();
