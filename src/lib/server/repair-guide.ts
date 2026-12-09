import {
  defaultRepairGuide, REPAIR_MAX_DETAIL_LENGTH, REPAIR_MAX_PRICE_THB, type RepairGuideEntry,
} from '../repair-guide.ts';
import type { Locale } from '../catalog.ts';
import { requireAdmin } from './admin.ts';
import { errorResponse, HttpError, jsonResponse, readSameOriginJson } from './http.ts';
import { rpc, select } from './supabase.ts';

const locales: Locale[] = ['en', 'ja', 'zh-CN', 'th'];
const defaults = defaultRepairGuide();

function parseEntry(value: unknown): RepairGuideEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== 'details,instrument,referencePriceThb,service,version') return null;
  const { instrument, service, referencePriceThb, version, details } = value as Record<string, unknown>;
  const pair = defaults.find(row => row.instrument === instrument && row.service === service);
  if (!pair || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0
    || (referencePriceThb !== null && (typeof referencePriceThb !== 'number' || !Number.isInteger(referencePriceThb)
      || referencePriceThb < 1 || referencePriceThb > REPAIR_MAX_PRICE_THB))
    || !details || typeof details !== 'object' || Array.isArray(details)) return null;
  const clean: RepairGuideEntry['details'] = {};
  for (const [key, text] of Object.entries(details)) {
    if (!locales.includes(key as Locale) || typeof text !== 'string' || text.length > REPAIR_MAX_DETAIL_LENGTH
      || /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u.test(text)) return null;
    if (text.trim()) clean[key as Locale] = text.trim();
  }
  return { ...pair, version, referencePriceThb, details: clean };
}

async function readRows() {
  return select<unknown>('repair_guide', {
    select: 'instrument,service,referencePriceThb:reference_price_thb,details,version',
  });
}

export async function loadRepairGuide(read: () => Promise<unknown[]> = readRows): Promise<RepairGuideEntry[]> {
  const entries = defaultRepairGuide();
  for (const row of await read()) {
    const entry = parseEntry(row);
    if (!entry || !entry.version) throw new Error('Invalid stored repair guide');
    const index = entries.findIndex(e => e.instrument === entry.instrument && e.service === entry.service);
    if (entries[index].version) throw new Error('Duplicate repair guide entry');
    entries[index] = entry;
  }
  return entries;
}

function saveEntry(entry: RepairGuideEntry) {
  return rpc<number>('admin_set_repair_guide', {
    p_instrument: entry.instrument, p_service: entry.service, p_reference_price_thb: entry.referencePriceThb,
    p_details: entry.details, p_expected_version: entry.version,
  });
}

type Dependencies = NonNullable<Parameters<typeof requireAdmin>[1]> & {
  load: () => Promise<RepairGuideEntry[]>;
  save: typeof saveEntry;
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
  };
}
