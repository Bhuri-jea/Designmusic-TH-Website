import type { APIRoute } from 'astro';
import { previewDiscount } from '../../lib/server/discounts';
import { errorResponse, jsonResponse, readSameOriginJson } from '../../lib/server/http';
export const prerender = false;
export const POST: APIRoute = async ({ request }) => {
  try { return jsonResponse(await previewDiscount(request, await readSameOriginJson(request, 16384))); }
  catch (error) { return errorResponse(error); }
};
