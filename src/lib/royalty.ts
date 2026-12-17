// Revenue-share maths ("ส่วนแบ่ง"). All money is whole satang (THB minor units).
// Each person (payee) has one owner-typed formula per product; see share-formula.ts for the language.
import { compileFormula, FORMULA_MAX_LENGTH, type FormulaVars } from './share-formula.ts';

export type ShareRule = { payeeId: string; productId: string; active: boolean; formula: string };
export type Payee = { id: string; name: string; active: boolean };
export type RoyaltyInput = {
  grossThbMinor: number; feeThbMinor: number; orderTotalMinor: number; shippingMinor: number;
  lines: { productId: string; quantity: number; lineTotalMinor: number }[]; rules: ShareRule[];
};
export type RoyaltyFlag = 'negative_line' | 'formula_error';
export type RoyaltyLine = { productId: string; shareMinor: number; royaltyMinor: number; flags: RoyaltyFlag[] };
export type RoyaltyResult = { baseMinor: number; shippingThbMinor: number; lines: RoyaltyLine[]; totalMinor: number };

// The first person, created by the migration, who owns the rules that existed before there were several people.
export const DEFAULT_PAYEE_ID = '00000000-0000-4000-8000-000000000001';
export const SHARE_RULE_DEFAULTS: ShareRule[] = [
  { payeeId: DEFAULT_PAYEE_ID, productId: 'shakuhachi', active: true, formula: 'max(0, (share - 1500 * qty) * 13 / 30) + 400 * qty' },
  { payeeId: DEFAULT_PAYEE_ID, productId: 'shakuhachi-mouthpiece', active: true, formula: 'max(0, (share - 150 * qty) * 13 / 30)' },
];

// base = Stripe THB gross - Stripe fee - shipping (converted at the order's own rate).
// Each line gets base x its price share; that person's formula for the product then gives the line's amount in baht.
// `rules` are the rules of ONE person. A formula that is negative pays 0 (negative_line); one that cannot be worked out pays 0 (formula_error).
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
    const compiled = compileFormula(rule.formula);
    const vars: FormulaVars = { share: shareMinor / 100, qty: line.quantity, base: baseMinor / 100, fee: feeThbMinor / 100, shipping: shippingThbMinor / 100, gross: grossThbMinor / 100 };
    const baht = compiled.ok ? compiled.run(vars) : NaN;
    if (!Number.isFinite(baht)) return { productId: line.productId, shareMinor: Math.round(shareMinor), royaltyMinor: 0, flags: ['formula_error'] };
    const royalty = Math.max(0, baht * 100);
    raw += royalty;
    return { productId: line.productId, shareMinor: Math.round(shareMinor), royaltyMinor: Math.round(royalty), flags: baht < 0 ? ['negative_line'] : [] };
  });
  return { baseMinor, shippingThbMinor, lines: out, totalMinor: Math.round(raw) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const hasOnly = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every(key => keys.includes(key));
const SAMPLE: FormulaVars = { share: 10_000, qty: 1, base: 10_000, fee: 300, shipping: 0, gross: 10_300 };

// Syntax, known names, and a finite answer for a typical order; null when any of that fails.
export function validateRule(value: unknown): ShareRule | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!hasOnly(v, ['payeeId', 'productId', 'active', 'formula'])) return null;
  if (!isUuid(v.payeeId) || typeof v.productId !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.productId) || typeof v.active !== 'boolean') return null;
  if (typeof v.formula !== 'string') return null;
  const formula = v.formula.trim();
  if (formula.length > FORMULA_MAX_LENGTH) return null;
  const compiled = compileFormula(formula);
  if (!compiled.ok || !Number.isFinite(compiled.run(SAMPLE))) return null;
  return { payeeId: v.payeeId, productId: v.productId, active: v.active, formula };
}

export function validatePayee(value: unknown): { id?: string; name: string; active: boolean } | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!hasOnly(v, ['id', 'name', 'active']) || typeof v.active !== 'boolean' || typeof v.name !== 'string') return null;
  if (v.id !== undefined && !isUuid(v.id)) return null;
  const name = v.name.trim();
  if (name.length < 1 || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return null;
  return v.id === undefined ? { name, active: v.active } : { id: v.id, name, active: v.active };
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
