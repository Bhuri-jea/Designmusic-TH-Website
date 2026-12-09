import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRepairDetails } from '../src/lib/repair-details.ts';

test('dash lines become check-mark items and other lines stay paragraphs', () => {
  assert.deepEqual(parseRepairDetails('Includes:\n- Pad adjustment\n-  Cork replacement\n\n* Body cleaning\nFinal quote after inspection.'), [
    { kind: 'text', text: 'Includes:' },
    { kind: 'list', items: ['Pad adjustment', 'Cork replacement', 'Body cleaning'] },
    { kind: 'text', text: 'Final quote after inspection.' },
  ]);
});

test('Thai and Japanese bullets, CRLF, and stray dashes', () => {
  assert.deepEqual(parseRepairDetails('- ตรวจนวม\r\n• タンポ調整\r\n-\r\n-5% discount\r\nline one\r\nline two'), [
    { kind: 'list', items: ['ตรวจนวม', 'タンポ調整'] },
    { kind: 'text', text: '-\n-5% discount\nline one\nline two' },
  ]);
  assert.deepEqual(parseRepairDetails(undefined), []);
});
