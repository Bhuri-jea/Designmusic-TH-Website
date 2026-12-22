import { quoteCart, type CatalogPrices, type Currency, type Locale } from '../catalog.ts';
import { applyDiscount, bangkokDay, normalizeCode, validateDiscount, type Discount, type DiscountInput, type DiscountRow } from '../discount.ts';
import { requireAdmin } from './admin.ts';
import { trustedSkusFromInventory } from './catalog-trust.ts';
import { requireCustomer } from './customer.ts';
import { loadExchangeRates, type ExchangeRates } from './exchange-rates.ts';
import { HttpError, errorResponse, jsonResponse, readSameOriginJson } from './http.ts';
import { rpc, select, SupabaseRequestError } from './supabase.ts';

type Checked = { state: string; code?: string; percent?: number; productSlugs?: string[] | null; maxOffBaht?: number | null; forProducts?: boolean; forRepair?: boolean } | null;
type Rpc = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
const STATES = ['not_found', 'not_started', 'expired', 'used_up', 'already_used'];

// Used by both the cart preview and the real checkout, so they can never disagree about a code.
// The owner sets the maximum in baht. Other currencies use the same daily rate as postage, without its 5% margin.
async function maximumFor(baht: number | null | undefined, currency: Currency, rates: () => Promise<ExchangeRates>): Promise<number | null> {
  if (baht === null || baht === undefined) return null;
  if (currency === 'thb') return baht * 100;
  let fx: ExchangeRates;
  try { fx = await rates(); } catch { throw new HttpError(503, 'discount_rate_unavailable'); }
  return Math.max(1, Math.floor(currency === 'usd' ? baht * 100 / fx.usdThb : baht / fx.jpyThb));
}
export async function requireDiscount(value: unknown, customerId: string, currency: Currency, call: Rpc = rpc, rates: () => Promise<ExchangeRates> = loadExchangeRates, target: 'products' | 'repair' = 'products'): Promise<Discount> {
  const code = normalizeCode(value);
  if (!code) throw new HttpError(409, 'discount_not_found');
  const found = await call<Checked>('check_discount_code', { p_code: code, p_customer_id: customerId });
  if (found?.state !== 'ok') throw new HttpError(409, 'discount_' + (found && STATES.includes(found.state) ? found.state : 'not_found'));
  if ((target === 'repair' ? found.forRepair : found.forProducts) === false) throw new HttpError(409, 'discount_no_items');
  if (!Number.isInteger(found.percent) || found.percent! < 1 || found.percent! > 90) throw new HttpError(503, 'service_unavailable');
  return { code: found.code!, percent: found.percent!, productSlugs: found.productSlugs ?? null, maxOff: await maximumFor(found.maxOffBaht, currency, rates) };
}

type PreviewDependencies = { customer: (request: Request) => Promise<{ id: string }>; inventory: () => Promise<any[]>; check?: (code: string, customerId: string) => Promise<Checked> };
export async function previewDiscount(request: Request, body: Record<string, unknown>, deps: PreviewDependencies = { customer: requireCustomer, inventory: () => select<any>('inventory', {}) }) {
  if (Object.keys(body).sort().join() !== 'code,items,locale') throw new HttpError(400, 'invalid_discount');
  const customer = await deps.customer(request);
  const check = deps.check;
  const inventory = await deps.inventory();
  const prices: CatalogPrices = {};
  for (const row of inventory) {
    const price: CatalogPrices[string] = {};
    if (Number.isInteger(row.price_usd_minor)) price.usd = row.price_usd_minor;
    if (Number.isInteger(row.price_jpy)) price.jpy = row.price_jpy;
    if (Number.isInteger(row.price_thb_minor)) price.thb = row.price_thb_minor;
    prices[row.sku] = price;
  }
  let quote;
  try { quote = await quoteCart({ items: body.items, locale: body.locale, prices, catalogSkus: trustedSkusFromInventory(inventory, body.locale as Locale) }); }
  catch { throw new HttpError(400, 'invalid_cart'); }
  const discount = await requireDiscount(body.code, customer.id, quote.currency, check ? (async (_name, args) => check(String(args.p_code), String(args.p_customer_id))) as Rpc : rpc);
  const result = applyDiscount(quote.lines, discount);
  if (!result.amountOff) throw new HttpError(409, 'discount_no_items');
  return { code: discount.code, percent: discount.percent, amountOff: result.amountOff, subtotal: result.subtotal, currency: quote.currency, maxOff: discount.maxOff ?? null };
}

type AdminDependencies = { authorize: (request: Request) => Promise<string>; list: () => Promise<DiscountRow[]>; save: (discount: DiscountInput, actor: string) => Promise<string>; remove: (id: string) => Promise<void> };
type DbRow = { id: string; code: string; percent: number; maxOffBaht: number | null; productSlugs: string[] | null; forProducts: boolean; forRepair: boolean; startsAt: string | null; endsAt: string | null; maxUses: number | null; oncePerCustomer: boolean; active: boolean; uses: number; state: DiscountRow['state'] };
const defaults: AdminDependencies = {
  authorize: request => requireAdmin(request),
  list: async () => (await rpc<DbRow[]>('admin_discount_codes', {})).map(({ startsAt, endsAt, ...row }) => ({ ...row, startsOn: bangkokDay(startsAt), endsOn: bangkokDay(endsAt) })),
  save: (d, actor) => rpc<string>('admin_save_discount_code', { p_id: d.id ?? null, p_code: d.code, p_percent: d.percent, p_max_off_baht: d.maxOffBaht, p_product_slugs: d.productSlugs, p_for_products: d.forProducts, p_for_repair: d.forRepair, p_starts_at: d.startsAt, p_ends_at: d.endsAt, p_max_uses: d.maxUses, p_once_per_customer: d.oncePerCustomer, p_active: d.active, p_actor: actor }),
  remove: async id => { await rpc('admin_delete_discount_code', { p_id: id }); },
};
export function createDiscountHandlers(deps: AdminDependencies = defaults) {
  const guarded = (action: (request: Request, actor: string) => Promise<Response>) => async (request: Request) => {
    try { return await action(request, await deps.authorize(request)); }
    catch (error) {
      if (error instanceof SupabaseRequestError && error.databaseCode === '23505') return errorResponse(new HttpError(409, 'discount_code_exists'));
      if (error instanceof SupabaseRequestError && error.databaseCode === '23503') return errorResponse(new HttpError(409, 'discount_code_used'));
      return errorResponse(error);
    }
  };
  return {
    list: guarded(async () => jsonResponse({ codes: await deps.list() })),
    save: guarded(async (request, actor) => {
      const discount = validateDiscount(await readSameOriginJson(request, 32768));
      if (!discount) throw new HttpError(400, 'invalid_discount');
      return jsonResponse({ id: await deps.save(discount, actor) });
    }),
    remove: guarded(async request => {
      const body = await readSameOriginJson(request);
      if (Object.keys(body).join() !== 'id' || typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) throw new HttpError(400, 'invalid_discount');
      await deps.remove(body.id);
      return jsonResponse({ ok: true });
    }),
  };
}
