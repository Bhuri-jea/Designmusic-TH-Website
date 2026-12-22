import type { APIRoute } from 'astro';
import { createMarketingHandlers } from '../../../lib/server/marketing';
export const prerender = false;
const handlers = createMarketingHandlers();
export const GET: APIRoute = ({ request }) => handlers.list(request);
export const PUT: APIRoute = ({ request }) => handlers.save(request);
export const POST: APIRoute = ({ request }) => handlers.act(request);
