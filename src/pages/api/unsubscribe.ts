import type { APIRoute } from 'astro';
import { createConsentHandlers } from '../../lib/server/consent';
export const prerender = false;
const handlers = createConsentHandlers();
export const POST: APIRoute = ({ request }) => handlers.unsubscribe(request);
export const ALL: APIRoute = ({ request }) => handlers.unsubscribe(request);
