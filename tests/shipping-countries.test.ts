import test from 'node:test';
import assert from 'node:assert/strict';
import { withThailand } from '../src/lib/shipping-countries.ts';

test('Thailand is always an allowed destination and is listed first', () => {
  assert.deepEqual(withThailand(undefined), ['TH']);
  assert.deepEqual(withThailand([]), ['TH']);
  assert.deepEqual(withThailand(['JP', 'US']), ['TH', 'JP', 'US']);
  assert.deepEqual(withThailand(['JP', 'TH', 'US']), ['TH', 'JP', 'US']);
  assert.deepEqual(withThailand(['JP', 5, null]), ['TH', 'JP']);
});
