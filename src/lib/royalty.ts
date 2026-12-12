// Royalty maths. All money is whole satang (THB minor units).
export type RoyaltyRule = {
  productId: string; active: boolean; deductionMinor: number; numerator: number; denominator: number; bonusMinor: number;
};
export type RoyaltyInput = {
  grossThbMinor: number; feeThbMinor: number; orderTotalMinor: number; shippingMinor: number;
  lines: { productId: string; quantity: number; lineTotalMinor: number }[]; rules: RoyaltyRule[];
};
export type RoyaltyLine = { productId: string; shareMinor: number; royaltyMinor: number; flags: 'negative_line'[] };
export type RoyaltyResult = { baseMinor: number; shippingThbMinor: number; lines: RoyaltyLine[]; totalMinor: number };

export const ROYALTY_RULE_DEFAULTS: RoyaltyRule[] = [
  { productId: 'shakuhachi', active: true, deductionMinor: 150_000, numerator: 13, denominator: 30, bonusMinor: 40_000 },
  { productId: 'shakuhachi-mouthpiece', active: true, deductionMinor: 15_000, numerator: 13, denominator: 30, bonusMinor: 0 },
];

// base = Stripe THB gross - Stripe fee - shipping (converted at the order's own rate).
// Each line gets base x its price share; the rule then applies per piece.
export function calculateRoyalty(input: RoyaltyInput): RoyaltyResult {
  const { grossThbMinor, feeThbMinor, orderTotalMinor, shippingMinor, lines, rules } = input;
  const shippingThbMinor = orderTotalMinor > 0 ? Math.round(shippingMinor * grossThbMinor / orderTotalMinor) : 0;
  const baseMinor = grossThbMinor - feeThbMinor - shippingThbMinor;
  const subtotal = orderTotalMinor - shippingMinor;
  let raw = 0;
  const out = lines.map((line): RoyaltyLine => {
    const shareMinor = subtotal > 0 ? baseMinor * line.lineTotalMinor / subtotal : 0;
    const rule = rules.find(r => r.active && r.productId === line.productId);
    if (!rule || line.lineTotalMinor <= 0 || subtotal <= 0) return { productId: line.productId, shareMinor: Math.round(shareMinor), royaltyMinor: 0, flags: [] };
    const variable = (shareMinor - rule.deductionMinor * line.quantity) * rule.numerator / rule.denominator;
    const royalty = Math.max(0, variable) + rule.bonusMinor * line.quantity;
    raw += royalty;
    return { productId: line.productId, shareMinor: Math.round(shareMinor), royaltyMinor: Math.round(royalty), flags: variable < 0 ? ['negative_line'] : [] };
  });
  return { baseMinor, shippingThbMinor, lines: out, totalMinor: Math.round(raw) };
}

const safeInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
export function validateRule(value: unknown): RoyaltyRule | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.productId !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.productId) || typeof v.active !== 'boolean') return null;
  if (!safeInt(v.deductionMinor) || v.deductionMinor < 0 || !safeInt(v.bonusMinor) || v.bonusMinor < 0) return null;
  if (!safeInt(v.numerator) || !safeInt(v.denominator) || v.denominator < 1 || v.numerator < 0 || v.numerator > v.denominator) return null;
  return { productId: v.productId, active: v.active, deductionMinor: v.deductionMinor, numerator: v.numerator, denominator: v.denominator, bonusMinor: v.bonusMinor };
}

// "1,500.25" -> 150025 satang; null when it is not a plain amount with at most two decimals.
export function bahtToMinor(text: string): number | null {
  const clean = text.trim().replace(/,/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || 0);
  return Number.isSafeInteger(minor) ? minor : null;
}
export function formatBaht(minor: number): string {
  return (minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Whole non-negative integers only: an empty box must not become 0.
export function parseWholeNumber(text: string): number | null {
  const clean = text.trim();
  if (!/^\d+$/.test(clean)) return null;
  const value = Number(clean);
  return Number.isSafeInteger(value) ? value : null;
}
// The settle endpoint takes at most 100 orders at a time.
export function pickReadyIds(rows: { orderId: string; status: string }[], max = 100): string[] {
  return rows.filter(row => row.status === 'ready').slice(0, max).map(row => row.orderId);
}
