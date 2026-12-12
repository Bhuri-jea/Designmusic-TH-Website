import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRoyalty, validateRule, ROYALTY_RULE_DEFAULTS } from '../src/lib/royalty.ts';

const rules = ROYALTY_RULE_DEFAULTS;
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

test('a line below its deduction keeps only the bonus and is flagged', () => {
  const r = calculateRoyalty({ grossThbMinor: 100_000, feeThbMinor: 0, orderTotalMinor: 100_000, shippingMinor: 0, lines: [shak(100_000)], rules });
  assert.equal(r.totalMinor, 40_000);
  assert.deepEqual(r.lines[0].flags, ['negative_line']);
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
  const good = { productId: 'shakuhachi', active: true, deductionMinor: 150_000, numerator: 13, denominator: 30, bonusMinor: 40_000 };
  assert.deepEqual(validateRule(good), good);
  for (const bad of [
    { ...good, denominator: 0 }, { ...good, numerator: 31 }, { ...good, numerator: -1 }, { ...good, deductionMinor: -1 },
    { ...good, bonusMinor: 1.5 }, { ...good, productId: 'Bad Slug' }, { ...good, active: 'yes' }, null, 'x',
  ]) assert.equal(validateRule(bad), null);
});
