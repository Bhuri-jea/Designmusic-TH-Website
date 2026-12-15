import { getEnv } from './env.ts';
import { HttpError } from './http.ts';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

// Cloudflare Turnstile (free). Without TURNSTILE_SECRET_KEY the check is off, so the site works before the keys are set.
export async function verifyTurnstile(token: unknown, remoteIp: string | null, env: (name: string) => string | undefined = getEnv, transport: Fetch = fetch): Promise<void> {
  const secret = env('TURNSTILE_SECRET_KEY');
  if (!secret) return;
  if (typeof token !== 'string' || !token || token.length > 2048) throw new HttpError(400, 'captcha_failed');
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp) form.set('remoteip', remoteIp);
  let result: { success?: boolean };
  try {
    const response = await transport(VERIFY_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('turnstile_http');
    result = await response.json();
  } catch {
    throw new HttpError(503, 'captcha_unavailable');
  }
  if (result.success !== true) throw new HttpError(400, 'captcha_failed');
}

export function visitorIp(request: Request): string | null {
  return request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || request.headers.get('x-real-ip') || null;
}
