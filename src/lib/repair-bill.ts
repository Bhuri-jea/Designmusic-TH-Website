// Repair bills: a payment link the shop makes for one repair. Amounts are in the smallest unit (satang, cent, yen).
import { applyDiscount, bangkokTime, type Discount } from './discount.ts';
import type { CatalogLine, Currency, Locale } from './catalog.ts';

export type BillItem = { description: string; unitAmount: number; quantity: number };
export type BillInput = { customerName: string; customerEmail: string | null; locale: Locale; currency: Currency; items: BillItem[]; note: string; dueAt: string | null; allowCode: boolean };
export type Bill = {
  id: string; number: number; token: string; customerName: string; customerEmail: string | null; locale: Locale; currency: Currency; items: BillItem[]; note: string;
  dueAt: string | null; allowCode: boolean; status: 'open' | 'paid' | 'canceled'; subtotal: number; discountCode: string | null; discountPercent: number | null; discountAmount: number; total: number;
  attempt: number; sessionId: string | null; paymentIntentId: string | null; paidAt: string | null; paidAmount: number | null; refundedAmount: number; needsReview: boolean; emailedAt: string | null; createdAt: string;
};
export type PublicBill = Pick<Bill, 'customerName' | 'locale' | 'currency' | 'items' | 'note' | 'dueAt' | 'allowCode' | 'status' | 'subtotal' | 'total' | 'paidAt' | 'refundedAmount'> & { number: string; pastDue: boolean; discount: { code: string; percent: number; amount: number } | null };

export const BILL_CURRENCIES: Currency[] = ['thb', 'usd', 'jpy'];
// Stripe refuses card payments below these amounts.
export const MINIMUM: Record<Currency, number> = { thb: 1000, usd: 50, jpy: 50 };
const MAXIMUM = 99_999_999;
const TOKEN = /^[A-Za-z0-9_-]{32}$/;
export const isBillToken = (value: unknown): value is string => typeof value === 'string' && TOKEN.test(value);
export const billNumber = (number: number) => 'R-' + String(number).padStart(5, '0');
export const billPath = (token: string, locale: Locale) => `${locale === 'en' ? '' : '/' + locale}/pay/${token}`;
export const billSubtotal = (items: BillItem[]) => items.reduce((sum, item) => sum + item.unitAmount * item.quantity, 0);
export const billMoney = (amount: number, currency: Currency, locale: string) => new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: currency === 'jpy' ? 0 : 2 }).format(amount / (currency === 'jpy' ? 1 : 100));

// "1,250.50" typed by the admin -> 125050 satang; null when it is not a price.
export function toMinor(value: string | number, currency: Currency): number | null {
  const text = String(value ?? '').replace(/,/g, '').trim();
  if (!(currency === 'jpy' ? /^\d{1,8}$/ : /^\d{1,7}(\.\d{1,2})?$/).test(text)) return null;
  return Math.round(Number(text) * (currency === 'jpy' ? 1 : 100));
}

const KEYS = ['customerName', 'customerEmail', 'locale', 'currency', 'items', 'note', 'dueOn', 'allowCode'];
const oneLine = (value: unknown, max: number) => typeof value === 'string' && value.trim() && value.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(value.trim()) ? value.trim() : null;
export function validateBill(input: unknown, now: number): BillInput | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (Object.keys(value).sort().join() !== [...KEYS].sort().join()) return null;
  const customerName = oneLine(value.customerName, 120), dueAt = bangkokTime(value.dueOn, '23:59:59');
  const email = value.customerEmail === null || value.customerEmail === '' ? null : typeof value.customerEmail === 'string' ? value.customerEmail.trim() : undefined;
  if (!customerName || email === undefined || (email !== null && (email.length > 320 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)))) return null;
  if (!['en', 'th', 'ja', 'zh-CN'].includes(String(value.locale)) || !BILL_CURRENCIES.includes(value.currency as Currency) || typeof value.allowCode !== 'boolean') return null;
  if (dueAt === undefined || (dueAt && Date.parse(dueAt) <= now)) return null;
  if (typeof value.note !== 'string' || value.note.length > 1000 || !Array.isArray(value.items) || !value.items.length || value.items.length > 20) return null;
  const items: BillItem[] = [];
  for (const raw of value.items as Record<string, unknown>[]) {
    const description = oneLine(raw?.description, 200);
    if (!description || Object.keys(raw).sort().join() !== 'description,quantity,unitAmount') return null;
    if (!Number.isSafeInteger(raw.unitAmount) || (raw.unitAmount as number) < 1 || !Number.isInteger(raw.quantity) || (raw.quantity as number) < 1 || (raw.quantity as number) > 99) return null;
    items.push({ description, unitAmount: raw.unitAmount as number, quantity: raw.quantity as number });
  }
  const currency = value.currency as Currency, subtotal = billSubtotal(items);
  if (subtotal < MINIMUM[currency] || subtotal > MAXIMUM) return null;
  return { customerName, customerEmail: email, locale: value.locale as Locale, currency, items, note: value.note.replace(/\r\n?/g, '\n').trim(), dueAt, allowCode: value.allowCode };
}

export function discountBill(items: BillItem[], discount: Discount) {
  const lines = items.map((item, i): CatalogLine => ({ sku: String(i), productId: 'repair', variant: '', options: {}, name: item.description, quantity: item.quantity, unitAmount: item.unitAmount }));
  const result = applyDiscount(lines, { ...discount, productSlugs: null });
  return { items: result.lines.map(line => ({ description: line.name, unitAmount: line.unitAmount, quantity: line.quantity })), total: result.subtotal, amountOff: result.amountOff };
}
