import type {Locale} from '../lib/catalog';
export function getCurrentLang(url:URL):Locale {const first=url.pathname.split('/')[1];return ['ja','th','zh-CN'].includes(first)?first as Locale:'en';}
export function localizedPath(path:string,locale:Locale):string {return locale==='en'?path:'/'+locale+(path==='/'?'':path);}
export function getLocalizedPath(path:string,url:URL):string {return localizedPath(path.startsWith('/')?path:'/'+path,getCurrentLang(url));}
export function switchLocale(path:string,locale:Locale):string {const url=new URL(path,'https://local.invalid');let route=url.pathname.replace(/^\/(ja|th|zh-CN)(?=\/|$)/,'')||'/';if(['/privacy','/terms','/shipping-returns'].includes(route))return route;if(route==='/policies')return route+url.hash;const id=url.searchParams.get('order_id');return localizedPath(route,locale)+(['/success','/cancel','/cart-cancelled'].includes(route) && id && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)?'?order_id='+encodeURIComponent(id):'');}
// Where to return after signing in from the cart: the open shop page, otherwise the shop.
export function cartReturnPath(path:string,locale:Locale):string {const page=path.split(/[?#]/)[0];return /^\/(?:(?:ja|th|zh-CN)\/)?product(?:\/[a-z0-9-]+)?$/.test(page)?page:localizedPath('/product',locale);}
export function safeCallback(value: string | null, locale: Locale): string {
  const fallback = localizedPath('/profile', locale);
  if (!value || value.length > 300 || !value.startsWith('/') || value.startsWith('//') || /[\\\s]/.test(value)) return fallback;
  try {
    const url = new URL(value, 'https://local.invalid');
    if (url.origin !== 'https://local.invalid') return fallback;
    const admin = /^\/(?:th\/)?(admin(?:\/(?:products|shipping|repair-guide))?)$/.exec(url.pathname);
    if (admin) return localizedPath('/' + admin[1], locale === 'th' ? 'th' : 'en');
    if (!/^\/(?:ja\/|th\/|zh-CN\/)?(?:profile(?:\/(?:bookings|orders))?|booking|success|cancel|cart-cancelled|product(?:\/[a-z0-9-]+)?|pay\/[A-Za-z0-9_-]{32})$/.test(url.pathname)) return fallback;
    return switchLocale(value, locale);
  } catch {
    return fallback;
  }
}
