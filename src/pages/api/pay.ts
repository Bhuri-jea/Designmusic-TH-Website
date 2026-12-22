import type { APIRoute } from 'astro';
import { handlePublicBill } from '../../lib/server/repair-bills';
export const prerender = false;
export const GET: APIRoute = ({ request }) => handlePublicBill(request);
export const POST: APIRoute = ({ request }) => handlePublicBill(request);
