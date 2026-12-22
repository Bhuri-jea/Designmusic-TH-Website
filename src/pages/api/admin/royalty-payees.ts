import type { APIRoute } from 'astro';
import { createRoyaltyHandlers } from '../../../lib/server/royalty';
export const prerender = false;
const handlers = createRoyaltyHandlers();
export const PUT: APIRoute = ({ request }) => handlers.payeeSave(request);
export const DELETE: APIRoute = ({ request }) => handlers.payeeDelete(request);
