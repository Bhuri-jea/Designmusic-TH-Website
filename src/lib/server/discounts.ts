import { quoteCart, type CatalogPrices, type Locale } from '../catalog.ts';
import { applyDiscount, bangkokDay, normalizeCode, validateDiscount, type Discount, type DiscountInput, type DiscountRow } from '../discount.ts';
import { requireAdmin } from './admin.ts';
import { trustedSkusFromInventory } from './catalog-trust.ts';
import { requireCustomer } from './customer.ts';
import { HttpError, errorResponse, jsonResponse, readSameOriginJson } from './http.ts';
import { rpc, select, SupabaseRequestError } from './supabase.ts';

type Checked = { state: string; code?: string; percent?: number; productSlugs?: string[] | null } | null;
type Rpc = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
const STATES = ['not_found', 'not_started', 'expired', 'used_up', 'already_used'];

// Used by both the cart preview and the real checkout, so they can never disagree about a code.
export async function requireDiscount(value: unknown, customerId: string, call: Rpc = rpc): Promise<Discount> {
  const code = normalizeCode(value);
  if (!code) throw new HttpError(409, 'discount_not_found');
  const found = await call<Checked>('check_discount_code', { p_code: code, p_customer_id: customerId });
  if (found?.state !== 'ok') throw new HttpError(409, 'discount_' + (found && STATES.includes(found.state) ? found.state : 'not_found'));
  if (!Number.isInteger(found.percent) || found.percent! < 1 || found.percent! > 90) throw new HttpError(503, 'service_unavailable');
  return { code: found.code!, percent: found.percent!, productSlugs: found.productSlugs ?? null };
}

type PreviewDependencies = { customer: (request: Request) => Promise<{ id: string }>; inventory: () => Promise<any[]>; check?: (code: string, customerId: string) => Promise<Checked> };
export async function previewDiscount(request: Request, body: Record<string, unknown>, deps: PreviewDependencies = { customer: requireCustomer, inventory: () => select<any>('inventory', {}) }) {
  if (Object.keys(body).sort().join() !== 'code,items,locale') throw new HttpError(400, 'invalid_discount');
  const customer = await deps.customer(request);
  const check = deps.check;
  const discount = await requireDiscount(body.code, customer.id, check ? (async (_name, args) => check(String(args.p_code), String(args.p_customer_id))) as Rpc : rpc);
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
  const result = applyDiscount(quote.lines, discount);
  if (!result.amountOff) throw new HttpError(409, 'discount_no_items');
  return { code: discount.code, percent: discount.percent, amountOff: result.amountOff, subtotal: result.subtotal, currency: quote.currency };
}

type AdminDependencies = { authorize: (request: Request) => Promise<string>; list: () => Promise<DiscountRow[]>; save: (discount: DiscountInput, actor: string) => Promise<string>; remove: (id: string) => Promise<void> };
type DbRow = { id: string; code: string; percent: number; productSlugs: string[] | null; startsAt: string | null; endsAt: string | null; maxUses: number | null; oncePerCustomer: boolean; active: boolean; uses: number; state: DiscountRow['state'] };
const defaults: AdminDependencies = {
  authorize: request => requireAdmin(request),
  list: async () => (await rpc<DbRow[]>('admin_discount_codes', {})).map(({ startsAt, endsAt, ...row }) => ({ ...row, startsOn: bangkokDay(startsAt), endsOn: bangkokDay(endsAt) })),
  save: (d, actor) => rpc<string>('admin_save_discount_code', { p_id: d.id ?? null, p_code: d.code, p_percent: d.percent, p_product_slugs: d.productSlugs, p_starts_at: d.startsAt, p_ends_at: d.endsAt, p_max_uses: d.maxUses, p_once_per_customer: d.oncePerCustomer, p_active: d.active, p_actor: actor }),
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
