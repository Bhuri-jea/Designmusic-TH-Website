import { getEnv } from './env.ts';
import { HttpError } from './http.ts';

type AuthConfig = { url: string; key: string; origin: string };
type AuthFetch = (url: string, init?: RequestInit) => Promise<Response>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function configuration(): AuthConfig {
  const url = getEnv('SUPABASE_URL');
  const key = getEnv('SUPABASE_PUBLISHABLE_KEY') ?? getEnv('SUPABASE_ANON_KEY');
  const origin = getEnv('APP_ORIGIN');
  if (!url || !key || !origin) throw new HttpError(503, 'service_unavailable');
  return { url: url.replace(/\/$/, ''), key, origin };
}

function credentials(body: Record<string, unknown>, signup: boolean) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < (signup ? 12 : 1) || password.length > 72) throw new HttpError(400, 'invalid_credentials');
  return { email, password };
}

async function authRequest(path: string, body: unknown, config: AuthConfig, send: AuthFetch, token?: string) {
  return send(`${config.url}/auth/v1/${path}`, {
    method: token ? 'PUT' : 'POST', headers: { apikey: config.key, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'error',
  });
}

const loginPage = (config: AuthConfig, locale: string) => encodeURIComponent(`${config.origin}${['ja', 'th', 'zh-CN'].includes(locale) ? `/${locale}` : ''}/login`);
async function reasonOf(response: Response): Promise<string> {
  const result = await response.json().catch(() => ({}));
  return String(result?.error_code ?? result?.code ?? '');
}

// null means a wrong email or password. Every other problem is thrown with its own code, so the page can say what to do.
export async function authenticateEmail(body: Record<string, unknown>, config?: AuthConfig, send: AuthFetch = fetch) {
  try {
    const input = credentials(body, false);
    const response = await authRequest('token?grant_type=password', input, config ?? configuration(), send);
    if (!response.ok) {
      const reason = await reasonOf(response);
      // Supabase only says this after the password was right, so it reveals nothing to a stranger.
      if (reason === 'email_not_confirmed') throw new HttpError(403, 'email_not_confirmed');
      if (response.status === 429) throw new HttpError(429, 'auth_rate_limited');
      if (response.status === 400) return null;
      throw new HttpError(503, 'service_unavailable');
    }
    const payload = await response.json();
    const user = payload?.user;
    if (!user || typeof user.id !== 'string' || !uuid.test(user.id) || typeof user.email !== 'string' || !user.email_confirmed_at || user.email.toLowerCase() !== input.email) return null;
    return { id: user.id, email: user.email, name: typeof user.user_metadata?.name === 'string' ? user.user_metadata.name.slice(0, 120) : user.email, image: null };
  } catch (error) {
    if (!(error instanceof HttpError)) throw new HttpError(503, 'service_unavailable');
    if (error.code === 'invalid_credentials') return null;
    throw error;
  }
}

export async function registerEmail(body: Record<string, unknown>, locale = 'en', config?: AuthConfig, send: AuthFetch = fetch) {
  const input = credentials(body, true);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 120) throw new HttpError(400, 'invalid_profile');
  const settings = config ?? configuration();
  const response = await authRequest(`signup?redirect_to=${loginPage(settings, locale)}`, { ...input, data: { name } }, settings, send);
  if (response.ok) return;
  if (response.status === 429) throw new HttpError(429, 'auth_rate_limited');
  const result = await response.json().catch(() => ({}));
  // Preserve the same public response for existing and new accounts.
  if (result.code === 'user_already_exists' || result.error_code === 'user_already_exists') return;
  if (result.code === 'weak_password' || result.error_code === 'weak_password') throw new HttpError(400, 'weak_password');
  throw new HttpError(503, 'service_unavailable');
}

// "reset" sends a link for choosing a new password; "confirm" sends the sign-up confirmation again.
export async function sendEmailLink(body: Record<string, unknown>, locale = 'en', config?: AuthConfig, send: AuthFetch = fetch): Promise<void> {
  const { email } = credentials({ email: body.email, password: '-' }, false);
  if (body.kind !== 'reset' && body.kind !== 'confirm') throw new HttpError(400, 'invalid_request');
  const settings = config ?? configuration();
  const [path, input] = body.kind === 'reset' ? ['recover', { email }] : ['resend', { type: 'signup', email }];
  const response = await authRequest(`${path}?redirect_to=${loginPage(settings, locale)}`, input, settings, send);
  if (response.ok) return;
  if (response.status === 429) throw new HttpError(429, 'auth_rate_limited');
  // Preserve the same public response for known and unknown addresses.
  if ((await reasonOf(response)) === 'user_not_found') return;
  throw new HttpError(503, 'service_unavailable');
}

// The token comes from the emailed link and proves that the visitor owns the address.
export async function resetPassword(body: Record<string, unknown>, config?: AuthConfig, send: AuthFetch = fetch): Promise<{ email: string }> {
  const { token, password } = body;
  if (typeof token !== 'string' || token.length > 6000 || !/^[\w-]+(\.[\w-]+){2}$/.test(token)) throw new HttpError(400, 'link_expired');
  if (typeof password !== 'string' || password.length < 12 || password.length > 72) throw new HttpError(400, 'weak_password');
  const response = await authRequest('user', { password }, config ?? configuration(), send, token);
  if (response.ok) {
    const user = await response.json();
    if (typeof user?.email !== 'string') throw new HttpError(503, 'service_unavailable');
    return { email: user.email };
  }
  if (response.status === 429) throw new HttpError(429, 'auth_rate_limited');
  if (response.status === 401 || response.status === 403) throw new HttpError(400, 'link_expired');
  const reason = await reasonOf(response);
  if (reason === 'weak_password' || reason === 'same_password') throw new HttpError(400, reason);
  throw new HttpError(503, 'service_unavailable');
}
