// Shared rules for admin email campaigns (used by the admin API, the email builder and the admin page).
import { validateDesign, type Design } from './email-design.ts';

export const AUDIENCES = ['all', 'en', 'th', 'ja', 'zh-CN'] as const;
export type Audience = (typeof AUDIENCES)[number];
export const SUBJECT_MAX = 150;
export const BODY_MAX = 20000;
const MAX_DAYS_AHEAD = 90;
const PAST_GRACE_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CampaignInput = { id?: string; subject: string; audience: Audience; design: Design };
export type CampaignAction =
  | { action: 'test'; id: string }
  | { action: 'cancel'; id: string }
  | { action: 'schedule'; id: string; at: string | null; expectedCount: number };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const sameKeys = (value: Record<string, unknown>, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));

export function validateCampaign(input: unknown): CampaignInput | null {
  if (!isRecord(input) || !sameKeys(input, ['id', 'subject', 'audience', 'design'])) return null;
  const { id, subject, audience } = input;
  if (id !== undefined && (typeof id !== 'string' || !UUID.test(id))) return null;
  if (typeof subject !== 'string' || typeof audience !== 'string') return null;
  const cleanSubject = subject.trim();
  // A newline in the subject would let someone add mail headers.
  if (!cleanSubject || cleanSubject.length > SUBJECT_MAX || /[\r\n\u2028\u2029]/.test(cleanSubject)) return null;
  if (!(AUDIENCES as readonly string[]).includes(audience)) return null;
  const design = validateDesign(input.design);
  if (!design) return null;
  return { ...(id === undefined ? {} : { id }), subject: cleanSubject, audience: audience as Audience, design };
}

export function parseAction(input: unknown, now: number): CampaignAction | null {
  if (!isRecord(input) || typeof input.id !== 'string' || !UUID.test(input.id)) return null;
  const id = input.id;
  if (input.action === 'test' || input.action === 'cancel') {
    return sameKeys(input, ['action', 'id']) ? { action: input.action, id } : null;
  }
  if (input.action !== 'schedule' || !sameKeys(input, ['action', 'id', 'at', 'expectedCount']) || !('at' in input)) return null;
  const count = input.expectedCount;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return null;
  if (input.at === null) return { action: 'schedule', id, at: null, expectedCount: count };
  if (typeof input.at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(input.at)) return null;
  const time = Date.parse(input.at);
  if (!Number.isFinite(time) || time < now - PAST_GRACE_MS || time > now + MAX_DAYS_AHEAD * 86_400_000) return null;
  return { action: 'schedule', id, at: new Date(time).toISOString(), expectedCount: count };
}
