export const PRODUCTION_ORIGIN = 'https://designmusic-th.com';
const LANGS = ['en', 'th', 'ja', 'zh-CN'] as const;
type Lang = (typeof LANGS)[number];

// Pages that exist in every language. The legal page exists only once, without a language prefix.
const TRANSLATED_PAGES = ['/', '/about', '/product', '/repair-services', '/booking'] as const;
const LEGAL_PAGES = ['/policies'] as const;
const PRIVATE_ROUTE = /^\/(login|signup|profile|success|cancel|cart-cancelled|admin|consent|unsubscribe|pay)(\/|$)/;
const PRIVATE_AREAS = ['/admin', '/profile', '/login', '/signup', '/success', '/cancel', '/cart-cancelled', '/consent', '/unsubscribe', '/pay'];

export type AlternateLink = { hreflang: string; href: string };

export function siteOrigin(env: (name: string) => string | undefined): string {
  const value = env('APP_ORIGIN')?.trim().replace(/\/+$/, '');
  return value && /^https:\/\/[^/]+$/.test(value) && !/localhost|127\.0\.0\.1/.test(value) ? value : PRODUCTION_ORIGIN;
}

const withLang = (route: string, lang: Lang) => (lang === 'en' ? route : `/${lang}${route === '/' ? '' : route}`);
const stripLang = (pathname: string) => pathname.replace(/^\/(th|ja|zh-CN)(?=\/|$)/, '') || '/';
const escapeXml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function isPrivateRoute(route: string): boolean {
  return PRIVATE_ROUTE.test(route);
}

export function canonicalHref(origin: string, pathname: string): string {
  return origin + (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname);
}

export function alternateLinks(origin: string, pathname: string): AlternateLink[] {
  const route = stripLang(pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname);
  if (!(TRANSLATED_PAGES as readonly string[]).includes(route) && !route.startsWith('/product/')) return [];
  return [...LANGS.map((lang) => ({ hreflang: lang, href: origin + withLang(route, lang) })), { hreflang: 'x-default', href: origin + route }];
}

export function buildSitemap(origin: string, productSlugs: string[]): string {
  const routes = [...TRANSLATED_PAGES, ...productSlugs.map((slug) => `/product/${slug}`)];
  const entries = routes.flatMap((route) => LANGS.map((lang) => {
    const loc = origin + withLang(route, lang);
    const links = alternateLinks(origin, withLang(route, lang)).map((l) => `<xhtml:link rel="alternate" hreflang="${l.hreflang}" href="${escapeXml(l.href)}"/>`).join('');
    return `<url><loc>${escapeXml(loc)}</loc>${links}</url>`;
  }));
  const legal = LEGAL_PAGES.map((route) => `<url><loc>${escapeXml(origin + route)}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${[...entries, ...legal].join('\n')}\n</urlset>\n`;
}

export function buildRobots(origin: string): string {
  const disallow = ['', '/th', '/ja', '/zh-CN'].flatMap((prefix) => PRIVATE_AREAS.map((area) => `Disallow: ${prefix}${area}\n`));
  return `User-agent: *\nAllow: /\n${disallow.join('')}Disallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
}
