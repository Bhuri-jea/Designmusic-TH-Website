import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRepairGuide, type RepairGuideEntry } from '../src/lib/repair-guide.ts';
import { createRepairGuideHandlers, loadRepairGuide } from '../src/lib/server/repair-guide.ts';

const url = 'https://shop.test/api/admin/repair-guide';
const patch = (body: unknown, origin = 'https://shop.test') => new Request(url, {
  method: 'PATCH', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const entry: RepairGuideEntry = {
  instrument: 'tenor', service: 'standard', details: { th: 'ตรวจเช็ก' }, referencePriceThb: null, version: 0,
};
function fixture(subject = 'seller') {
  const saved: RepairGuideEntry[] = [];
  const handlers = createRepairGuideHandlers({
    getSession: async () => subject ? { googleSubject: subject } : null,
    subjects: () => ['seller'],
    load: async () => defaultRepairGuide(),
    save: async value => {
      if (value.version !== saved.length) return 0;
      saved.push(value);
      return saved.length;
    },
  });
  return { ...handlers, saved };
}

test('repair defaults preserve all supported booking estimates and isolate custom overrides', async () => {
  const entries = await loadRepairGuide(async () => [{ ...entry, version: 1 }]);
  assert.equal(entries.length, 17);
  assert.equal(entries.some(e => e.instrument === 'bassoon' && e.service === 'basic'), false);
  assert.deepEqual(entries.filter(e => e.instrument === 'baritone').map(e => e.referencePriceThb), [1500, 5250, 7500]);
  // A row saved before the popular column existed keeps the saxophone Standard badge it always had.
  assert.deepEqual(entries.find(e => e.instrument === 'tenor' && e.service === 'standard'), { ...entry, version: 1, popular: true });
  assert.equal(defaultRepairGuide().find(e => e.instrument === 'tenor' && e.service === 'standard')?.referencePriceThb, 4200);
  await assert.rejects(loadRepairGuide(async () => { throw new Error('offline'); }), /offline/);
  await assert.rejects(loadRepairGuide(async () => [{ ...entry, version: 1, referencePriceThb: -1 }]));
});

test('repair guide requires an approved seller and same-origin edits', async () => {
  for (const [subject, status] of [['', 401], ['customer', 403], ['supabase:seller', 401]] as const) {
    const handlers = fixture(subject);
    assert.equal((await handlers.get(new Request(url))).status, status);
    assert.equal((await handlers.patch(patch(entry))).status, status);
    assert.equal(handlers.saved.length, 0);
  }
  const handlers = fixture();
  assert.equal((await handlers.patch(patch(entry, 'https://other.test'))).status, 403);
  assert.equal(handlers.saved.length, 0);
  const response = await handlers.get(new Request(url));
  assert.match(response.headers.get('cache-control')!, /no-store/);
  assert.deepEqual(await response.json(), { entries: defaultRepairGuide() });
});

test('repair guide rejects invalid values before saving', async () => {
  const handlers = fixture();
  for (const change of [
    { instrument: 'bassoon', service: 'basic' }, { instrument: 'invalid' }, { service: 'assessment' },
    { version: -1 }, { version: '0' }, { version: undefined }, { extra: true }, { details: [] },
    { details: { de: 'text' } }, { details: { en: false } }, { details: { th: 'ก'.repeat(2001) } },
    { details: { en: 'bad\u0000value' } }, ...[undefined, '100', 1.5, 0, -1, 10000001].map(referencePriceThb => ({ referencePriceThb })),
  ]) assert.equal((await handlers.patch(patch({ ...entry, ...change }))).status, 400);
  assert.equal(handlers.saved.length, 0);
});

test('repair guide accepts multilingual details and explicit quote-only, rejects stale updates', async () => {
  const handlers = fixture();
  const response = await handlers.patch(patch({ ...entry, details: { ...entry.details, en: '   ' } }));
  assert.deepEqual(await response.json(), { entry: { ...entry, version: 1 } });
  const conflict = await handlers.patch(patch(entry));
  assert.equal(conflict.status, 409);
  assert.match(conflict.headers.get('cache-control')!, /no-store/);
  const changed = { ...entry, version: 1, referencePriceThb: 3200, details: { ja: '整備\n'.repeat(500).trim() } };
  assert.deepEqual(await (await handlers.patch(patch(changed))).json(), { entry: { ...changed, version: 2 } });
  assert.deepEqual(handlers.saved, [entry, changed]);
});

test('custom repair entries keep a stable service identity and editable visibility', async () => {
  const standard = { ...entry, version: 1, visible: false };
  const custom: RepairGuideEntry = {
    ...entry, service: 'custom-9a7c4b2e-1b65-4755-a64c-23592fd3fcd1', names: { th: 'เปลี่ยนนวม' },
    visible: true, referencePriceThb: 900,
  };
  const seller = fixture();
  assert.equal((await seller.patch(patch(custom))).status, 200);
  assert.equal((await seller.patch(patch({ ...custom, version: 1, names: {} }))).status, 400);
  const entries = await loadRepairGuide(async () => [standard, { ...custom, version: 1 }]);
  assert.equal(entries.length, 18);
  assert.equal(entries.find(e => e.instrument === 'tenor' && e.service === 'standard')?.visible, false);
  assert.deepEqual(entries.find(e => e.service === custom.service)?.names, custom.names);
});

test('repair guide deletes services with version check and admin access', async () => {
  const customId = 'custom-7a1e0001-0000-4000-8000-000000000001';
  const custom: RepairGuideEntry = {
    instrument: 'alto', service: customId as RepairGuideEntry['service'], details: {}, referencePriceThb: 1000,
    version: 2, names: { th: 'เปลี่ยนก็อกคอ' },
  };
  const removed: RepairGuideEntry[] = [];
  const make = (subject = 'seller', result = 1) => createRepairGuideHandlers({
    getSession: async () => subject ? { googleSubject: subject } : null,
    subjects: () => ['seller'],
    load: async () => defaultRepairGuide(),
    save: async () => 0,
    remove: async value => { removed.push(value); return result; },
  });
  const del = (body: unknown) => new Request(url, {
    method: 'DELETE', headers: { origin: 'https://shop.test', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await make('').delete(del(custom))).status, 401);
  assert.equal((await make('customer').delete(del(custom))).status, 403);
  assert.equal((await make().delete(del({ ...entry, version: 0 }))).status, 200, 'built-in services are deleted with a tombstone');
  assert.equal((await make().delete(del({ ...custom, version: 0 }))).status, 400);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].service, 'standard');
  assert.equal((await make('seller', 0).delete(del(custom))).status, 409, 'stale version is rejected');
  const ok = await make().delete(del(custom));
  assert.equal(ok.status, 200);
  assert.equal(removed.at(-1)?.service, customId);
});

test('a deleted built-in service disappears from the guide instead of falling back to its default', async () => {
  const stored = { ...entry, service: 'basic', instrument: 'soprano', version: 2, visible: false, deleted: true } as unknown;
  const entries = await loadRepairGuide(async () => [stored]);
  assert.equal(entries.some(e => e.instrument === 'soprano' && e.service === 'basic'), false);
  assert.equal(entries.some(e => e.instrument === 'soprano' && e.service === 'standard'), true);
});
