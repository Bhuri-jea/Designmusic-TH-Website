import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyTurnstile } from '../src/lib/server/turnstile.ts';
import { createBooking, type BookingDependencies } from '../src/lib/server/bookings.ts';

const withSecret = (name: string) => (name === 'TURNSTILE_SECRET_KEY' ? 'secret-1' : undefined);
const noSecret = () => undefined;
const reply = (data: unknown, ok = true) => async () => ({ ok, json: async () => data }) as Response;

test('without a secret key the check is skipped so booking keeps working', async () => {
  let called = false;
  await verifyTurnstile(undefined, null, noSecret, async () => { called = true; return reply({})(); });
  assert.equal(called, false);
});
test('a missing, empty or oversized token is rejected without calling Cloudflare', async () => {
  for (const token of [undefined, '', 42, 'x'.repeat(3000)]) {
    let called = false;
    await assert.rejects(verifyTurnstile(token, null, withSecret, async () => { called = true; return reply({})(); }), { status: 400, code: 'captcha_failed' });
    assert.equal(called, false);
  }
});
test('a good token is verified with the secret, token and visitor ip', async () => {
  let url = '', body = '';
  await verifyTurnstile('tok', '1.2.3.4', withSecret, async (input, init) => { url = String(input); body = String(init?.body); return reply({ success: true })(); });
  assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  const form = new URLSearchParams(body);
  assert.equal(form.get('secret'), 'secret-1');
  assert.equal(form.get('response'), 'tok');
  assert.equal(form.get('remoteip'), '1.2.3.4');
});
test('a token Cloudflare refuses is rejected', async () => {
  await assert.rejects(verifyTurnstile('tok', null, withSecret, reply({ success: false, 'error-codes': ['timeout-or-duplicate'] })), { status: 400, code: 'captcha_failed' });
});
test('when Cloudflare cannot be reached the booking is refused with a retry-later error', async () => {
  await assert.rejects(verifyTurnstile('tok', null, withSecret, async () => { throw new Error('network'); }), { status: 503, code: 'captcha_unavailable' });
  await assert.rejects(verifyTurnstile('tok', null, withSecret, reply({}, false)), { status: 503, code: 'captcha_unavailable' });
});

test('createBooking checks the captcha after sign-in, before saving, and keeps the token out of the booking', async () => {
  const key = '22222222-2222-4222-8222-222222222222';
  const calls: string[] = [];
  const seen: unknown[] = [];
  const deps = {
    now: () => Date.parse('2026-10-12T16:59:59Z'),
    customer: async () => { calls.push('customer'); return { id: key, googleSubject: 'g', email: 'a@b.test', name: 'N', phone: null, shippingAddress: null }; },
    captcha: async (token: unknown) => { calls.push('captcha'); seen.push(token); if (token !== 'good') throw Object.assign(new Error('captcha_failed'), { status: 400 }); },
    rpc: async () => { calls.push('rpc'); throw new Error('must not save'); },
    select: async () => { calls.push('select'); return []; },
  } as unknown as BookingDependencies;
  const body = { requestKey: key, slot: '2026-10-13T03:00:00.000Z', instrument: 'alto', service: 'basic', contactName: 'Nori', contactInformation: 'LINE: nori', contactPhone: '081-234-5678', locale: 'en' };
  await assert.rejects(createBooking(new Request('https://shop.test'), { ...body, captchaToken: 'bad' }, deps), /captcha_failed/);
  assert.deepEqual(calls, ['customer', 'captcha']);
  calls.length = 0;
  const failure = await createBooking(new Request('https://shop.test'), { ...body, captchaToken: 'good' }, deps).catch((error: Error) => error);
  assert.equal(calls[1], 'captcha');
  assert.doesNotMatch(String((failure as Error).message), /invalid_booking/, 'the token must not reach the strict booking schema');
});

test('signup checks the captcha first, strips the token and never registers a failed check', async () => {
  const { createSignupHandler } = await import('../src/pages/api/signup.ts');
  const seen: Array<Record<string, unknown>> = [];
  const checked: unknown[] = [];
  const captcha = async (token: unknown) => { checked.push(token); if (token !== 'good') throw new (await import('../src/lib/server/http.ts')).HttpError(400, 'captcha_failed'); };
  const handler = createSignupHandler(async (body) => { seen.push(body); }, captcha);
  const request = (captchaToken: unknown) => new Request('https://site.test/api/signup', { method: 'POST', headers: { origin: 'https://site.test', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'P', email: 'p@example.test', password: 'example-password', locale: 'en', captchaToken }) });
  const refused = await handler(request('bad'));
  assert.equal(refused.status, 400);
  assert.deepEqual(await refused.json(), { error: 'captcha_failed' });
  assert.equal(seen.length, 0);
  assert.equal((await handler(request('good'))).status, 200);
  assert.equal(seen.length, 1);
  assert.equal('captchaToken' in seen[0], false);
  assert.deepEqual(checked, ['bad', 'good']);
});
