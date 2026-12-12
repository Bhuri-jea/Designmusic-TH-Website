import test from 'node:test';
import assert from 'node:assert/strict';
import { bahtToMinor, formatBaht } from '../src/lib/royalty.ts';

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
