import type { APIRoute } from 'astro';
import { createConsentHandlers } from '../../lib/server/consent';
export const prerender = false;
const handlers = createConsentHandlers();
export const PUT: APIRoute = ({ request }) => handlers.marketing(request);
