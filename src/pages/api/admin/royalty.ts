import type { APIRoute } from 'astro';
import { createRoyaltyHandlers } from '../../../lib/server/royalty';
export const prerender = false;
const handlers = createRoyaltyHandlers();
export const GET: APIRoute = ({ request }) => handlers.report(request);
export const POST: APIRoute = ({ request }) => handlers.settle(request);
