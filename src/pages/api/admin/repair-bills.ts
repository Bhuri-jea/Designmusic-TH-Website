import type { APIRoute } from 'astro';
import { createBillHandlers } from '../../../lib/server/repair-bills';
export const prerender = false;
const handlers = createBillHandlers();
export const GET: APIRoute = ({ request }) => handlers.list(request);
export const PUT: APIRoute = ({ request }) => handlers.create(request);
export const POST: APIRoute = ({ request }) => handlers.act(request);
