import type { APIRoute } from 'astro';
import { createRoyaltyHandlers } from '../../../lib/server/royalty';
export const prerender = false;
const handlers = createRoyaltyHandlers();
export const GET: APIRoute = ({ request }) => handlers.rulesList(request);
export const PUT: APIRoute = ({ request }) => handlers.ruleSave(request);
export const DELETE: APIRoute = ({ request }) => handlers.ruleDelete(request);
