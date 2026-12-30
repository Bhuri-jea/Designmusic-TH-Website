import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { repairDisplayOrder, type RepairGuideEntry } from '../src/lib/repair-guide.ts';
import { getPublicRepairGuide } from '../src/lib/server/public-repair-guide.ts';

const custom = (n: number) => `custom-9a7c4b2e-1b65-4755-a64c-23592fd3fc${String(n).padStart(2, '0')}`;
const row = (instrument: RepairGuideEntry['instrument'], service: string, referencePriceThb: number | null): RepairGuideEntry =>
  ({ instrument, service: service as RepairGuideEntry['service'], referencePriceThb, details: {}, version: 1, names: { en: service } });

test('services of each instrument are listed from the lowest price to the highest, quote-only last, ties keep their order', async () => {
  const guide = await getPublicRepairGuide('en', async () => [
    row('alto', 'overhaul', 5000), row('bassoon', 'standard', 7000), row('alto', 'basic', 1000),
    row('alto', custom(1), null), row('alto', 'standard', 3500), row('alto', custom(2), 3500), row('alto', custom(3), 200),
    row('bassoon', 'overhaul', 6000), row('clarinet', custom(4), 900), row('clarinet', custom(5), 400),
  ]);
  const of = (instrument: string) => guide.filter(entry => entry.instrument === instrument).map(entry => entry.service);
  assert.deepEqual(of('alto'), [custom(3), 'basic', 'standard', custom(2), 'overhaul', custom(1)]);
  assert.deepEqual(of('bassoon'), ['overhaul', 'standard']);
  assert.deepEqual(of('clarinet'), [custom(5), custom(4)]);
});

test('the display order of a service is its position among that instrument services', async () => {
  const guide = await getPublicRepairGuide('en', async () => [
    row('alto', 'overhaul', 5000), row('alto', 'basic', 1000), row('tenor', 'basic', 9000), row('alto', custom(3), 200),
  ]);
  assert.equal(repairDisplayOrder(guide, 'alto', custom(3)), 0);
  assert.equal(repairDisplayOrder(guide, 'alto', 'basic'), 1);
  assert.equal(repairDisplayOrder(guide, 'alto', 'overhaul'), 2);
  assert.equal(repairDisplayOrder(guide, 'tenor', 'basic'), 0);
  assert.ok(repairDisplayOrder(guide, 'alto', 'standard') > 2);
});

test('every repair-services page orders its built-in and custom cards by the same display order', () => {
  for (const file of ['repair-services', 'th/repair-services', 'ja/repair-services', 'zh-CN/repair-services']) {
    const page = readFileSync(new URL(`../src/pages/${file}.astro`, import.meta.url), 'utf8');
    assert.equal(page.match(/style=\{`order:\$\{repairDisplayOrder\(repairGuide, (?:saxophone|'bassoon'), '(?:basic|standard|overhaul)'\)\}`\}/g)?.length, 5, file);
    assert.match(page, /import \{[^}]*\w, repairDisplayOrder[^}]*\} from '[./]+\/lib\/repair-guide';/, file);
    assert.equal(page.match(/<CustomRepairCard \{entry\}[^>]*order=\{repairDisplayOrder\(repairGuide, entry\.instrument, entry\.service\)\}/g)?.length, 4, file);
  }
});

test('every repair-services page shows saxophone, then clarinet, then bassoon, then other instruments', () => {
  for (const file of ['repair-services', 'th/repair-services', 'ja/repair-services', 'zh-CN/repair-services']) {
    const page = readFileSync(new URL(`../src/pages/${file}.astro`, import.meta.url), 'utf8');
    const places = ['group="saxophone"', 'group="clarinet"', 'id="bassoon-standard"', 'group="other"'].map(mark => page.indexOf(mark));
    assert.ok(places.every(place => place > 0), file);
    assert.deepEqual(places, [...places].sort((a, b) => a - b), file);
  }
});
