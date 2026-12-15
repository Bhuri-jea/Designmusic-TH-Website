import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { instruments, validateBooking } from '../src/lib/booking.ts';
import { defaultRepairGuide, REPAIR_INSTRUMENTS } from '../src/lib/repair-guide.ts';
import { readBookingDraft } from '../src/lib/booking-draft.ts';
import { notification } from '../src/lib/server/notifications.ts';
import { ui } from '../src/i18n/ui.ts';

const root = new URL('..', import.meta.url).pathname;
const key = '22222222-2222-4222-8222-222222222222';
const base = { requestKey: key, slot: '2026-10-13T03:00:00.000Z', service: 'assessment', contactName: 'Nori', contactInformation: 'LINE: nori', contactPhone: '081-234-5678', locale: 'en' };

test('clarinet is a single bookable instrument listed before "other"', () => {
  assert.deepEqual([...instruments], ['soprano', 'alto', 'tenor', 'baritone', 'bassoon', 'clarinet', 'other']);
  assert.deepEqual([...REPAIR_INSTRUMENTS], [...instruments]);
});
test('clarinet bookings accept the assessment and any custom repair service', async () => {
  const now = Date.parse('2026-10-12T16:59:59Z');
  assert.equal((await validateBooking({ ...base, instrument: 'clarinet' }, now)).instrument, 'clarinet');
  const custom = 'custom-7a1e0001-0000-4000-8000-000000000001';
  assert.equal((await validateBooking({ ...base, instrument: 'clarinet', service: custom }, now)).service, custom);
  await assert.rejects(validateBooking({ ...base, instrument: 'oboe' }, now));
});
test('clarinet has no built-in basic, standard or overhaul entries, only the services the owner lists', () => {
  assert.equal(defaultRepairGuide().filter(entry => entry.instrument === 'clarinet').length, 0);
});
test('a saved booking draft for a clarinet is restored', () => {
  const draft = JSON.stringify({ instrument: 'clarinet', service: 'assessment', slot: '2026-10-13T03:00:00.000Z', contactName: 'N', contactInformation: 'L', contactPhone: '081-234-5678', notes: '', savedAt: 1000 });
  assert.equal(readBookingDraft(draft, 2000)?.instrument, 'clarinet');
});
test('the clarinet has a name in all four languages on the website and in emails', () => {
  const labels = { en: 'Clarinet', ja: 'クラリネット', 'zh-CN': '单簧管', th: 'คลาริเน็ต' } as const;
  const env = (name: string) => ({ EMAIL_FROM: 'shop@example.test', SELLER_EMAIL: 'seller@example.test' })[name];
  for (const locale of Object.keys(labels) as Array<keyof typeof labels>) {
    assert.equal(ui[locale]['booking.clarinet' as keyof typeof ui.en], labels[locale]);
    const html = notification('booking_seller', { bookingId: key, startAt: '2026-10-28T04:00:00Z', instrument: 'clarinet', service: 'assessment', notes: '', recipient: null, locale, customer: { name: 'B', email: 'b@example.test', contactName: 'B', contactInformation: 'L', contactPhone: '081-234-5678' } }, env).html;
    assert.match(html, new RegExp(labels[locale]));
  }
});
// supabase/ is kept out of git (the owner runs migrations by hand), so this check only runs where the folder exists.
test('the database migration accepts the clarinet and seeds the six saxophone services without prices', { skip: !existsSync(join(root, 'supabase/migrations')) }, () => {
  const dir = join(root, 'supabase/migrations');
  const file = readdirSync(dir).filter(name => /clarinet/.test(name)).sort().at(-1);
  assert.ok(file, 'a clarinet migration exists');
  const sql = readFileSync(join(dir, file), 'utf8');
  assert.match(sql, /p_instrument not in \('soprano','alto','tenor','baritone','bassoon','clarinet','other'\)/);
  assert.match(sql, /instrument in \('soprano','alto','tenor','baritone','bassoon','clarinet','other'\)/);
  for (let n = 1; n <= 6; n++) assert.match(sql, new RegExp(`custom-7a1e000${n}-0000-4000-8000-00000000000${n}`));
  assert.match(sql, /'clarinet'/);
  assert.match(sql, /null, '\{\}'::jsonb, 1/);
});
test('every language of the repair page has a clarinet section built from the clarinet services', () => {
  for (const page of ['repair-services', 'th/repair-services', 'ja/repair-services', 'zh-CN/repair-services']) {
    const source = readFileSync(join(root, `src/pages/${page}.astro`), 'utf8');
    assert.match(source, /entry\.instrument === 'clarinet'/, page);
    assert.match(source, /group="clarinet"/, page);
  }
});
import { join } from 'node:path';
