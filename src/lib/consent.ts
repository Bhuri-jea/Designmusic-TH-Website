// Member consent: accepting the terms (required) and receiving promotional email (optional, never pre-ticked).
// Change TERMS_VERSION when the terms or privacy policy change in a way members must accept again.
export const TERMS_VERSION = '2026-12-22';
export const CONSENT_LOCALES = ['en', 'th', 'ja', 'zh-CN'] as const;
export type ConsentLocale = (typeof CONSENT_LOCALES)[number];
export type ConsentFields = { termsVersion?: string | null; termsAcceptedAt?: string | null; marketingOptIn?: boolean };
export type ConsentSummary = { termsAccepted: boolean; marketingOptIn: boolean };

export const needsConsent = (fields: ConsentFields): boolean => fields.termsVersion !== TERMS_VERSION;
export function consentSummary(fields: ConsentFields): ConsentSummary {
  const termsAccepted = !needsConsent(fields);
  return { termsAccepted, marketingOptIn: termsAccepted && fields.marketingOptIn === true };
}

const isLocale = (value: unknown): value is ConsentLocale => CONSENT_LOCALES.includes(value as ConsentLocale);
const onlyKeys = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).length === keys.length && keys.every(key => key in value);

export function parseConsentBody(value: unknown): { marketing: boolean; termsVersion: string; locale: ConsentLocale } | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!onlyKeys(v, ['acceptTerms', 'marketing', 'termsVersion', 'locale'])) return null;
  if (v.acceptTerms !== true || typeof v.marketing !== 'boolean' || typeof v.termsVersion !== 'string' || !isLocale(v.locale)) return null;
  return { marketing: v.marketing, termsVersion: v.termsVersion, locale: v.locale };
}
export function parseMarketingBody(value: unknown): { marketing: boolean; locale: ConsentLocale } | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!onlyKeys(v, ['marketing', 'locale']) || typeof v.marketing !== 'boolean' || !isLocale(v.locale)) return null;
  return { marketing: v.marketing, locale: v.locale };
}

const localized = (path: string, locale: ConsentLocale) => (locale === 'en' ? path : `/${locale}${path}`);
export const consentPath = (locale: ConsentLocale, returnTo: string) => `${localized('/consent', locale)}?returnTo=${encodeURIComponent(returnTo)}`;

export const isUnsubscribeToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

// `page` goes in the email body; `oneClick` goes in the List-Unsubscribe header (mail apps POST to it).
export function unsubscribeLinks(origin: string, token: string, locale: ConsentLocale) {
  return { page: `${origin}${localized('/unsubscribe', locale)}?token=${token}`, oneClick: `${origin}/api/unsubscribe?token=${token}` };
}
