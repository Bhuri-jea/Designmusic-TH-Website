import {
  defaultRepairGuide, REPAIR_INSTRUMENTS, isCustomRepairService, REPAIR_MAX_NAME_LENGTH,
  REPAIR_MAX_DETAIL_LENGTH, REPAIR_MAX_PRICE_THB, type RepairGuideEntry,
} from '../repair-guide.ts';
import type { Locale } from '../catalog.ts';
import { requireAdmin } from './admin.ts';
import { errorResponse, HttpError, jsonResponse, readSameOriginJson } from './http.ts';
import { rpc, select, SupabaseRequestError } from './supabase.ts';

const locales: Locale[] = ['en', 'ja', 'zh-CN', 'th'];
const defaults = defaultRepairGuide();

function parseEntry(value: unknown): RepairGuideEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !['details','instrument','referencePriceThb','service','version','names','visible','deleted','popular'].includes(key))) return null;
  const { instrument, service, referencePriceThb, version, details, names, visible, deleted, popular } = value as Record<string, unknown>;
  const pair = defaults.find(row => row.instrument === instrument && row.service === service);
  const customInstrument = isCustomRepairService(service) && REPAIR_INSTRUMENTS.find(id => id === instrument);
  if ((!pair && !customInstrument) || (visible !== undefined && typeof visible !== 'boolean') || (deleted !== undefined && typeof deleted !== 'boolean') || (popular !== undefined && typeof popular !== 'boolean') || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0
    || (referencePriceThb !== null && (typeof referencePriceThb !== 'number' || !Number.isInteger(referencePriceThb)
      || referencePriceThb < 1 || referencePriceThb > REPAIR_MAX_PRICE_THB))
    || !details || typeof details !== 'object' || Array.isArray(details)) return null;
  const clean: RepairGuideEntry['details'] = {};
  for (const [key, text] of Object.entries(details)) {
    if (!locales.includes(key as Locale) || typeof text !== 'string' || text.length > REPAIR_MAX_DETAIL_LENGTH
      || /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u.test(text)) return null;
    if (text.trim()) clean[key as Locale] = text.trim();
  }
  const cleanNames: NonNullable<RepairGuideEntry['names']> = {};
  if (names !== undefined) {
    if (!names || typeof names !== 'object' || Array.isArray(names)) return null;
    for (const [key, text] of Object.entries(names)) {
      if (!locales.includes(key as Locale) || typeof text !== 'string' || text.length > REPAIR_MAX_NAME_LENGTH
        || /[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(text)) return null;
      if (text.trim()) cleanNames[key as Locale] = text.trim();
    }
  }
  if (customInstrument && !Object.keys(cleanNames).length) return null;
  return { instrument: pair?.instrument ?? customInstrument as RepairGuideEntry['instrument'],
    service: pair?.service ?? service as RepairGuideEntry['service'], version, referencePriceThb, details: clean,
    ...(names === undefined ? {} : { names: cleanNames }), ...(visible === undefined ? {} : { visible }),
    ...(deleted === undefined ? {} : { deleted }), ...(popular === undefined ? {} : { popular }),
  };
}

async function readRows() {
  const columns = 'instrument,service,referencePriceThb:reference_price_thb,details,version';
  const notMissingColumn = (error: unknown) => !(error instanceof SupabaseRequestError) || !['42703', 'PGRST204'].includes(error.databaseCode ?? '');
  // A code-first deploy can still display existing estimates until the schema is updated.
  const tiers = [',names,visible,deleted,popular', ',names,visible,deleted', ',names,visible', ''];
  for (const [index, extra] of tiers.entries()) {
    try {
      return await select<unknown>('repair_guide', extra ? { select: columns + extra, order: 'service.asc', limit: '1000' } : { select: columns });
    } catch (error) {
      if (notMissingColumn(error) || index === tiers.length - 1) throw error;
    }
  }
  throw new Error('Unreachable');
}

export async function loadRepairGuide(read: () => Promise<unknown[]> = readRows): Promise<RepairGuideEntry[]> {
  const entries = defaultRepairGuide();
  for (const row of await read()) {
    const entry = parseEntry(row);
    if (!entry || !entry.version) throw new Error('Invalid stored repair guide');
    const index = entries.findIndex(e => e.instrument === entry.instrument && e.service === entry.service);
    if (index === -1) entries.push(entry);
    else {
      if (entries[index].version) throw new Error('Duplicate repair guide entry');
      // A row stored before the popular column existed keeps the legacy default.
      entries[index] = entry.popular === undefined && entries[index].popular !== undefined ? { ...entry, popular: entries[index].popular } : entry;
    }
  }
  return entries.filter(entry => !entry.deleted);
}

function saveEntry(entry: RepairGuideEntry) {
  return rpc<number>('admin_save_repair_service', {
    p_instrument: entry.instrument, p_service: entry.service, p_reference_price_thb: entry.referencePriceThb,
    p_details: entry.details, p_expected_version: entry.version,
    p_names: entry.names ?? {}, p_visible: entry.visible ?? true, p_popular: entry.popular ?? false,
  });
}

function removeEntry(entry: RepairGuideEntry) {
  return rpc<number>('admin_delete_repair_service', {
    p_instrument: entry.instrument, p_service: entry.service, p_expected_version: entry.version,
  });
}

type Dependencies = NonNullable<Parameters<typeof requireAdmin>[1]> & {
  load: () => Promise<RepairGuideEntry[]>;
  save: typeof saveEntry;
  remove?: typeof removeEntry;
};

export function createRepairGuideHandlers(deps?: Dependencies) {
  return {
    async get(request: Request) {
      try {
        await requireAdmin(request, deps);
        return jsonResponse({ entries: await (deps?.load ?? loadRepairGuide)() });
      } catch (error) { return errorResponse(error); }
    },
    async patch(request: Request) {
      try {
        await requireAdmin(request, deps);
        const entry = parseEntry(await readSameOriginJson(request, 50_000));
        if (!entry) throw new HttpError(400, 'invalid_repair_guide');
        const version = await (deps?.save ?? saveEntry)(entry);
        if (version === 0) throw new HttpError(409, 'repair_guide_changed');
        if (version !== entry.version + 1) throw new Error('Unexpected repair guide version');
        return jsonResponse({ entry: { ...entry, version } });
      } catch (error) { return errorResponse(error); }
    },
    async delete(request: Request) {
      try {
        await requireAdmin(request, deps);
        const entry = parseEntry(await readSameOriginJson(request, 50_000));
        if (!entry || (isCustomRepairService(entry.service) && entry.version < 1)) throw new HttpError(400, 'invalid_repair_guide');
        if (await (deps?.remove ?? removeEntry)(entry) === 0) throw new HttpError(409, 'repair_guide_changed');
        return jsonResponse({ ok: true });
      } catch (error) { return errorResponse(error); }
    },
  };
}
