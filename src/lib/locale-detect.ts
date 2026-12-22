export type Lang = 'en' | 'th' | 'ja' | 'zh-CN';
export type RedirectInput = { method: string; pathname: string; search: string; cookieHeader: string | null; country: string | null; userAgent: string | null };
export const LANG_COOKIE = 'dm_lang';

const COUNTRY_LANG: Record<string, Lang> = { TH: 'th', CN: 'zh-CN', JP: 'ja' };
const LANGS: readonly string[] = ['en', 'th', 'ja', 'zh-CN'];
const LOCALIZED = /^\/(th|ja|zh-CN)(\/|$)/;
// Technical paths, plus the legal pages, which exist only without a language prefix (see switchLocale).
const TECHNICAL = /^\/(api|admin|_astro|_image|login|consent|unsubscribe|pay|\.well-known|policies|privacy|terms|shipping-returns|404)(\/|$)/;
const FILE = /\/[^/]*\.[A-Za-z0-9]+$/;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|lighthouse/i;

export function parseLangCookie(cookieHeader: string | null): Lang | null {
  for (const part of (cookieHeader ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === LANG_COOKIE) { const value = rest.join('='); return LANGS.includes(value) ? value as Lang : null; }
  }
  return null;
}

export function langCookieValue(lang: Lang): string {
  return `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

// Where an English (unprefixed) page request should go instead, or null to serve it as is.
export function localeRedirect(input: RedirectInput): string | null {
  const { method, pathname, search, cookieHeader, country, userAgent } = input;
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (!userAgent || BOT.test(userAgent)) return null;
  if (LOCALIZED.test(pathname) || TECHNICAL.test(pathname) || FILE.test(pathname)) return null;
  const lang = parseLangCookie(cookieHeader) ?? COUNTRY_LANG[(country ?? '').toUpperCase()] ?? 'en';
  if (lang === 'en') return null;
  return `/${lang}${pathname === '/' ? '' : pathname}${search}`;
}
