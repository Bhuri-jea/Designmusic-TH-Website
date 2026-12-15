import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { defaultRepairGuide, type RepairGuideEntry } from '../src/lib/repair-guide.ts';
import { getPublicRepairGuide } from '../src/lib/server/public-repair-guide.ts';
import { createRepairGuideHandlers, loadRepairGuide } from '../src/lib/server/repair-guide.ts';

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const stored = (instrument: string, service: string, extra: Record<string, unknown> = {}) =>
  ({ instrument, service, referencePriceThb: 1000, details: {}, version: 1, ...extra });
const find = (entries: RepairGuideEntry[], instrument: string, service: string) => entries.find(e => e.instrument === instrument && e.service === service);

test('before the owner chooses, only the saxophone Standard service keeps the Popular badge it always had', () => {
  const popular = defaultRepairGuide().filter(entry => entry.popular).map(entry => `${entry.instrument}:${entry.service}`);
  assert.deepEqual(popular, ['soprano:standard', 'alto:standard', 'tenor:standard', 'baritone:standard']);
});

test('a saved choice wins, and a row saved before the popular column existed keeps the legacy default', async () => {
  const entries = await loadRepairGuide(async () => [
    stored('alto', 'standard', { popular: false }), stored('alto', 'basic', { popular: true }),
    stored('tenor', 'standard'), stored('bassoon', 'overhaul'),
  ]);
  assert.equal(find(entries, 'alto', 'standard')?.popular, false);
  assert.equal(find(entries, 'alto', 'basic')?.popular, true);
  assert.equal(find(entries, 'tenor', 'standard')?.popular, true);
  assert.notEqual(find(entries, 'bassoon', 'overhaul')?.popular, true);
});

test('the admin can save the popular choice and a non-boolean value is rejected', async () => {
  const saved: RepairGuideEntry[] = [];
  const handlers = createRepairGuideHandlers({
    getSession: async () => ({ googleSubject: 'seller' }), subjects: () => ['seller'], load: async () => defaultRepairGuide(),
    save: async value => { saved.push(value); return value.version + 1; },
  });
  const send = (popular: unknown) => handlers.patch(new Request('https://shop.test/api/admin/repair-guide', {
    method: 'PATCH', headers: { origin: 'https://shop.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ instrument: 'bassoon', service: 'overhaul', referencePriceThb: 6000, details: {}, version: 0, popular }),
  }));
  assert.equal((await send(true)).status, 200);
  assert.equal(saved[0].popular, true);
  assert.equal((await send('yes')).status, 400);
  assert.equal(saved.length, 1);
});

test('customers receive the popular flag only for services the owner marked', async () => {
  const guide = await getPublicRepairGuide('en', async () => [stored('alto', 'basic', { popular: true }), stored('alto', 'overhaul', { popular: false })]);
  assert.equal(guide.find(entry => entry.service === 'basic')?.popular, true);
  assert.equal('popular' in (guide.find(entry => entry.service === 'overhaul') ?? {}), false);
});

// supabase/ is kept out of git (the owner runs migrations by hand), so this check only runs where the folder exists.
test('the database stores the choice and the save function takes it', { skip: !existsSync(new URL('../supabase/migrations', import.meta.url)) }, () => {
  const file = readdirSync(new URL('../supabase/migrations', import.meta.url)).find(name => /repair_popular/.test(name));
  assert.ok(file, 'a repair_popular migration');
  const sql = source(`supabase/migrations/${file}`);
  assert.match(sql, /add column popular boolean not null default false/i);
  assert.match(sql, /update public\.repair_guide set popular\s*=\s*true where service\s*=\s*'standard' and instrument in \('soprano','alto','tenor','baritone'\)/i);
  assert.match(sql, /drop function public\.admin_save_repair_service\(text,text,integer,jsonb,bigint,jsonb,boolean\)/i);
  assert.match(sql, /p_popular boolean/i);
  assert.match(sql, /popular=p_popular/);
  assert.match(sql, /grant execute on function public\.admin_save_repair_service\([^)]*boolean,boolean\) to service_role/i);
  assert.match(source('src/lib/server/repair-guide.ts'), /p_popular: entry\.popular \?\? false/);
});

test('customers see the badge and highlighted card on any service the owner marked, in all four languages', () => {
  const badge = source('src/components/ui/PopularBadge.astro');
  for (const word of ['Popular', 'ยอดนิยม', '人気', '热门']) assert.ok(badge.includes(word), word);
  for (const [file, lang] of [['repair-services', 'en'], ['th/repair-services', 'th'], ['ja/repair-services', 'ja'], ['zh-CN/repair-services', 'zh-CN']]) {
    const page = source(`src/pages/${file}.astro`);
    assert.equal(page.match(/data-popular=\{isPopularRepair\(repairGuide, /g)?.length, 5, file);
    assert.equal(page.match(new RegExp(`<PopularBadge lang="${lang}" />`, 'g'))?.length, 5, file);
    assert.doesNotMatch(page, /bg-white text-black|self-end bg-black/, file);
  }
  const custom = source('src/components/ui/CustomRepairCard.astro');
  assert.match(custom, /data-popular=\{entry\.popular \? 'true' : 'false'\}/);
  assert.match(custom, /<PopularBadge lang=\{lang\} \/>/);
  assert.match(source('src/styles/repair-editorial.css'), /\.card\[data-popular="true"\]/);
});

test('the admin editor has a Popular checkbox that is loaded, saved and defaulted off for a new service', () => {
  const editor = source('src/components/account/RepairGuideEditor.svelte');
  assert.match(editor, /bind:checked=\{draft\.popular\}/);
  assert.match(editor, /popular: entry\.popular === true/);
  assert.match(editor, /visible: true,\s*popular: false,/);
});
