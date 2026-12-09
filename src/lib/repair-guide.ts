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
