import { instruments, isCustomRepairService } from './booking.ts';
import type { Locale } from './catalog.ts';

export const REPAIR_INSTRUMENTS = instruments;
export const REPAIR_SERVICES = ['basic', 'standard', 'overhaul'] as const;
export const REPAIR_MAX_PRICE_THB = 10_000_000;
export const REPAIR_MAX_DETAIL_LENGTH = 2000;
export type RepairInstrument = typeof REPAIR_INSTRUMENTS[number];
export type RepairService = typeof REPAIR_SERVICES[number] | `custom-${string}`;
export { isCustomRepairService };
export const REPAIR_MAX_NAME_LENGTH = 100;
export type RepairGuideEntry = {
  instrument: RepairInstrument;
  service: RepairService;
  referencePriceThb: number | null;
  details: Partial<Record<Locale, string>>;
  version: number;
  names?: Partial<Record<Locale, string>>;
  visible?: boolean;
  deleted?: boolean;
  popular?: boolean;
};

const basePrices = { basic: 1000, standard: 3500, overhaul: 5000 };

// Version zero represents a legacy estimate with no saved override.
export function defaultRepairGuide(): RepairGuideEntry[] {
  // The clarinet only offers the services listed under Admin > Repair guide, never the built-in ones.
  return REPAIR_INSTRUMENTS.filter(instrument => instrument !== 'clarinet').flatMap(instrument => {
    const multiplier = instrument === 'tenor' ? 1.2 : instrument === 'baritone' ? 1.5 : 1;
    return REPAIR_SERVICES.filter(service => !(instrument === 'bassoon' && service === 'basic'))
      .map(service => ({
        instrument, service, referencePriceThb: basePrices[service] * multiplier, details: {}, version: 0,
        // The saxophone Standard card has always carried the Popular badge, so it stays until the owner chooses otherwise.
        ...((SAXOPHONE_REPAIR_INSTRUMENTS as readonly string[]).includes(instrument) && service === 'standard' ? { popular: true } : {}),
      }));
  });
}
export const SAXOPHONE_REPAIR_INSTRUMENTS = ['soprano', 'alto', 'tenor', 'baritone'] as const;

export type RepairSelection = Pick<RepairGuideEntry, 'instrument' | 'service'>;

export function getRepairSelection(params: URLSearchParams): RepairSelection {
  const instrument = REPAIR_INSTRUMENTS.find(value => value === params.get('instrument')) ?? 'alto';
  const candidate = params.get('service');
  const requestedService = isCustomRepairService(candidate) ? candidate : REPAIR_SERVICES.find(value => value === candidate) ?? 'basic';
  const service = instrument === 'bassoon' && requestedService === 'basic' ? 'standard' : requestedService;
  return { instrument, service };
}

export function repairBookingHref(lang: Locale, { instrument, service }: RepairSelection): string {
  const prefix = lang === 'en' ? '' : '/' + lang;
  return prefix + '/booking?' + new URLSearchParams({ instrument, service });
}

// The starting price as shown on a card's booking button; null when the price depends on an assessment.
export function repairPriceLabel(lang: Locale, price: number | null | undefined): string | null {
  if (price == null) return null;
  const amount = new Intl.NumberFormat(lang).format(price) + ' THB';
  return { en: 'Start from ' + amount, th: 'เริ่มต้น ' + amount, ja: amount + ' 〜', 'zh-CN': '起价 ' + amount }[lang];
}

export function repairServiceHref(lang: Locale, selection: RepairSelection): string {
  const prefix = lang === 'en' ? '' : '/' + lang;
  const { instrument, service } = selection;
  if (instrument === 'other') return isCustomRepairService(service)
    ? prefix + '/repair-services#other-' + service
    : repairBookingHref(lang, selection);
  if (instrument === 'bassoon') return prefix + '/repair-services#bassoon-' + service;
  return prefix + '/repair-services?instrument=' + instrument + '#saxophone-' + service;
}

export function localizedRepairName(names: RepairGuideEntry['names'], lang: Locale): string | undefined {
  return names?.[lang] ?? names?.th ?? names?.en ?? names?.ja ?? names?.['zh-CN'];
}

export function repairGuideEditHref(lang: Locale, { instrument, service }: RepairSelection): string {
  const prefix = lang === 'th' ? '/th' : '';
  return prefix + '/admin/repair-guide?' + new URLSearchParams({ instrument, service });
}

// Lowest price first; a quote-only service (no price) goes last. Array.sort is stable, so equal prices keep their order.
export function sortRepairByPrice<T extends { referencePriceThb: number | null }>(entries: readonly T[]): T[] {
  const rank = (entry: T) => entry.referencePriceThb ?? Number.POSITIVE_INFINITY;
  return [...entries].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) < rank(b) ? -1 : 1));
}

// Position of a service among one instrument's services in a price-sorted guide; a missing service sorts after all of them.
export function repairDisplayOrder(guide: readonly RepairSelection[], instrument: RepairInstrument, service: RepairService): number {
  const index = guide.filter(entry => entry.instrument === instrument).findIndex(entry => entry.service === service);
  return index === -1 ? 999 : index;
}

export function isPopularRepair(guide: readonly (RepairSelection & { popular?: boolean })[], instrument: RepairInstrument, service: RepairService): boolean {
  return guide.some(entry => entry.instrument === instrument && entry.service === service && entry.popular === true);
}
