import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { repairPriceLabel } from '../src/lib/repair-guide.ts';

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const pages = ['repair-services', 'th/repair-services', 'ja/repair-services', 'zh-CN/repair-services'].map(name => `src/pages/${name}.astro`);

test('the starting price reads naturally in every language, and a service without a price has none', () => {
  assert.equal(repairPriceLabel('en', 1750), 'Start from 1,750 THB');
  assert.equal(repairPriceLabel('th', 1750), 'เริ่มต้น 1,750 THB');
  assert.equal(repairPriceLabel('ja', 1750), '1,750 THB 〜');
  assert.equal(repairPriceLabel('zh-CN', 1750), '起价 1,750 THB');
  for (const price of [null, undefined]) assert.equal(repairPriceLabel('en', price), null);
});
test('every repair card shows its price once, on the button that opens the booking page', () => {
  for (const page of pages) {
    const source = read(page);
    assert.equal(source.match(/<RepairBookButton /g)?.length, 5, page);
    assert.doesNotMatch(source, /card-actions/, page + ' has no separate booking button');
  }
  assert.match(read('src/components/ui/CustomRepairCard.astro'), /<RepairBookButton /);
  assert.doesNotMatch(read('src/components/ui/RepairReference.astro'), /THB|repairPriceLabel/);
  const button = read('src/components/ui/RepairBookButton.astro');
  assert.match(button, /href=\{repairBookingHref\(/);
  assert.match(button, /aria-label=/, 'screen readers still hear that it books an appointment');
});
