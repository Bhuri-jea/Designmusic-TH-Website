import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFormula, FORMULA_VARIABLES } from '../src/lib/share-formula.ts';

const vars = { share: 10_000, qty: 2, base: 12_000, fee: 300, shipping: 500, gross: 12_800 };
const run = (text: string, v = vars) => {
  const compiled = compileFormula(text);
  assert.equal(compiled.ok, true, text);
  return compiled.ok ? compiled.run(v) : NaN;
};

test('arithmetic follows normal precedence, brackets and unary minus', () => {
  assert.equal(run('1 + 2 * 3'), 7);
  assert.equal(run('(1 + 2) * 3'), 9);
  assert.equal(run('10 / 4'), 2.5);
  assert.equal(run('-3 + 5'), 2);
  assert.equal(run('2 * -3'), -6);
  assert.equal(run('1.5 * 2'), 3);
  assert.equal(run('.5 + 1'), 1.5);
  assert.equal(run('10 - 2 - 3'), 5);
});

test('the shakuhachi formula gives the same figure as the old fixed rule', () => {
  assert.equal(Math.round(run('max(0, (share - 1500 * qty) * 13 / 30) + 400 * qty', { ...vars, share: 20_000 }) * 100), 816_667);
});

test('every variable is available and names are case-insensitive', () => {
  for (const name of FORMULA_VARIABLES) assert.equal(run(name), vars[name], name);
  assert.equal(run('SHARE + Qty'), 10_002);
});

test('functions: max, min, round, floor, ceil, abs', () => {
  assert.equal(run('max(1, 5, 3)'), 5);
  assert.equal(run('min(4, 2)'), 2);
  assert.equal(run('round(2.5)'), 3);
  assert.equal(run('floor(2.9)'), 2);
  assert.equal(run('ceil(2.1)'), 3);
  assert.equal(run('abs(-7)'), 7);
});

test('the typed multiplication and division signs are accepted', () => {
  assert.equal(run('3 × 4 ÷ 2'), 6);
});

test('bad formulas are rejected with a reason and never evaluated', () => {
  const reason = (text: string) => { const c = compileFormula(text); return c.ok ? 'ok' : c.error; };
  assert.equal(reason(''), 'empty');
  assert.equal(reason('   '), 'empty');
  assert.equal(reason('1 +'), 'syntax');
  assert.equal(reason('(1 + 2'), 'syntax');
  assert.equal(reason('1 2'), 'syntax');
  assert.equal(reason('share $ 2'), 'syntax');
  assert.equal(reason('2 qty'), 'syntax');
  assert.equal(reason('price * 2'), 'unknown_name');
  assert.equal(reason('process.exit(1)'), 'syntax');
  assert.equal(reason('constructor'), 'unknown_name');
  assert.equal(reason('__proto__'), 'unknown_name');
  assert.equal(reason('pow(2, 3)'), 'unknown_name');
  assert.equal(reason('round(1, 2)'), 'syntax');
  assert.equal(reason('max()'), 'syntax');
  assert.equal(reason('share(2)'), 'unknown_name');
  assert.equal(reason('x'.repeat(301)), 'too_long');
  assert.equal(reason('('.repeat(60) + '1' + ')'.repeat(60)), 'syntax');
});

test('division by zero gives a non-finite number the caller can reject', () => {
  assert.equal(Number.isFinite(run('1 / 0')), false);
  assert.equal(Number.isFinite(run('share / (qty - 2)')), false);
});
