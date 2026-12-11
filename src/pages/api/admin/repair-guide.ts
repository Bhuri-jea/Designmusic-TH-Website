import type { APIRoute } from 'astro';
import { createRepairGuideHandlers } from '../../../lib/server/repair-guide.ts';

export const prerender = false;
const handlers = createRepairGuideHandlers();
export const GET: APIRoute = ({ request }) => handlers.get(request);
export const PATCH: APIRoute = ({ request }) => handlers.patch(request);
export const DELETE: APIRoute = ({ request }) => handlers.delete(request);
