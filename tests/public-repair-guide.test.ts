import assert from 'node:assert/strict';
import test from 'node:test';
import { getPublicRepairGuide } from '../src/lib/server/public-repair-guide.ts';
import { SupabaseRequestError } from '../src/lib/server/supabase.ts';

test('public repair guide includes only the requested translation and preserves quote-only pricing', async () => {
  const entries = await getPublicRepairGuide('th', async () => [{
    instrument: 'alto', service: 'standard', referencePriceThb: null, version: 3,
    details: { en: 'English repair details', th: 'ตรวจเช็กและปรับตั้ง' },
  }]);
  assert.deepEqual(entries, [{
    instrument: 'alto', service: 'standard', referencePriceThb: null, details: 'ตรวจเช็กและปรับตั้ง',
  }]);
});

test('public repair guide keeps legacy prices before migration and suppresses estimates on a read failure', async () => {
  const absent = await getPublicRepairGuide('en', async () => { throw new SupabaseRequestError(502, 'PGRST205'); });
  assert.equal(absent.find(entry => entry.instrument === 'tenor' && entry.service === 'standard')?.referencePriceThb, 4200);
  assert.equal(absent.some(entry => entry.instrument === 'bassoon' && entry.service === 'basic'), false);
  const unavailable = await getPublicRepairGuide('en', async () => { throw new Error('network'); });
  assert.deepEqual(unavailable, []);
});
