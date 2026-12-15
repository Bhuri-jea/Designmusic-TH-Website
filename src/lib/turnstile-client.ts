// Public Cloudflare Turnstile site key. Empty means the CAPTCHA is switched off.
export const turnstileSiteKey = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.PUBLIC_TURNSTILE_SITE_KEY || undefined;
