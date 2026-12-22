import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { TERMS_VERSION, needsConsent, consentSummary, parseConsentBody, parseMarketingBody, consentPath, unsubscribeLinks } from '../src/lib/consent.ts';
import { createConsentHandlers } from '../src/lib/server/consent.ts';
import { HttpError } from '../src/lib/server/http.ts';
import { isPrivateRoute, buildRobots } from '../src/lib/seo.ts';

const TOKEN = '123e4567-e89b-42d3-a456-426614174000';
const base = { id: 'customer-1', googleSubject: 'g', email: 'a@example.test', name: 'A', phone: null, shippingAddress: null };
const accepted = { ...base, termsVersion: TERMS_VERSION, termsAcceptedAt: '2026-12-22T00:00:00Z', marketingOptIn: false };

function setup(customer: Record<string, unknown> = base, overrides: Record<string, unknown> = {}) {
  const calls: Record<string, unknown[][]> = { record: [], marketing: [], unsubscribe: [] };
  const deps = {
    requireCustomer: async () => customer,
    recordConsent: async (...a: unknown[]) => { calls.record.push(a); return { ...base, termsVersion: TERMS_VERSION, termsAcceptedAt: 'now', marketingOptIn: a[2] }; },
    setMarketing: async (...a: unknown[]) => { calls.marketing.push(a); return { ...accepted, marketingOptIn: a[1] }; },
    unsubscribe: async (...a: unknown[]) => { calls.unsubscribe.push(a); },
    ...overrides,
  };
  return { handlers: createConsentHandlers(deps as never), calls };
}
const put = (path: string, body: unknown, origin = 'https://site.test') => new Request('https://site.test' + path, {
  method: 'PUT', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const good = { acceptTerms: true, marketing: true, termsVersion: TERMS_VERSION, locale: 'th' };

test('a member needs to consent until they have accepted the current terms version', () => {
  assert.equal(needsConsent({}), true);
  assert.equal(needsConsent({ termsVersion: null }), true);
  assert.equal(needsConsent({ termsVersion: '2020-01-01' }), true);
  assert.equal(needsConsent({ termsVersion: TERMS_VERSION }), false);
  assert.deepEqual(consentSummary({}), { termsAccepted: false, marketingOptIn: false });
  assert.deepEqual(consentSummary({ termsVersion: TERMS_VERSION, marketingOptIn: true }), { termsAccepted: true, marketingOptIn: true });
  // an old opt-in does not count while the terms are out of date
  assert.deepEqual(consentSummary({ termsVersion: '2020-01-01', marketingOptIn: true }), { termsAccepted: false, marketingOptIn: false });
});

test('the consent body must accept the terms and carry nothing else', () => {
  assert.deepEqual(parseConsentBody(good), { marketing: true, termsVersion: TERMS_VERSION, locale: 'th' });
  for (const bad of [{ ...good, acceptTerms: false }, { ...good, acceptTerms: 'yes' }, { ...good, marketing: 'yes' }, { ...good, locale: 'fr' },
    { ...good, extra: 1 }, { marketing: true, termsVersion: TERMS_VERSION, locale: 'th' }, { ...good, termsVersion: 5 }, null, 'x'])
    assert.equal(parseConsentBody(bad), null, JSON.stringify(bad));
  assert.deepEqual(parseMarketingBody({ marketing: false, locale: 'en' }), { marketing: false, locale: 'en' });
  for (const bad of [{ marketing: 'no', locale: 'en' }, { marketing: true }, { marketing: true, locale: 'xx' }, { marketing: true, locale: 'en', x: 1 }])
    assert.equal(parseMarketingBody(bad), null);
});

test('the consent page path is localized and carries an encoded return path', () => {
  assert.equal(consentPath('en', '/profile'), '/consent?returnTo=%2Fprofile');
  assert.equal(consentPath('th', '/th/booking'), '/th/consent?returnTo=%2Fth%2Fbooking');
});

test('unsubscribe links point at the localized page and the one-click endpoint', () => {
  const links = unsubscribeLinks('https://designmusic-th.com', TOKEN, 'th');
  assert.equal(links.page, `https://designmusic-th.com/th/unsubscribe?token=${TOKEN}`);
  assert.equal(links.oneClick, `https://designmusic-th.com/api/unsubscribe?token=${TOKEN}`);
  assert.equal(unsubscribeLinks('https://designmusic-th.com', TOKEN, 'en').page, `https://designmusic-th.com/unsubscribe?token=${TOKEN}`);
});

test('accepting the terms records the consent for the signed-in member only', async () => {
  const { handlers, calls } = setup();
  const res = await handlers.accept(put('/api/consent', good));
  assert.equal(res.status, 200);
  assert.deepEqual(calls.record[0], ['customer-1', TERMS_VERSION, true, 'th']);
  assert.deepEqual((await res.json()).consent, { termsAccepted: true, marketingOptIn: true });
  assert.match(res.headers.get('cache-control') ?? '', /no-store/);
});

test('consent is refused when signed out, stale, unticked or cross-origin, and writes nothing', async () => {
  const out = setup(base, { requireCustomer: async () => { throw new HttpError(401, 'unauthenticated'); } });
  assert.equal((await out.handlers.accept(put('/api/consent', good))).status, 401);
  const { handlers, calls } = setup();
  assert.equal((await handlers.accept(put('/api/consent', { ...good, termsVersion: '2020-01-01' }))).status, 409);
  assert.equal((await handlers.accept(put('/api/consent', { ...good, acceptTerms: false }))).status, 400);
  assert.equal((await handlers.accept(put('/api/consent', good, 'https://evil.test'))).status, 403);
  assert.equal(calls.record.length + out.calls.record.length, 0);
});

test('marketing can only be switched after the current terms were accepted', async () => {
  const early = setup(base);
  assert.equal((await early.handlers.marketing(put('/api/marketing', { marketing: true, locale: 'en' }))).status, 403);
  assert.equal(early.calls.marketing.length, 0);
  const { handlers, calls } = setup(accepted);
  const on = await handlers.marketing(put('/api/marketing', { marketing: true, locale: 'ja' }));
  assert.equal(on.status, 200);
  assert.deepEqual(calls.marketing[0], ['customer-1', true, 'ja']);
  assert.deepEqual((await on.json()).consent, { termsAccepted: true, marketingOptIn: true });
  assert.equal((await handlers.marketing(put('/api/marketing', { marketing: 'yes', locale: 'ja' }))).status, 400);
  assert.equal(calls.marketing.length, 1);
});

test('the unsubscribe link works without signing in, only by POST with a real token', async () => {
  const { handlers, calls } = setup();
  const post = (query: string) => new Request('https://site.test/api/unsubscribe' + query, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal((await handlers.unsubscribe(post('?token=' + TOKEN))).status, 200);
  assert.deepEqual(calls.unsubscribe[0], [TOKEN]);
  for (const query of ['', '?token=abc', '?token=' + TOKEN + 'x']) assert.equal((await handlers.unsubscribe(post(query))).status, 400);
  assert.equal((await handlers.unsubscribe(new Request('https://site.test/api/unsubscribe?token=' + TOKEN, { method: 'GET' }))).status, 405);
  assert.equal(calls.unsubscribe.length, 1);
});

test('the consent and unsubscribe pages are private (not indexed, hidden in robots)', () => {
  for (const route of ['/consent', '/th/consent', '/unsubscribe', '/ja/unsubscribe']) assert.ok(isPrivateRoute(route.replace(/^\/(th|ja)/, '')), route);
  const txt = buildRobots('https://designmusic-th.com');
  for (const prefix of ['', '/th', '/ja', '/zh-CN']) for (const area of ['/consent', '/unsubscribe']) assert.ok(txt.includes(`Disallow: ${prefix}${area}\n`), prefix + area);
});

test('sign-in goes through the consent page, and the profile shows the marketing switch', () => {
  const login = readFileSync('src/components/account/LoginPanel.svelte', 'utf8');
  assert.match(login, /consentPath\(/);
  assert.doesNotMatch(login, /callbackUrl: returnPath \|\| profilePath/);
  const profile = readFileSync('src/components/account/ProfilePanel.svelte', 'utf8');
  assert.match(profile, /\/api\/marketing/);
  assert.match(profile, /consentPath\(/);
  for (const file of ['src/pages/consent.astro', 'src/pages/unsubscribe.astro', 'src/pages/[lang]/consent.astro', 'src/pages/[lang]/unsubscribe.astro', 'src/pages/api/consent.ts', 'src/pages/api/marketing.ts', 'src/pages/api/unsubscribe.ts'])
    assert.ok(existsSync(file), file);
});

const migration = 'supabase/migrations/20261222000001_member_consent.sql';
test('the migration keeps proof of consent and a token per member', { skip: !existsSync(migration) }, () => {
  const sql = readFileSync(migration, 'utf8');
  for (const needle of ['terms_version', 'terms_accepted_at', 'marketing_opt_in', 'marketing_token', 'customer_consent_log', 'record_customer_consent', 'set_customer_marketing', 'unsubscribe_marketing', 'enable row level security'])
    assert.ok(sql.includes(needle), needle);
  assert.match(sql, /grant execute on function[^;]*record_customer_consent[^;]*to service_role/);
});
