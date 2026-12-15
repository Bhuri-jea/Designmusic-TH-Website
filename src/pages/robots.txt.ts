import type { APIRoute } from 'astro';
import { buildRobots, siteOrigin } from '../lib/seo';
import { getEnv } from '../lib/server/env';

export const prerender = false;
export const GET: APIRoute = () => new Response(buildRobots(siteOrigin(getEnv)), {
  headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
});
