import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

type Rule = { source: string; headers: { key: string; value: string }[] };
const config = () => JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { headers: Rule[] };
const sitewide = () => {
  const rule = config().headers.find((entry) => entry.source === '/(.*)');
  assert.ok(rule, 'a rule for every path');
  return Object.fromEntries(rule.headers.map((header) => [header.key.toLowerCase(), header.value]));
};

test('every response carries the baseline security headers', () => {
  const headers = sitewide();
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(headers['referrer-policy'], 'strict-origin-when-cross-origin');
  for (const feature of ['camera', 'microphone', 'geolocation']) assert.match(headers['permissions-policy'], new RegExp(`${feature}=\\(\\)`));
});

test('headers that could break Stripe, Turnstile or the map embed are not set', () => {
  const headers = sitewide();
  for (const key of ['content-security-policy', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy'])
    assert.equal(headers[key], undefined, key);
  assert.doesNotMatch(headers['permissions-policy'], /payment=\(\)/);
});
