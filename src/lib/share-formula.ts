// A small, safe calculator for the owner-typed share formulas. It reads the text itself
// (numbers, + - * / ( ), a few named values and functions); nothing is passed to eval or Function.
export const FORMULA_VARIABLES = ['share', 'qty', 'base', 'fee', 'shipping', 'gross'] as const;
export type FormulaVariable = (typeof FORMULA_VARIABLES)[number];
export type FormulaVars = Record<FormulaVariable, number>;
export const FORMULA_MAX_LENGTH = 300;

type Compiled = { ok: true; run: (vars: FormulaVars) => number } | { ok: false; error: 'empty' | 'too_long' | 'syntax' | 'unknown_name' };
type Node = (vars: FormulaVars) => number;

// name -> [min args, max args, implementation]
const FUNCTIONS: Record<string, [number, number, (...args: number[]) => number]> = {
  max: [1, 10, Math.max], min: [1, 10, Math.min], round: [1, 1, Math.round], floor: [1, 1, Math.floor], ceil: [1, 1, Math.ceil], abs: [1, 1, Math.abs],
};
const MAX_DEPTH = 25;

class Failure extends Error {
  code: 'syntax' | 'unknown_name';
  constructor(code: 'syntax' | 'unknown_name') { super(code); this.code = code; }
}

type Token = { kind: 'num'; value: number } | { kind: 'id'; value: string } | { kind: 'op'; value: string };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const source = text.replace(/×/g, '*').replace(/÷/g, '/');
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) { i++; continue; }
    const number = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(source.slice(i));
    if (number) { tokens.push({ kind: 'num', value: Number(number[0]) }); i += number[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
    if (id) { tokens.push({ kind: 'id', value: id[0].toLowerCase() }); i += id[0].length; continue; }
    if ('+-*/(),'.includes(ch)) { tokens.push({ kind: 'op', value: ch }); i++; continue; }
    throw new Failure('syntax');
  }
  return tokens;
}

function parse(tokens: Token[]): Node {
  let at = 0, depth = 0;
  const peek = () => tokens[at];
  const isOp = (value: string) => peek()?.kind === 'op' && peek().value === value;
  const take = (value: string) => { if (!isOp(value)) throw new Failure('syntax'); at++; };
  const guard = () => { if (++depth > MAX_DEPTH) throw new Failure('syntax'); };

  function expression(): Node {
    guard();
    let left = term();
    while (isOp('+') || isOp('-')) {
      const plus = peek().value === '+'; at++;
      const a = left, b = term();
      left = plus ? v => a(v) + b(v) : v => a(v) - b(v);
    }
    depth--;
    return left;
  }
  function term(): Node {
    let left = unary();
    while (isOp('*') || isOp('/')) {
      const times = peek().value === '*'; at++;
      const a = left, b = unary();
      left = times ? v => a(v) * b(v) : v => a(v) / b(v);
    }
    return left;
  }
  function unary(): Node {
    if (isOp('-')) { at++; guard(); const inner = unary(); depth--; return v => -inner(v); }
    if (isOp('+')) { at++; guard(); const inner = unary(); depth--; return inner; }
    return primary();
  }
  function primary(): Node {
    const token = peek();
    if (!token) throw new Failure('syntax');
    if (token.kind === 'num') { at++; const value = token.value; return () => value; }
    if (token.kind === 'id') {
      at++;
      if (isOp('(')) {
        const fn = Object.hasOwn(FUNCTIONS, token.value) ? FUNCTIONS[token.value] : undefined;
        if (!fn) throw new Failure('unknown_name');
        at++;
        const args: Node[] = [expression()];
        while (isOp(',')) { at++; args.push(expression()); }
        take(')');
        if (args.length < fn[0] || args.length > fn[1]) throw new Failure('syntax');
        return v => fn[2](...args.map(arg => arg(v)));
      }
      if (!(FORMULA_VARIABLES as readonly string[]).includes(token.value)) throw new Failure('unknown_name');
      const name = token.value as FormulaVariable;
      return v => v[name];
    }
    if (isOp('(')) { at++; const inner = expression(); take(')'); return inner; }
    throw new Failure('syntax');
  }

  const root = expression();
  if (at !== tokens.length) throw new Failure('syntax');
  return root;
}

export function compileFormula(text: string): Compiled {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty' };
  if (text.length > FORMULA_MAX_LENGTH) return { ok: false, error: 'too_long' };
  try { return { ok: true, run: parse(tokenize(text)) }; }
  catch (error) { if (error instanceof Failure) return { ok: false, error: error.code }; throw error; }
}
