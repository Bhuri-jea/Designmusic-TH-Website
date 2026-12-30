// Supabase emails come back to the site with their result after the "#", where only the browser can see it.
export type EmailLink = { kind: 'reset'; token: string } | { kind: 'confirmed' } | { kind: 'expired' } | null;

export function readEmailLink(hash: string): EmailLink {
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  if (values.get('error') || values.get('error_code')) return { kind: 'expired' };
  const token = values.get('access_token');
  if (!token) return null;
  // Supabase removes a password that was set before the email was confirmed by one of these links, so ask for a new one.
  return ['recovery', 'magiclink', 'invite'].includes(values.get('type') ?? '') ? { kind: 'reset', token } : { kind: 'confirmed' };
}
