import type { APIRoute } from 'astro';
import { registerEmail } from '../../lib/server/email-auth.ts';
import { errorResponse, jsonResponse, readSameOriginJson } from '../../lib/server/http.ts';
import { verifyTurnstile, visitorIp } from '../../lib/server/turnstile.ts';

export const prerender = false;
export function createSignupHandler(register = registerEmail, captcha: (token: unknown, request: Request) => Promise<void> = (token, request) => verifyTurnstile(token, visitorIp(request))) {
  return async (request: Request): Promise<Response> => {
    try {
      const { captchaToken, ...body } = await readSameOriginJson(request);
      await captcha(captchaToken, request);
      await register(body, typeof body.locale === 'string' ? body.locale : 'en');
      return jsonResponse({ ok: true });
    } catch (error) { return errorResponse(error); }
  };
}
const signup = createSignupHandler();
export const POST: APIRoute = ({ request }) => signup(request);
