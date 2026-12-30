import type { APIRoute } from 'astro';
import { sendEmailLink } from '../../lib/server/email-auth.ts';
import { errorResponse, jsonResponse, readSameOriginJson } from '../../lib/server/http.ts';
import { verifyTurnstile, visitorIp } from '../../lib/server/turnstile.ts';

// Sends a link for choosing a new password, or a new confirmation link. The answer never tells whether an account exists.
export const prerender = false;
export function createEmailLinkHandler(send: (body: Record<string, unknown>, locale: string) => Promise<void> = sendEmailLink, captcha: (token: unknown, request: Request) => Promise<void> = (token, request) => verifyTurnstile(token, visitorIp(request))) {
  return async (request: Request): Promise<Response> => {
    try {
      const { captchaToken, ...body } = await readSameOriginJson(request, 8192);
      await captcha(captchaToken, request);
      await send(body, typeof body.locale === 'string' ? body.locale : 'en');
      return jsonResponse({ ok: true });
    } catch (error) { return errorResponse(error); }
  };
}
const handler = createEmailLinkHandler();
export const POST: APIRoute = ({ request }) => handler(request);
