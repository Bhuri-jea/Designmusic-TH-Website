import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { validateCampaign, parseAction, bodyToHtml, bodyToText } from '../src/lib/marketing.ts';
import { createMarketingHandlers } from '../src/lib/server/marketing.ts';
import { notification } from '../src/lib/server/notifications.ts';
import { dispatchOutbox, runScheduler, type OutboxDependencies } from '../src/lib/server/outbox.ts';
import { TERMS_VERSION } from '../src/lib/consent.ts';
import { HttpError } from '../src/lib/server/http.ts';
import { SupabaseRequestError } from '../src/lib/server/supabase.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = '123e4567-e89b-42d3-a456-426614174000';
const NOW = Date.parse('2026-12-22T06:00:00Z');

test('a campaign needs a one-line subject, a body and a known audience', () => {
  assert.deepEqual(validateCampaign({ subject: ' Sale ', body: 'Hello', audience: 'th' }), { subject: 'Sale', body: 'Hello', audience: 'th' });
  assert.deepEqual(validateCampaign({ id: ID, subject: 'S', body: 'B', audience: 'all' }), { id: ID, subject: 'S', body: 'B', audience: 'all' });
  for (const bad of [{ subject: '', body: 'B', audience: 'all' }, { subject: 'S', body: '  ', audience: 'all' }, { subject: 'a\nb', body: 'B', audience: 'all' },
    { subject: 'x'.repeat(151), body: 'B', audience: 'all' }, { subject: 'S', body: 'x'.repeat(5001), audience: 'all' }, { subject: 'S', body: 'B', audience: 'fr' },
    { id: 'nope', subject: 'S', body: 'B', audience: 'all' }, { subject: 'S', body: 'B', audience: 'all', extra: 1 }, null, 'x'])
    assert.equal(validateCampaign(bad), null, JSON.stringify(bad));
});

test('actions: test and cancel need an id; schedule also needs the recipient count the admin confirmed and a sensible time', () => {
  assert.deepEqual(parseAction({ action: 'test', id: ID }, NOW), { action: 'test', id: ID });
  assert.deepEqual(parseAction({ action: 'cancel', id: ID }, NOW), { action: 'cancel', id: ID });
  assert.deepEqual(parseAction({ action: 'schedule', id: ID, at: null, expectedCount: 12 }, NOW), { action: 'schedule', id: ID, at: null, expectedCount: 12 });
  assert.deepEqual(parseAction({ action: 'schedule', id: ID, at: '2026-12-25T03:00:00+07:00', expectedCount: 1 }, NOW), { action: 'schedule', id: ID, at: '2026-12-24T20:00:00.000Z', expectedCount: 1 });
  for (const bad of [{ action: 'schedule', id: ID, at: null }, { action: 'schedule', id: ID, at: null, expectedCount: 0 }, { action: 'schedule', id: ID, at: null, expectedCount: 1.5 },
    { action: 'schedule', id: ID, at: 'tomorrow', expectedCount: 1 }, { action: 'schedule', id: ID, at: '2026-12-01T00:00:00Z', expectedCount: 1 }, { action: 'schedule', id: ID, at: '2027-12-01T00:00:00Z', expectedCount: 1 },
    { action: 'send', id: ID }, { action: 'test' }, { action: 'test', id: 'x' }, { action: 'test', id: ID, extra: 1 }])
    assert.equal(parseAction(bad, NOW), null, JSON.stringify(bad));
});

test('the body becomes escaped paragraphs; only http(s) addresses become links', () => {
  const html = bodyToHtml('Hi <b>there</b> & welcome\nsecond line\n\nVisit https://designmusic-th.com/product now.\n\njavascript:alert(1) and "quotes"');
  assert.match(html, /<p>Hi &lt;b&gt;there&lt;\/b&gt; &amp; welcome<br>second line<\/p>/);
  assert.match(html, /<a href="https:\/\/designmusic-th\.com\/product">https:\/\/designmusic-th\.com\/product<\/a> now\./);
  assert.doesNotMatch(html, /<a href="javascript/);
  assert.match(html, /&quot;quotes&quot;/);
  assert.doesNotMatch(html, /<b>/);
  assert.equal(bodyToText('a\r\n\r\n\r\nb'), 'a\n\nb');
});

const env = (name: string) => ({ EMAIL_FROM: 'Design Music <shop@example.test>', APP_ORIGIN: 'https://shop.example.test', SELLER_EMAIL: 'owner@example.test' } as Record<string, string>)[name];
const mail = (over: Record<string, unknown> = {}) => ({ campaignId: ID, recipient: 'buyer@example.test', name: 'Buyer', locale: 'th', subject: 'Big sale', body: 'Hello <world>\n\nhttps://shop.example.test/product', unsubscribeToken: TOKEN, ...over });

test('a promotional email has the unsubscribe link in the body and the one-click headers', () => {
  const m = notification('marketing_email', mail(), env) as { from: string; to: string; subject: string; html: string; text: string; headers: Record<string, string> };
  assert.equal(m.to, 'buyer@example.test');
  assert.equal(m.from, 'Design Music <shop@example.test>');
  assert.equal(m.subject, 'Big sale');
  assert.match(m.html, /Hello &lt;world&gt;/);
  assert.match(m.html, new RegExp(`href="https://shop\\.example\\.test/th/unsubscribe\\?token=${TOKEN}"`));
  assert.match(m.text, new RegExp(`https://shop\\.example\\.test/th/unsubscribe\\?token=${TOKEN}`));
  assert.equal(m.headers['List-Unsubscribe'], `<https://shop.example.test/api/unsubscribe?token=${TOKEN}>`);
  assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal((notification('marketing_email', mail({ test: true }), env) as { subject: string }).subject, '[Test] Big sale');
  assert.equal((notification('marketing_email', mail({ locale: 'en' }), env) as { html: string }).html.includes('/th/unsubscribe'), false);
});

test('a promotional email with a bad token, subject or address is never built', () => {
  for (const over of [{ unsubscribeToken: 'nope' }, { subject: 'a\r\nBcc: x@evil.test' }, { subject: '' }, { recipient: 'not-an-email' }, { body: 5 }])
    assert.throws(() => notification('marketing_email', mail(over), env), undefined, JSON.stringify(over));
});

function mailDeps(opted: boolean, calls: string[], requests: RequestInit[]): OutboxDependencies {
  return {
    env: n => ({ RESEND_API_KEY: 'k', EMAIL_FROM: 'a@example.test', APP_ORIGIN: 'https://shop.example.test' } as Record<string, string>)[n], elapsedNow: () => performance.now(),
    fetch: async (_u, init) => { requests.push(init!); return new Response('{"id":"m1"}', { headers: { 'content-type': 'application/json' } }); },
    rpc: async <T>(name: string) => {
      calls.push(name);
      if (name === 'claim_outbox') return [{ id: 1, topic: 'marketing_email', dedupe_key: `campaign:${ID}:c1`, attempts: 1, payload: mail() }] as T;
      if (name === 'marketing_token_opted_in') return opted as T;
      return true as T;
    },
  };
}
test('a queued promotion is not sent to someone who unsubscribed after it was queued', async () => {
  const calls: string[] = [], requests: RequestInit[] = [];
  await dispatchOutbox(mailDeps(false, calls, requests));
  assert.equal(requests.length, 0);
  assert.ok(calls.includes('marketing_token_opted_in') && calls.includes('complete_outbox'));
  const sent: RequestInit[] = [];
  await dispatchOutbox(mailDeps(true, [], sent));
  assert.equal(sent.length, 1);
  const body = JSON.parse(String(sent[0].body));
  assert.equal(body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
});

test('the scheduler queues due campaigns before sending, and a failure there does not stop sending', async () => {
  const calls: string[] = [];
  const args: unknown[] = [];
  const base = { env: (n: string) => ({ CRON_SECRET: 's' } as Record<string, string>)[n], elapsedNow: () => performance.now(), fetch: async () => new Response('{}') };
  const request = () => new Request('https://x.test/api/cron/outbox', { method: 'POST', headers: { authorization: 'Bearer s' } });
  await runScheduler(request(), { ...base, rpc: async <T>(name: string, a?: unknown) => { calls.push(name); args.push(a); return (name === 'claim_outbox' ? [] : 0) as T; } } as OutboxDependencies, async () => ({ errors: 0 }));
  assert.deepEqual(calls.slice(0, 2), ['enqueue_due_marketing_campaigns', 'claim_outbox']);
  assert.deepEqual(args[0], { p_terms_version: TERMS_VERSION });
  const failing: string[] = [];
  await runScheduler(request(), { ...base, rpc: async <T>(name: string) => { failing.push(name); if (name === 'enqueue_due_marketing_campaigns') throw new Error('db'); return [] as T; } } as OutboxDependencies, async () => ({ errors: 0 }));
  assert.ok(failing.includes('claim_outbox'));
});

function setup(overrides: Record<string, unknown> = {}) {
  const calls: Record<string, unknown[][]> = { save: [], test: [], schedule: [], cancel: [], enqueue: [] };
  const deps = {
    authorize: async () => 'admin-subject',
    list: async () => ({ campaigns: [{ id: ID, subject: 'S', body: 'B', audience: 'all', status: 'draft', scheduledAt: null, recipientCount: null, sent: 0, waiting: 0, failed: 0 }], counts: { all: 3, en: 1, th: 2, ja: 0, 'zh-CN': 0 } }),
    save: async (...a: unknown[]) => { calls.save.push(a); return ID; },
    testRecipient: () => 'owner@example.test',
    sendTest: async (...a: unknown[]) => { calls.test.push(a); },
    schedule: async (...a: unknown[]) => { calls.schedule.push(a); },
    cancel: async (...a: unknown[]) => { calls.cancel.push(a); },
    enqueueDue: async () => { calls.enqueue.push([]); },
    now: () => NOW,
    ...overrides,
  };
  return { handlers: createMarketingHandlers(deps as never), calls };
}
const send = (method: string, body: unknown, origin = 'https://shop.test') => new Request('https://shop.test/api/admin/marketing', { method, headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('only the admin can see or change campaigns', async () => {
  const { handlers, calls } = setup({ authorize: async () => { throw new HttpError(403, 'forbidden'); } });
  assert.equal((await handlers.list(new Request('https://shop.test/api/admin/marketing'))).status, 403);
  assert.equal((await handlers.save(send('PUT', { subject: 'S', body: 'B', audience: 'all' }))).status, 403);
  assert.equal((await handlers.act(send('POST', { action: 'cancel', id: ID }))).status, 403);
  assert.equal(Object.values(calls).flat().length, 0);
});

test('the list shows campaigns and how many members each audience would reach', async () => {
  const { handlers } = setup();
  const body = await (await handlers.list(new Request('https://shop.test/api/admin/marketing'))).json();
  assert.equal(body.campaigns[0].id, ID);
  assert.deepEqual(body.counts, { all: 3, en: 1, th: 2, ja: 0, 'zh-CN': 0 });
});

test('saving a draft validates first and reports a locked campaign', async () => {
  const { handlers, calls } = setup();
  assert.equal((await handlers.save(send('PUT', { subject: '', body: 'B', audience: 'all' }))).status, 400);
  assert.equal(calls.save.length, 0);
  const ok = await handlers.save(send('PUT', { subject: 'Sale', body: 'Hi', audience: 'th' }));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).id, ID);
  assert.deepEqual(calls.save[0], [{ subject: 'Sale', body: 'Hi', audience: 'th' }, 'admin-subject']);
  const locked = setup({ save: async () => { throw new SupabaseRequestError(409, '23514'); } });
  const res = await locked.handlers.save(send('PUT', { id: ID, subject: 'S', body: 'B', audience: 'all' }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'campaign_locked');
});

test('a test email goes only to the shop address; without one nothing is sent', async () => {
  const { handlers, calls } = setup();
  assert.equal((await handlers.act(send('POST', { action: 'test', id: ID }))).status, 200);
  assert.deepEqual(calls.test[0], [ID, 'owner@example.test', 'admin-subject']);
  const none = setup({ testRecipient: () => undefined });
  assert.equal((await none.handlers.act(send('POST', { action: 'test', id: ID }))).status, 503);
  assert.equal(none.calls.test.length, 0);
});

test('sending now queues at once; a later time waits for the scheduler; a changed audience size is refused', async () => {
  const now = setup();
  assert.equal((await now.handlers.act(send('POST', { action: 'schedule', id: ID, at: null, expectedCount: 3 }))).status, 200);
  assert.deepEqual(now.calls.schedule[0], [ID, null, 3, 'admin-subject']);
  assert.equal(now.calls.enqueue.length, 1);
  const later = setup();
  assert.equal((await later.handlers.act(send('POST', { action: 'schedule', id: ID, at: '2026-12-25T03:00:00Z', expectedCount: 3 }))).status, 200);
  assert.equal(later.calls.enqueue.length, 0);
  const changed = setup({ schedule: async () => { throw new SupabaseRequestError(409, '40001'); } });
  const res = await changed.handlers.act(send('POST', { action: 'schedule', id: ID, at: null, expectedCount: 3 }));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'recipient_count_changed');
  assert.equal(changed.calls.enqueue.length, 0);
  assert.equal((await setup().handlers.act(send('POST', { action: 'schedule', id: ID, at: null }))).status, 400);
  assert.equal((await setup().handlers.act(send('POST', { action: 'schedule', id: ID, at: null, expectedCount: 3 }, 'https://evil.test'))).status, 403);
});

test('a queueing hiccup after scheduling does not fail the request (the scheduler retries)', async () => {
  const { handlers } = setup({ enqueueDue: async () => { throw new Error('db'); } });
  assert.equal((await handlers.act(send('POST', { action: 'schedule', id: ID, at: null, expectedCount: 3 }))).status, 200);
});

test('cancel is passed through for the admin', async () => {
  const { handlers, calls } = setup();
  assert.equal((await handlers.act(send('POST', { action: 'cancel', id: ID }))).status, 200);
  assert.deepEqual(calls.cancel[0], [ID, 'admin-subject']);
});

test('the admin pages, menu entry and API route exist', () => {
  for (const file of ['src/pages/admin/marketing.astro', 'src/pages/th/admin/marketing.astro', 'src/pages/api/admin/marketing.ts', 'src/components/account/MarketingManager.svelte'])
    assert.ok(existsSync(file), file);
  assert.match(readFileSync('src/layouts/AdminLayout.astro', 'utf8'), /key: 'marketing'/);
});

const migration = 'supabase/migrations/20261222000002_marketing_campaigns.sql';
test('the campaign migration only queues opted-in members, one row per address, staggered', { skip: !existsSync(migration) }, () => {
  const sql = readFileSync(migration, 'utf8');
  for (const needle of ['marketing_campaigns', 'enqueue_due_marketing_campaigns', 'marketing_opt_in', 'terms_version = p_terms_version', 'distinct on (lower(', 'interval', "'marketing_email'", 'marketing_token_opted_in', 'marketing_recipient_count', 'admin_schedule_marketing_campaign', 'recipient_count_changed', 'marketing_campaign_progress'])
    assert.ok(sql.includes(needle), needle);
});
