import test from 'node:test';
import assert from 'node:assert/strict';
import { bahtToMinor, formatBaht, parseWholeNumber, pickReadyIds } from '../src/lib/royalty.ts';

test('bahtToMinor converts typed baht to whole satang', () => {
  assert.equal(bahtToMinor('1500'), 150_000);
  assert.equal(bahtToMinor('1500.5'), 150_050);
  assert.equal(bahtToMinor('1,500.25'), 150_025);
  assert.equal(bahtToMinor(' 0 '), 0);
});
test('bahtToMinor rejects extra decimals, negatives and blanks', () => {
  for (const bad of ['1.234', '-1', '', 'abc', '1e3', '1.2.3']) assert.equal(bahtToMinor(bad), null);
});
test('formatBaht shows grouped baht with two decimals', () => {
  assert.equal(formatBaht(408_333), '4,083.33');
  assert.equal(formatBaht(0), '0.00');
  assert.equal(formatBaht(5), '0.05');
});

test('parseWholeNumber rejects blanks so an empty rate cannot save as zero', () => {
  assert.equal(parseWholeNumber('13'), 13);
  for (const bad of ['', ' ', '1.5', '-1', 'x']) assert.equal(parseWholeNumber(bad), null);
});
test('pickReadyIds preselects at most 100 ready orders', () => {
  const rows = Array.from({ length: 150 }, (_, i) => ({ orderId: 'o' + i, status: i === 0 ? 'manual_check' : 'ready' }));
  const ids = pickReadyIds(rows);
  assert.equal(ids.length, 100);
  assert.equal(ids.includes('o0'), false);
  assert.equal(ids[0], 'o1');
});

test('the admin menu and page say "ส่วนแบ่ง" / "Revenue share", not royalty', async () => {
  const { readFileSync } = await import('node:fs');
  const files = ['src/layouts/AdminLayout.astro', 'src/pages/admin/royalty.astro', 'src/pages/th/admin/royalty.astro', 'src/components/account/RoyaltyManager.svelte'];
  const text = Object.fromEntries(files.map(f => [f, readFileSync(f, 'utf8')]));
  assert.match(text[files[0]], /label: th \? 'ส่วนแบ่ง' : 'Revenue share'/);
  assert.match(text[files[2]], /title="ส่วนแบ่ง · จัดการร้านค้า"/);
  assert.match(text[files[1]], /title="Revenue share · Seller preparation"/);
  for (const f of files) assert.doesNotMatch(text[f], /ค่าลิขสิทธิ์/, f);
  assert.doesNotMatch(text[files[0]], /label: th \? [^}]*'Royalty'/);
  assert.doesNotMatch(text[files[1]], /title="Royalty/);
});
