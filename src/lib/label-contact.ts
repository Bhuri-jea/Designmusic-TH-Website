// Printed on the parcel label: a phone number for every delivery, plus an email outside Thailand (default: the account's).
import { validBookingPhone } from './booking.ts';
export type LabelContact = { phone: string; email?: string };
export const validLabelPhone = (value: unknown): value is string => validBookingPhone(value);
export const validLabelEmail = (value: string) => value.length <= 320 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
export function labelContact(input: unknown, accountEmail: string, country: string): LabelContact | null {
  const domestic = country === 'TH';
  if (typeof input !== 'object' || input === null || Array.isArray(input) || Object.keys(input).sort().join() !== (domestic ? 'phone' : 'email,phone')) return null;
  const { phone, email } = input as Record<string, unknown>;
  if (!validLabelPhone(phone)) return null;
  if (domestic) return { phone: phone.trim() };
  if (typeof email !== 'string') return null;
  const chosen = email.trim() || accountEmail;
  return validLabelEmail(chosen) ? { phone: phone.trim(), email: chosen } : null;
}
