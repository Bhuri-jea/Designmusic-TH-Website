import type { APIRoute } from 'astro';
import { createDiscountHandlers } from '../../../lib/server/discounts';
export const prerender = false;
const handlers = createDiscountHandlers();
export const GET: APIRoute = ({ request }) => handlers.list(request);
export const PUT: APIRoute = ({ request }) => handlers.save(request);
export const DELETE: APIRoute = ({ request }) => handlers.remove(request);
