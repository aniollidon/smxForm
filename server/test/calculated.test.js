const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, instantiate, validateDefinition, personalize } = require('../src/grading/calculated');
const { scoreQuestion } = require('../src/grading');

const question = {
  id: 5,
  type: 'CALCULATED',
  points: 2,
  text: 'Un cotxe fa {d} km en {t} h. Quina és la velocitat mitjana? (doble: {=2*{d}})',
  config: { variables: [{ name: 'd', min: 100, max: 200, decimals: 0 }, { name: 't', min: 2, max: 4, decimals: 1 }] },
  answerKey: { formula: '{d}/{t}', tolerance: 0.01, toleranceType: 'nominal' },
};

test('evaluates formulas with precedence, functions and variables', () => {
  assert.equal(evaluate('2+3*4', {}), 14);
  assert.equal(evaluate('-2**2', {}), -4);
  assert.equal(evaluate('sqrt({a})+pow(2,3)+pi()', { a: 9 }), 11 + Math.PI);
  assert.throws(() => evaluate('process.exit()', {}));
  assert.throws(() => evaluate('{x}+1', {}), /desconeguda/);
});

test('instantiation is deterministic per seed, within ranges, and varies between seeds', () => {
  const a = instantiate(question, 123);
  assert.deepEqual(instantiate(question, 123), a);
  assert.ok(a.values.d >= 100 && a.values.d <= 200);
  assert.match(a.text, new RegExp(`${a.values.d} km en ${a.values.t.toFixed(1)} h`));
  assert.ok(a.text.includes(`doble: ${2 * a.values.d}`));
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map((s) => instantiate(question, s).text)).size > 1);
});

test('list variables choose a configured value without rounding', () => {
  const listed = {
    ...question,
    config: { variables: [{ name: 'x', mode: 'list', min: 0, max: 0, decimals: 0, values: [1.25, 2.75, 4] }] },
    text: 'Valor {x}',
    answerKey: { formula: '{x}' },
  };
  const first = instantiate(listed, 123);
  assert.deepEqual(instantiate(listed, 123), first);
  assert.ok([1.25, 2.75, 4].includes(first.values.x));
  assert.equal(first.text, `Valor ${first.values.x}`);
  assert.equal(validateDefinition(listed.text, listed.config, listed.answerKey), null);
  assert.match(validateDefinition('x', { variables: [{ name: 'x', mode: 'list', values: [] }] }, { formula: '{x}' }), /Llista invàlida/);
});

test('range steps generate only reachable values and use the same value in the text and formula', () => {
  const stepped = {
    ...question,
    text: 'Valor {x}; doble {=2*{x}}',
    config: { variables: [{ name: 'x', min: 100, max: 500, decimals: 0, step: 100 }] },
    answerKey: { formula: '{x}*2' },
  };
  const values = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const result = instantiate(stepped, seed);
    values.add(result.values.x);
    assert.equal(result.expected, result.values.x * 2);
    assert.equal(result.text, `Valor ${result.values.x}; doble ${result.expected}`);
    assert.deepEqual(instantiate(stepped, seed), result);
  }
  assert.deepEqual([...values].sort((a, b) => a - b), [100, 200, 300, 400, 500]);
  assert.equal(validateDefinition(stepped.text, stepped.config, stepped.answerKey), null);

  stepped.config.variables[0] = { name: 'x', min: -0.3, max: 0.4, decimals: 1, step: 0.2 };
  const decimalValues = new Set(Array.from({ length: 100 }, (_, seed) => instantiate(stepped, seed).values.x));
  assert.deepEqual([...decimalValues].sort((a, b) => a - b), [-0.3, -0.1, 0.1, 0.3]);
  stepped.config.variables[0] = { name: 'x', min: 2, max: 2, decimals: 0, step: 10 };
  assert.equal(instantiate(stepped, 1).values.x, 2);
});

test('range steps require positive values compatible with decimals and safe range sizes', () => {
  const check = (v) => validateDefinition('Valor {x}', { variables: [{ name: 'x', min: 0, max: 1, decimals: 1, ...v }] }, { formula: '{x}' });
  for (const step of [0, -1, Infinity, 0.01]) assert.match(check({ step }), /salt/i);
  assert.match(check({ min: 0.05, step: 0.1 }), /salt/i);
  assert.match(check({ max: 0.15, step: 0.1 }), /salt/i);
  assert.match(check({ max: 1e10, step: 0.1 }), /salt/i);
  assert.equal(check({ step: 0.1 }), null);
});

test('grades numeric answers with tolerance and decimal comma', () => {
  const { expected } = instantiate(question, 77);
  const grade = (v) => scoreQuestion({ ...question, seed: 77 }, v).score;
  assert.equal(grade(String(expected.toFixed(4)).replace('.', ',')), 2);
  assert.equal(grade(String(expected + 0.005)), 2);
  assert.equal(grade(String(expected + 1)), 0);
  assert.equal(grade('abc'), 0);
});

test('relative tolerance and validation', () => {
  const rel = { ...question, seed: 3, answerKey: { formula: '{d}', tolerance: 0.1, toleranceType: 'relative' } };
  const { values } = instantiate(rel, 3);
  assert.equal(scoreQuestion(rel, String(values.d * 1.05)).score, 2);
  assert.equal(scoreQuestion(rel, String(values.d * 1.2)).score, 0);
  assert.equal(validateDefinition(question.text, question.config, question.answerKey), null);
  assert.match(validateDefinition('x', question.config, { formula: '{z}*2' }), /desconeguda/);
  assert.match(validateDefinition('x', { variables: [{ name: 'a', min: 5, max: 1, decimals: 0 }] }, { formula: '{a}' }), /mínim/);
});

test('personalize adds rendered text and expected answer', () => {
  const p = personalize(question, 9);
  assert.ok(!p.text.includes('{d}'));
  assert.equal(typeof p.answerKey.expected, 'number');
});
