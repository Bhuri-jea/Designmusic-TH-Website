import type { APIRoute } from 'astro';
import { buildSitemap, siteOrigin } from '../lib/seo';
import { getEnv } from '../lib/server/env';
import { publishedCatalog } from '../lib/server/catalog-public';

export const prerender = false;
export const GET: APIRoute = async () => {
  // Draft products are not published, so they never appear. If the catalog is unreachable the fixed pages still list.
  const slugs = await publishedCatalog('en').then((products) => products.map((product) => product.slug), () => [] as string[]);
  return new Response(buildSitemap(siteOrigin(getEnv), slugs), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
  });
};
