import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRoyalty, validateRule, validatePayee, SHARE_RULE_DEFAULTS, DEFAULT_PAYEE_ID } from '../src/lib/royalty.ts';

const rules = SHARE_RULE_DEFAULTS;
const shak = (lineTotalMinor: number, quantity = 1) => ({ productId: 'shakuhachi', quantity, lineTotalMinor });
const mouth = (lineTotalMinor: number, quantity = 1) => ({ productId: 'shakuhachi-mouthpiece', quantity, lineTotalMinor });

test('one shakuhachi: (share - 1500) x 13/30 + 400 baht', () => {
  const r = calculateRoyalty({ grossThbMinor: 1_000_000, feeThbMinor: 0, orderTotalMinor: 1_000_000, shippingMinor: 0, lines: [shak(1_000_000)], rules });
  assert.equal(r.baseMinor, 1_000_000);
  assert.equal(r.totalMinor, 408_333);
});

test('deduction and bonus are per piece', () => {
  const r = calculateRoyalty({ grossThbMinor: 2_000_000, feeThbMinor: 0, orderTotalMinor: 2_000_000, shippingMinor: 0, lines: [shak(2_000_000, 2)], rules });
  assert.equal(r.totalMinor, 816_667);
});

test('mixed order: fee spread by price share, lines added, rounded once', () => {
  const r = calculateRoyalty({ grossThbMinor: 1_000_000, feeThbMinor: 40_000, orderTotalMinor: 1_000_000, shippingMinor: 0, lines: [shak(900_000), mouth(100_000)], rules });
  assert.deepEqual(r.lines.map(l => l.shareMinor), [864_000, 96_000]);
  assert.equal(r.totalMinor, 384_500);
});

test('shipping is converted at the order rate and removed before sharing', () => {
  const r = calculateRoyalty({ grossThbMinor: 105_000, feeThbMinor: 0, orderTotalMinor: 3_000, shippingMinor: 500, lines: [shak(2_500)], rules });
  assert.equal(r.shippingThbMinor, 17_500);
  assert.equal(r.baseMinor, 87_500);
});

test('baht order uses rate 1', () => {
  const r = calculateRoyalty({ grossThbMinor: 1_000_000, feeThbMinor: 0, orderTotalMinor: 1_000_000, shippingMinor: 100_000, lines: [shak(900_000)], rules });
  assert.equal(r.shippingThbMinor, 100_000);
  assert.equal(r.baseMinor, 900_000);
});

test('a line below its deduction keeps only the bonus', () => {
  const r = calculateRoyalty({ grossThbMinor: 100_000, feeThbMinor: 0, orderTotalMinor: 100_000, shippingMinor: 0, lines: [shak(100_000)], rules });
  assert.equal(r.totalMinor, 40_000);
});

test('a formula that comes out negative pays 0 and flags the line', () => {
  const plain = [{ payeeId: DEFAULT_PAYEE_ID, productId: 'shakuhachi', active: true, formula: '(share - 1500 * qty) * 13 / 30' }];
  const r = calculateRoyalty({ grossThbMinor: 100_000, feeThbMinor: 0, orderTotalMinor: 100_000, shippingMinor: 0, lines: [shak(100_000)], rules: plain });
  assert.equal(r.totalMinor, 0);
  assert.deepEqual(r.lines[0].flags, ['negative_line']);
});

test('a formula that cannot be worked out (divides by zero or is invalid) pays 0 and flags the line', () => {
  for (const formula of ['share / (qty - 1)', 'share +']) {
    const bad = [{ payeeId: DEFAULT_PAYEE_ID, productId: 'shakuhachi', active: true, formula }];
    const r = calculateRoyalty({ grossThbMinor: 100_000, feeThbMinor: 0, orderTotalMinor: 100_000, shippingMinor: 0, lines: [shak(100_000)], rules: bad });
    assert.equal(r.totalMinor, 0, formula);
    assert.deepEqual(r.lines[0].flags, ['formula_error'], formula);
  }
});

test('fee, shipping and gross are available to a formula in baht', () => {
  const custom = [{ payeeId: DEFAULT_PAYEE_ID, productId: 'shakuhachi', active: true, formula: 'base * 0.1 + fee + shipping + qty' }];
  const r = calculateRoyalty({ grossThbMinor: 105_000, feeThbMinor: 3_000, orderTotalMinor: 3_000, shippingMinor: 500, lines: [shak(2_500)], rules: custom });
  // base 845.00, fee 30.00, shipping 175.00, qty 1 -> 84.5 + 30 + 175 + 1
  assert.equal(r.totalMinor, 29_050);
});

test('products without an active rule earn nothing and are not flagged', () => {
  const r = calculateRoyalty({ grossThbMinor: 500_000, feeThbMinor: 0, orderTotalMinor: 500_000, shippingMinor: 0,
    lines: [{ productId: 'endplug', quantity: 1, lineTotalMinor: 500_000 }], rules });
  assert.equal(r.totalMinor, 0);
  assert.deepEqual(r.lines[0].flags, []);
  const off = calculateRoyalty({ grossThbMinor: 500_000, feeThbMinor: 0, orderTotalMinor: 500_000, shippingMinor: 0,
    lines: [shak(500_000)], rules: rules.map(rule => ({ ...rule, active: false })) });
  assert.equal(off.totalMinor, 0);
});

test('an order with no merchandise value earns nothing', () => {
  const r = calculateRoyalty({ grossThbMinor: 100_000, feeThbMinor: 0, orderTotalMinor: 100_000, shippingMinor: 100_000, lines: [shak(0)], rules });
  assert.equal(r.totalMinor, 0);
});

test('validateRule accepts a good rule and rejects bad ones', () => {
  const good = { payeeId: DEFAULT_PAYEE_ID, productId: 'shakuhachi', active: true, formula: 'max(0, (share - 1500 * qty) * 13 / 30) + 400 * qty' };
  assert.deepEqual(validateRule(good), good);
  assert.deepEqual(validateRule({ ...good, formula: '  share * 0.1  ' }), { ...good, formula: 'share * 0.1' });
  for (const bad of [
    { ...good, formula: '' }, { ...good, formula: 'share +' }, { ...good, formula: 'price * 2' }, { ...good, formula: 'share / 0' },
    { ...good, formula: 'x'.repeat(301) }, { ...good, formula: 5 }, { ...good, payeeId: 'not-a-uuid' }, { ...good, payeeId: undefined },
    { ...good, productId: 'Bad Slug' }, { ...good, active: 'yes' }, { ...good, extra: 1 }, null, 'x',
  ]) assert.equal(validateRule(bad), null, JSON.stringify(bad));
});

test('validatePayee trims the name and only accepts a real uuid id', () => {
  assert.deepEqual(validatePayee({ name: '  ภูรี ', active: true }), { name: 'ภูรี', active: true });
  assert.deepEqual(validatePayee({ id: DEFAULT_PAYEE_ID, name: 'Mai', active: false }), { id: DEFAULT_PAYEE_ID, name: 'Mai', active: false });
  for (const bad of [{ name: '', active: true }, { name: '   ', active: true }, { name: 'x'.repeat(81), active: true }, { name: 'a\nb', active: true },
    { name: 'A', active: 'yes' }, { id: 'nope', name: 'A', active: true }, { name: 'A', active: true, extra: 1 }, null, 'x'])
    assert.equal(validatePayee(bad), null, JSON.stringify(bad));
});
