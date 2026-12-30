import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticateEmail, registerEmail, resetPassword, sendEmailLink } from '../src/lib/server/email-auth.ts';
import { createEmailLinkHandler } from '../src/pages/api/email-link.ts';
import { createResetPasswordHandler } from '../src/pages/api/reset-password.ts';
import { accountCopy } from '../src/i18n/account.ts';
import { readEmailLink } from '../src/lib/email-link.ts';
import { createSignupHandler } from '../src/pages/api/signup.ts';

const config = { url: 'https://project.supabase.co', key: 'anon-test-key', origin: 'https://site.test' };
const id = '12345678-1234-4234-8234-123456789abc';
const user = { id, email: 'person@example.test', email_confirmed_at: '2026-10-14T00:00:00Z', user_metadata: { name: 'Person' } };

test('password login returns only a verified stable identity and never provider tokens', async () => {
  const result = await authenticateEmail({ email: ' Person@Example.test ', password: 'example-password' }, config, async (url, init) => {
    assert.equal(String(url), 'https://project.supabase.co/auth/v1/token?grant_type=password');
    assert.deepEqual(JSON.parse(String(init?.body)), { email: 'person@example.test', password: 'example-password' });
    return Response.json({ access_token: 'private-token', refresh_token: 'private-refresh', user });
  });
  assert.deepEqual(result, { id, email: 'person@example.test', name: 'Person', image: null });
});

test('unconfirmed, malformed and incorrect credentials never yield an authenticated identity', async () => {
  for (const response of [Response.json({ user: { ...user, email_confirmed_at: null } }), Response.json({ user: { ...user, id: 'fake' } }), Response.json({ error: 'bad password' }, { status: 400 })]) {
    assert.equal(await authenticateEmail({ email: 'person@example.test', password: 'example-password' }, config, async () => response), null);
  }
});

test('signup uses the configured confirmation destination and excludes browser identity/role claims', async () => {
  await registerEmail({ email: ' Person@Example.test ', password: 'example-password', name: ' Person ', googleSubject: 'attacker', role: 'admin', redirect: 'https://evil.test' }, 'th', config, async (url, init) => {
    assert.equal(String(url), 'https://project.supabase.co/auth/v1/signup?redirect_to=https%3A%2F%2Fsite.test%2Fth%2Flogin');
    assert.deepEqual(JSON.parse(String(init?.body)), { email: 'person@example.test', password: 'example-password', data: { name: 'Person' } });
    assert.equal((init?.headers as Record<string,string>).apikey, 'anon-test-key');
    return Response.json({ ...user, email_confirmed_at: null });
  });
});

test('invalid signup is rejected before contacting the provider', async () => {
  let called = false;
  for (const body of [{ email: 'bad', password: 'example-password', name: 'Person' }, { email: 'person@example.test', password: 'short', name: 'Person' }, { email: 'person@example.test', password: 'example-password', name: '' }]) {
    await assert.rejects(() => registerEmail(body, 'en', config, async () => { called = true; return Response.json({}); }));
  }
  assert.equal(called, false);
});

test('signup enforces origin, returns no identity/token and sanitizes provider errors', async () => {
  let called = false;
  const handler = createSignupHandler(async () => { called = true; });
  const request = (origin: string) => new Request('https://site.test/api/signup', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'person@example.test', password: 'example-password', name: 'Person' }) });
  assert.equal((await handler(request('https://evil.test'))).status, 403);
  assert.equal(called, false);
  const success = await handler(request('https://site.test'));
  assert.deepEqual(await success.json(), { ok: true });
  assert.match(success.headers.get('cache-control') ?? '', /no-store/);
  const failed = await createSignupHandler(async () => { throw new Error('secret-key customer-password'); })(request('https://site.test'));
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /secret-key|customer-password/);
});

test('provider rate limits reach the client without private diagnostics', async () => {
  await assert.rejects(() => registerEmail({ email: 'person@example.test', password: 'example-password', name: 'Person' }, 'en', config, async () => Response.json({ msg: 'private provider detail' }, { status: 429 })), (error: any) => error.status === 429 && error.code === 'auth_rate_limited');
});

const login = { email: 'person@example.test', password: 'example-password' };
test('each sign-in problem has its own reason instead of always blaming the password', async () => {
  const reason = async (response: Response | Error) => authenticateEmail(login, config, async () => { if (response instanceof Error) throw response; return response; }).then(value => value === null ? 'wrong password' : 'signed in', (error: any) => error.code);
  assert.equal(await reason(Response.json({ error_code: 'invalid_credentials' }, { status: 400 })), 'wrong password');
  assert.equal(await reason(Response.json({ error_code: 'email_not_confirmed' }, { status: 400 })), 'email_not_confirmed');
  assert.equal(await reason(Response.json({ code: 'email_not_confirmed' }, { status: 400 })), 'email_not_confirmed');
  assert.equal(await reason(Response.json({ error_code: 'over_request_rate_limit' }, { status: 429 })), 'auth_rate_limited');
  for (const broken of [Response.json({ message: 'Invalid API key' }, { status: 401 }), new Response('down', { status: 502 }), new TypeError('fetch failed')]) assert.equal(await reason(broken), 'service_unavailable');
});
test('a password or confirmation link goes to the login page and never tells whether the account exists', async () => {
  for (const [kind, path, extra] of [['reset', 'recover', {}], ['confirm', 'resend', { type: 'signup' }]] as const) {
    await sendEmailLink({ email: ' Person@Example.test ', kind }, 'th', config, async (url, init) => {
      assert.equal(String(url), `https://project.supabase.co/auth/v1/${path}?redirect_to=https%3A%2F%2Fsite.test%2Fth%2Flogin`);
      assert.deepEqual(JSON.parse(String(init?.body)), { email: 'person@example.test', ...extra });
      return Response.json({});
    });
  }
  await sendEmailLink({ email: login.email, kind: 'confirm' }, 'en', config, async () => Response.json({ error_code: 'user_not_found' }, { status: 404 }));
  await assert.rejects(() => sendEmailLink({ email: login.email, kind: 'reset' }, 'en', config, async () => Response.json({}, { status: 429 })), (error: any) => error.code === 'auth_rate_limited');
  await assert.rejects(() => sendEmailLink({ email: login.email, kind: 'reset' }, 'en', config, async () => Response.json({}, { status: 500 })), (error: any) => error.code === 'service_unavailable');
  for (const body of [{ email: 'bad', kind: 'reset' }, { email: login.email, kind: 'admin' }]) await assert.rejects(() => sendEmailLink(body, 'en', config, async () => { throw Error('called'); }), (error: any) => error.status === 400);
});
test('a new password is saved only with the token from the emailed link', async () => {
  const token = 'header.payload.signature-part';
  const saved = await resetPassword({ token, password: 'a-new-password' }, config, async (url, init) => {
    assert.equal(String(url), 'https://project.supabase.co/auth/v1/user');
    assert.equal(init?.method, 'PUT');
    assert.equal((init?.headers as Record<string, string>).authorization, 'Bearer ' + token);
    assert.deepEqual(JSON.parse(String(init?.body)), { password: 'a-new-password' });
    return Response.json(user);
  });
  assert.deepEqual(saved, { email: 'person@example.test' });
  const reason = (status: number, body: object) => resetPassword({ token, password: 'a-new-password' }, config, async () => Response.json(body, { status })).then(() => 'saved', (error: any) => error.code);
  assert.equal(await reason(401, {}), 'link_expired');
  assert.equal(await reason(403, { error_code: 'session_not_found' }), 'link_expired');
  assert.equal(await reason(422, { error_code: 'weak_password' }), 'weak_password');
  assert.equal(await reason(422, { error_code: 'same_password' }), 'same_password');
  assert.equal(await reason(500, {}), 'service_unavailable');
  for (const body of [{ token, password: 'short' }, { token: 'not a token', password: 'a-new-password' }, { password: 'a-new-password' }]) await assert.rejects(() => resetPassword(body, config, async () => { throw Error('called'); }), (error: any) => error.status === 400);
});
test('both endpoints accept only this site, and sending email passes the CAPTCHA first', async () => {
  const request = (origin: string, body: object) => new Request('https://site.test/api/x', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const order: string[] = [];
  const link = createEmailLinkHandler(async () => { order.push('send'); }, async () => { order.push('captcha'); });
  assert.equal((await link(request('https://evil.test', {}))).status, 403);
  assert.deepEqual(await (await link(request('https://site.test', { email: login.email, kind: 'reset', locale: 'th', captchaToken: 't' }))).json(), { ok: true });
  assert.deepEqual(order, ['captcha', 'send']);
  const reset = createResetPasswordHandler(async () => ({ email: login.email }));
  assert.equal((await reset(request('https://evil.test', {}))).status, 403);
  assert.deepEqual(await (await reset(request('https://site.test', { token: 'x'.repeat(4000), password: 'a-new-password' }))).json(), { email: login.email });
});
test('links from Supabase emails are understood when the customer arrives', () => {
  assert.deepEqual(readEmailLink('#access_token=a.b.c&refresh_token=r&type=recovery'), { kind: 'reset', token: 'a.b.c' });
  // An account confirmed by one of these has no usable password, so the customer chooses one.
  for (const type of ['magiclink', 'invite']) assert.deepEqual(readEmailLink('#access_token=a.b.c&type=' + type), { kind: 'reset', token: 'a.b.c' });
  assert.deepEqual(readEmailLink('#access_token=a.b.c&type=signup'), { kind: 'confirmed' });
  assert.deepEqual(readEmailLink('#error=access_denied&error_code=otp_expired&error_description=x'), { kind: 'expired' });
  for (const other of ['', '#terms', '#saxophone-basic']) assert.equal(readEmailLink(other), null);
});
test('every account message exists in all four languages', () => {
  const keys = Object.keys(accountCopy.en).sort();
  for (const copy of Object.values(accountCopy)) { assert.deepEqual(Object.keys(copy).sort(), keys); assert.ok(Object.values(copy).every(Boolean)); }
  for (const key of ['forgot', 'linkExpired', 'unconfirmed', 'resend']) assert.ok(keys.includes(key), key);
});
