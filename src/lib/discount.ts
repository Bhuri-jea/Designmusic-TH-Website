// Discount codes. A code takes a whole percentage off the price of each piece. Because the lower price is the
// price of the order line itself, order totals, Stripe, refunds, sales reports and revenue share stay correct.
import type { CatalogLine } from './catalog.ts';

export const PERCENT_MAX = 90;
export type Discount = { code: string; percent: number; productSlugs: string[] | null };
export type DiscountInput = Discount & { id?: string; startsAt: string | null; endsAt: string | null; maxUses: number | null; oncePerCustomer: boolean; active: boolean };
export type DiscountRow = Discount & { id: string; startsOn: string | null; endsOn: string | null; maxUses: number | null; oncePerCustomer: boolean; active: boolean; uses: number; state: 'ok' | 'off' | 'not_started' | 'expired' | 'used_up' };

export function normalizeCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9]{3,20}$/.test(code) ? code : null;
}

export function applyDiscount(lines: CatalogLine[], discount: Discount): { lines: CatalogLine[]; subtotal: number; amountOff: number } {
  const reduced = lines.map(line => discount.productSlugs && !discount.productSlugs.includes(line.productId) ? line
    : { ...line, unitAmount: Math.max(1, Math.round(line.unitAmount * (100 - discount.percent) / 100)) });
  const sum = (rows: CatalogLine[]) => rows.reduce((total, row) => total + row.unitAmount * row.quantity, 0);
  return { lines: reduced, subtotal: sum(reduced), amountOff: sum(lines) - sum(reduced) };
}

// "2026-12-31" is a whole day in Bangkok: it starts at 00:00 and ends at 23:59:59.
function bangkokTime(day: unknown, time: string): string | null | undefined {
  if (day === null) return null;
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const check = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 10) !== day) return undefined;
  return new Date(`${day}T${time}+07:00`).toISOString();
}
export const bangkokDay = (iso: string | null) => iso ? new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10) : null;

const KEYS = ['code', 'percent', 'productSlugs', 'startsOn', 'endsOn', 'maxUses', 'oncePerCustomer', 'active'];
export function validateDiscount(input: unknown): DiscountInput | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => key !== 'id' && !KEYS.includes(key)) || KEYS.some(key => !(key in value))) return null;
  if (value.id !== undefined && (typeof value.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.id))) return null;
  const code = normalizeCode(value.code), startsAt = bangkokTime(value.startsOn, '00:00:00'), endsAt = bangkokTime(value.endsOn, '23:59:59');
  const { percent, productSlugs, maxUses, oncePerCustomer, active } = value;
  if (!code || startsAt === undefined || endsAt === undefined || (startsAt && endsAt && startsAt >= endsAt)) return null;
  if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 1 || percent > PERCENT_MAX) return null;
  if (productSlugs !== null && (!Array.isArray(productSlugs) || !productSlugs.length || productSlugs.length > 200 || productSlugs.some(slug => typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{0,119}$/i.test(slug)))) return null;
  if (maxUses !== null && (typeof maxUses !== 'number' || !Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1_000_000)) return null;
  if (typeof oncePerCustomer !== 'boolean' || typeof active !== 'boolean') return null;
  return { ...(value.id ? { id: value.id as string } : {}), code, percent, productSlugs: productSlugs as string[] | null, startsAt, endsAt, maxUses: maxUses as number | null, oncePerCustomer, active };
}
