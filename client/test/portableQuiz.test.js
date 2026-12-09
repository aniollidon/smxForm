import test from 'node:test';
import assert from 'node:assert/strict';
import { exportQuiz, parsePortableQuestions, parsePortableQuiz } from '../src/portableQuiz.js';
import { toPayload } from '../src/questionModel.js';

const image = 'data:image/png;base64,aGVsbG8=';

test('round-trips semantic answers for every supported question type', () => {
  const quiz = {
    title: 'Prova', description: 'Descripció', maxScore: 12, shuffleQuestions: true, allowRetry: true,
    maxAttempts: 3, negativePenalty: 0.25, gradeToExport: 'LAST', showResults: 'FULL', showResultsFrom: null, showReferenceAnswer: false,
    questions: [
      { type: 'MCQ', text: 'Tria', points: 2, required: true, shuffleOptions: true, config: { multiple: true, allowClipboard: true, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] }, answerKey: { correct: ['b'], allOrNothing: true } },
      { type: 'TRUE_FALSE', text: 'Cert?', points: 1, required: false, shuffleOptions: false, config: {}, answerKey: { correct: false } },
      { type: 'MATCHING', text: 'Relaciona', points: 3, required: false, shuffleOptions: true, config: { left: [{ id: 'l1', text: 'Un' }, { id: 'l2', text: 'Dos' }], right: [{ id: 'r1', text: 'Primer' }, { id: 'r2', text: 'Segon' }, { id: 'r3', text: 'Extra' }] }, answerKey: { pairs: { l1: 'r2', l2: 'r1' }, allOrNothing: true } },
      { type: 'ORDERING', text: 'Ordena', points: 2, required: true, shuffleOptions: true, config: { items: [{ id: 'o1', text: 'Primer' }, { id: 'o2', text: 'Segon' }, { id: 'o3', text: 'Tercer' }] }, answerKey: { order: ['o2', 'o3', 'o1'], allOrNothing: true } },
      { type: 'IMAGE_LABEL', text: 'Etiqueta', points: 2, required: false, shuffleOptions: false, imageUrl: 'q_image.png', config: { points: [{ id: 'p1', x: 12, y: 34 }], labels: ['Cor', 'Pulmó', 'Extra'] }, answerKey: { labels: { p1: 'Cor' } } },
      { type: 'SHORT_TEXT', text: 'Breu', points: 1, required: false, shuffleOptions: false, config: {}, answerKey: { accepted: ['àtom', 'element'], regex: '^e' } },
      { type: 'LONG_TEXT', text: 'Llarga', points: 2, required: false, shuffleOptions: false, config: {}, answerKey: { reference: 'Resposta model' } },
      { type: 'TABLE', text: 'Completa', points: 2, required: true, shuffleOptions: false, config: { columns: ['Any', 'Població'], rows: ['Barcelona'] }, answerKey: { reference: 'Dades del cens' } },
      { type: 'IMAGE_UPLOAD', text: 'Adjunta', points: 1, required: false, shuffleOptions: false, config: {}, answerKey: {} },
    ],
  };
  const parsed = parsePortableQuiz(exportQuiz(quiz, { 'q_image.png': image }));
  assert.equal(parsed.title, quiz.title);
  assert.equal(parsed.showReferenceAnswer, false);
  assert.deepEqual(parsed.drafts.map((question) => question.type), quiz.questions.map((question) => question.type));
  assert.equal(parsed.drafts[0].allowClipboard, true);
  assert.equal(parsed.drafts[0].allOrNothing, true);
  assert.equal(parsed.drafts[1].allowClipboard, false);
  assert.equal(exportQuiz(quiz).questions[0].allowClipboard, true);
  assert.deepEqual(parsed.drafts[0].opts.map(({ text, correct }) => ({ text, correct })), [{ text: 'A', correct: false }, { text: 'B', correct: true }]);
  assert.equal(parsed.drafts[1].correct, false);
  assert.deepEqual(parsed.drafts[2].pairs, [{ left: 'Un', right: 'Segon' }, { left: 'Dos', right: 'Primer' }]);
  assert.equal(parsed.drafts[2].distractors, 'Extra');
  assert.equal(parsed.drafts[2].allOrNothing, true);
  assert.deepEqual(parsed.drafts[3].items.map(({ text }) => text), ['Segon', 'Tercer', 'Primer']);
  assert.equal(parsed.drafts[3].allOrNothing, true);
  assert.equal(parsed.drafts[4].image, image);
  assert.deepEqual(parsed.drafts[4].points_.map(({ x, y, label }) => ({ x, y, label })), [{ x: 12, y: 34, label: 'Cor' }]);
  assert.deepEqual(parsed.drafts[5].accepted, 'àtom\nelement');
  assert.equal(parsed.drafts[6].reference, 'Resposta model');
  assert.deepEqual(parsed.drafts[7].tableColumns, ['Any', 'Població']);
  assert.deepEqual(parsed.drafts[7].tableRows, ['Barcelona']);
  assert.equal(parsed.drafts[7].reference, 'Dades del cens');
  assert.equal(parsed.drafts[8].type, 'IMAGE_UPLOAD');
});

test('rejects unsupported versions and malformed question fields', () => {
  assert.throws(() => parsePortableQuiz({ format: 'palamForm.quiz', version: 2, title: 'Prova', questions: [] }), /Versió no compatible/);
  assert.throws(() => parsePortableQuiz({ format: 'palamForm.quiz', version: 1, title: 'Prova', questions: [{ type: 'MCQ', text: 'Tria', options: [{ text: 'A' }] }] }), /entre 2 i 12/);
  assert.throws(() => parsePortableQuiz({ format: 'palamForm.quiz', version: 1, title: 'Prova', questions: [{ type: 'MCQ', text: 'Tria', options: [{ text: 'A', correct: true }, { text: 'B', correct: true }] }] }), /exactament una/);
  assert.throws(() => parsePortableQuiz({ format: 'palamForm.quiz', version: 1, title: 'Prova', questions: [{ type: 'SHORT_TEXT', text: 'Breu', regex: 'x'.repeat(201) }] }), /fins a 200/);
  assert.throws(() => parsePortableQuiz({ format: 'palamForm.quiz', version: 1, title: 'Prova', questions: [{ type: 'ORDERING', text: 'Ordena', items: ['Un'] }] }), /entre 2 i 30/);
  assert.throws(() => parsePortableQuiz({ format: 'palamForm.quiz', version: 1, title: 'Prova', settings: { showReferenceAnswer: 'no' }, questions: [{ type: 'TRUE_FALSE', text: 'Cert?', correct: true }] }), /booleà/);
});

test('imports matching questions without optional distractors through both entry points', () => {
  const question = {
    type: 'MATCHING', text: 'Relaciona',
    pairs: [{ left: 'Vector Query', right: 'Pany' }, { left: 'Vector Key', right: 'Clau' }],
  };
  const quiz = { format: 'palamForm.quiz', version: 1, title: 'Prova', questions: [question] };
  for (const draft of [parsePortableQuiz(quiz).drafts[0], parsePortableQuestions([question])[0], parsePortableQuestions(question)[0]]) {
    assert.deepEqual(draft.pairs, question.pairs);
    assert.equal(draft.distractors, '');
    const payload = toPayload(draft);
    assert.deepEqual(payload.config.right.map((item) => item.text), ['Pany', 'Clau']);
    assert.deepEqual(payload.answerKey.pairs, { l0: 'r0', l1: 'r1' });
  }
  assert.equal(parsePortableQuestions({ ...question, distractors: null })[0].distractors, '');
});

test('validates matching distractor types and the total response limit', () => {
  const question = {
    type: 'MATCHING', text: 'Relaciona',
    pairs: [{ left: 'A', right: '1' }, { left: 'B', right: '2' }],
  };
  const distractors = Array.from({ length: 13 }, (_, index) => `Extra ${index}`);
  assert.equal(parsePortableQuestions({ ...question, distractors })[0].distractors, distractors.join('\n'));
  for (const invalid of ['extra', [42], [...distractors, 'massa']]) {
    assert.throws(() => parsePortableQuestions({ ...question, distractors: invalid }), /MATCHING: «distractors»/);
  }
});

test('imports calculated variables generated from a list', () => {
  const parsed = parsePortableQuiz({
    format: 'palamForm.quiz',
    version: 1,
    title: 'Llista',
    questions: [{
      type: 'CALCULATED',
      text: 'Valor {x}',
      variables: [{ name: 'x', mode: 'list', values: [1.25, 2, 4.5] }],
      formula: '{x}',
    }],
  });
  assert.equal(parsed.drafts[0].vars[0].mode, 'list');
  assert.equal(parsed.drafts[0].vars[0].values, '1.25\n2\n4.5');
});

test('portable calculated questions preserve and validate range steps', () => {
  const question = { type: 'CALCULATED', text: 'Valor {x}', variables: [{ name: 'x', min: 100, max: 500, step: 100, decimals: 0 }], formula: '{x}' };
  const draft = parsePortableQuestions(question)[0];
  assert.equal(draft.vars[0].step, 100);
  const payload = toPayload(draft);
  const exported = exportQuiz({ title: 'Rangs', questions: [payload] });
  assert.equal(exported.questions[0].variables[0].step, 100);
  assert.equal(parsePortableQuiz(exported).drafts[0].vars[0].step, 100);
  for (const step of [0, -1, '100', null]) {
    assert.throws(() => parsePortableQuestions({ ...question, variables: [{ ...question.variables[0], step }] }), /CALCULATED/);
  }
});

test('round-trips numeric answer validation settings', () => {
  const quiz = {
    title: 'Respostes numèriques',
    questions: [
      { type: 'IMAGE_LABEL', text: 'Etiqueta', points: 1, required: true, shuffleOptions: false, imageUrl: 'q_image.png', config: { points: [{ id: 'p1', x: 20, y: 30, numeric: true }], labels: null }, answerKey: { labels: { p1: '3.5' } } },
      { type: 'SHORT_TEXT', text: 'Quin valor?', points: 1, required: true, shuffleOptions: false, config: { numericAnswer: true }, answerKey: { accepted: ['2.0'] } },
      { type: 'FILL_BLANKS', text: '___ i ___', points: 1, required: true, shuffleOptions: false, config: { numericBlanks: [true, false] }, answerKey: { blanks: [['1'], ['dos']] } },
      { type: 'CALCULATED', text: 'Valor {x}', points: 1, required: true, shuffleOptions: false, config: { variables: [{ name: 'x', mode: 'range', min: 1, max: 2, decimals: 0 }] }, answerKey: { formula: '{x}' } },
    ],
  };
  const parsed = parsePortableQuiz(exportQuiz(quiz, { 'q_image.png': image }));
  assert.equal(parsed.drafts[0].points_[0].numeric, true);
  assert.equal(parsed.drafts[1].numericAnswer, true);
  assert.deepEqual(parsed.drafts[2].numericBlanks, [true, false]);
  assert.equal(parsed.drafts[3].numericAnswer, true);
});