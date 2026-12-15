import { defineMiddleware } from 'astro:middleware';
import { localeRedirect } from './lib/locale-detect';

// First-time visitors on an English URL go to the language of their country (Vercel sets x-vercel-ip-country).
// A language chosen in the menu is saved in the dm_lang cookie and wins over the country.
export const onRequest = defineMiddleware((context, next) => {
  const { request, url } = context;
  const target = localeRedirect({
    method: request.method, pathname: url.pathname, search: url.search, cookieHeader: request.headers.get('cookie'),
    country: request.headers.get('x-vercel-ip-country'), userAgent: request.headers.get('user-agent'),
  });
  if (!target) return next();
  return new Response(null, { status: 302, headers: { Location: new URL(target, url).toString(), 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
});
