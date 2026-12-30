import type { APIRoute } from 'astro';
import { resetPassword } from '../../lib/server/email-auth.ts';
import { errorResponse, jsonResponse, readSameOriginJson } from '../../lib/server/http.ts';

export const prerender = false;
export function createResetPasswordHandler(reset: (body: Record<string, unknown>) => Promise<{ email: string }> = resetPassword) {
  return async (request: Request): Promise<Response> => {
    try { return jsonResponse(await reset(await readSameOriginJson(request, 8192))); }
    catch (error) { return errorResponse(error); }
  };
}
const handler = createResetPasswordHandler();
export const POST: APIRoute = ({ request }) => handler(request);
