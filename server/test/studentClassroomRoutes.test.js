const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const dbPath = require.resolve('../src/db');
const prisma = {
  attempt: { findUnique: async () => {}, update: async () => {} },
  quizClassroom: { findMany: async () => {} },
  quizExtension: { findMany: async () => {} },
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: prisma };
const classroom = require('../src/services/classroom');
const studentClassroom = require('../src/services/studentClassroom');
const { router } = require('../src/routes/student');

test('a failed Classroom sync does not undo submission, and retry is restricted to the student', async (t) => {
  process.env.CLASSROOM_STUDENT_TURN_IN = '1';
  const attempt = {
    id: 1, quizId: 2, userId: 3, seed: 1, status: 'IN_PROGRESS', answers: [],
    quiz: { teacherId: 4, questions: [], groups: [], maxScore: 10, gradingVersion: 0 },
  };
  t.mock.method(prisma.attempt, 'findUnique', async () => attempt);
  t.mock.method(prisma.attempt, 'update', async ({ data }) => Object.assign(attempt, data));
  t.mock.method(prisma.quizClassroom, 'findMany', async () => [{ courseId: 'course', courseWorkId: 'work' }]);
  t.mock.method(classroom, 'checkStudentAccess', async () => ({ ok: true }));
  t.mock.method(studentClassroom, 'classroomFor', () => ({}));
  t.mock.method(classroom, 'classroomFor', async () => { throw new Error('offline'); });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: Number(req.get('x-user') || 3), role: 'STUDENT', email: 'student@example.test' };
    req.session = req.get('x-impersonated') ? { impersonatorId: 4 } : {};
    next();
  });
  app.use(router);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/attempts/1`;
  const submit = await fetch(`${url}/submit`, { method: 'POST' });
  assert.equal(submit.status, 200);
  const body = await submit.json();
  assert.equal(body.ok, true);
  assert.equal(body.classroomSync.status, 'error');
  assert.equal(attempt.status, 'GRADED');
  assert.ok(attempt.submittedAt);
  assert.deepEqual(JSON.parse(attempt.classroomSyncLinks), [{ courseId: 'course', courseWorkId: 'work' }]);

  const other = await fetch(`${url}/classroom-sync`, { method: 'POST', headers: { 'x-user': '5' } });
  assert.equal(other.status, 404);
  const impersonated = await fetch(`${url}/classroom-sync`, { method: 'POST', headers: { 'x-impersonated': '1' } });
  assert.equal(impersonated.status, 403);
  const retry = await fetch(`${url}/classroom-sync`, { method: 'POST' });
  assert.equal((await retry.json()).status, 'error');
});

test('retry only uses links saved at submission and reports links removed since then', async (t) => {
  process.env.CLASSROOM_STUDENT_TURN_IN = '1';
  const attempt = {
    id: 1, quizId: 2, userId: 3, status: 'GRADED', submittedAt: new Date(),
    classroomSyncLinks: JSON.stringify([{ courseId: 'old', courseWorkId: 'one' }, { courseId: 'removed', courseWorkId: 'two' }]),
    quiz: { teacherId: 4, questions: [], groups: [] }, answers: [],
  };
  t.mock.method(prisma.attempt, 'findUnique', async () => attempt);
  t.mock.method(prisma.quizClassroom, 'findMany', async () => [
    { courseId: 'old', courseWorkId: 'one' },
    { courseId: 'new', courseWorkId: 'three' },
  ]);
  t.mock.method(prisma.quizExtension, 'findMany', async () => []);
  t.mock.method(studentClassroom, 'classroomFor', () => ({}));
  t.mock.method(classroom, 'classroomFor', async () => ({}));
  const turnIn = t.mock.method(studentClassroom, 'turnInEligible', async ({ links }) => ({
    status: 'complete', results: links.map((link) => ({ course: link.courseId, status: 'done' })),
  }));
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: 3, role: 'STUDENT', email: 'student@example.test' };
    req.session = {};
    next();
  });
  app.use(router);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/attempts/1/classroom-sync`;
  const response = await fetch(url, { method: 'POST' });
  assert.deepEqual(await response.json(), { status: 'error', results: [
    { course: 'old', status: 'done' }, { course: 'removed', status: 'error' },
  ] });
  assert.deepEqual(turnIn.mock.calls[0].arguments[0].links.map((link) => link.courseId), ['old']);
  attempt.classroomSyncLinks = null;
  assert.equal((await fetch(url, { method: 'POST' })).status, 409);
  assert.equal(turnIn.mock.callCount(), 1);
  process.env.CLASSROOM_STUDENT_TURN_IN = '0';
  assert.equal((await fetch(url, { method: 'POST' })).status, 403);
});
