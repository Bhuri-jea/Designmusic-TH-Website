import type { Locale } from '../catalog.ts';
import { defaultRepairGuide, localizedRepairName, sortRepairByPrice, type RepairGuideEntry } from '../repair-guide.ts';
import { loadRepairGuide } from './repair-guide.ts';
import { SupabaseRequestError } from './supabase.ts';

export type PublicRepairEntry = Pick<RepairGuideEntry, 'instrument' | 'service' | 'referencePriceThb'> & {
  details: string | undefined;
  name?: string;
  popular?: true;
};

export async function getPublicRepairGuide(
  lang: Locale,
  load: () => Promise<RepairGuideEntry[]> = loadRepairGuide,
): Promise<PublicRepairEntry[]> {
  let entries: RepairGuideEntry[];
  try {
    entries = await load();
  } catch (error) {
    // Keep the existing guides during deployment until the settings table is available.
    if (!(error instanceof SupabaseRequestError) || !['PGRST205', '42P01'].includes(error.databaseCode ?? '')) {
      return [];
    }
    entries = defaultRepairGuide();
  }

  return sortRepairByPrice(entries.filter(entry => entry.visible !== false)).map(({ instrument, service, referencePriceThb, details, names, popular }) => ({
    instrument,
    service,
    referencePriceThb,
    details: details[lang],
    ...(popular ? { popular: true as const } : {}),
    ...(names && localizedRepairName(names, lang) ? { name: localizedRepairName(names, lang) } : {}),
  }));
}
