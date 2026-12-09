import { instruments } from './booking.ts';
import type { Locale } from './catalog.ts';

export const REPAIR_INSTRUMENTS = instruments;
export const REPAIR_SERVICES = ['basic', 'standard', 'overhaul'] as const;
export const REPAIR_MAX_PRICE_THB = 10_000_000;
export const REPAIR_MAX_DETAIL_LENGTH = 2000;
export type RepairInstrument = typeof REPAIR_INSTRUMENTS[number];
export type RepairService = typeof REPAIR_SERVICES[number];
export type RepairGuideEntry = {
  instrument: RepairInstrument;
  service: RepairService;
  referencePriceThb: number | null;
  details: Partial<Record<Locale, string>>;
  version: number;
};

const basePrices = { basic: 1000, standard: 3500, overhaul: 5000 };

// Version zero represents a legacy estimate with no saved override.
export function defaultRepairGuide(): RepairGuideEntry[] {
  return REPAIR_INSTRUMENTS.flatMap(instrument => {
    const multiplier = instrument === 'tenor' ? 1.2 : instrument === 'baritone' ? 1.5 : 1;
    return REPAIR_SERVICES.filter(service => !(instrument === 'bassoon' && service === 'basic'))
      .map(service => ({ instrument, service, referencePriceThb: basePrices[service] * multiplier, details: {}, version: 0 }));
  });
}
export const SAXOPHONE_REPAIR_INSTRUMENTS = ['soprano', 'alto', 'tenor', 'baritone'] as const;

export type RepairSelection = Pick<RepairGuideEntry, 'instrument' | 'service'>;

export function getRepairSelection(params: URLSearchParams): RepairSelection {
  const instrument = REPAIR_INSTRUMENTS.find(value => value === params.get('instrument')) ?? 'alto';
  const requestedService = REPAIR_SERVICES.find(value => value === params.get('service')) ?? 'basic';
  const service = instrument === 'bassoon' && requestedService === 'basic' ? 'standard' : requestedService;
  return { instrument, service };
}

export function repairBookingHref(lang: Locale, { instrument, service }: RepairSelection): string {
  const prefix = lang === 'en' ? '' : '/' + lang;
  return prefix + '/booking?' + new URLSearchParams({ instrument, service });
}

export function repairServiceHref(lang: Locale, selection: RepairSelection): string {
  const prefix = lang === 'en' ? '' : '/' + lang;
  const { instrument, service } = selection;
  if (instrument === 'other') return repairBookingHref(lang, selection);
  if (instrument === 'bassoon') return prefix + '/repair-services#bassoon-' + service;
  return prefix + '/repair-services?instrument=' + instrument + '#saxophone-' + service;
}

export function repairGuideEditHref(lang: Locale, { instrument, service }: RepairSelection): string {
  const prefix = lang === 'th' ? '/th' : '';
  return prefix + '/admin/repair-guide?' + new URLSearchParams({ instrument, service });
}
