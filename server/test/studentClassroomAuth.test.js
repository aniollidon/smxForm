const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const dbPath = require.resolve('../src/db');
const prisma = { attempt: { findFirst: async () => {} }, quizClassroom: { count: async () => {} } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: prisma };
const studentClassroom = require('../src/services/studentClassroom');
const { router } = require('../src/auth');

test('student OAuth requires a matching, single-use state and the original user', async (t) => {
  process.env.CLASSROOM_STUDENT_TURN_IN = '1';
  t.mock.method(prisma.attempt, 'findFirst', async () => ({ id: 8, quizId: 2 }));
  t.mock.method(prisma.quizClassroom, 'count', async () => 1);
  t.mock.method(studentClassroom, 'authUrl', (state) => `/mock?state=${state}`);
  const authorize = t.mock.method(studentClassroom, 'authorize', async () => {});
  const session = {};
  const app = express();
  app.use((req, _res, next) => {
    req.session = session;
    req.user = { id: Number(req.get('x-user') || 3), role: 'STUDENT', email: 'student@example.test' };
    next();
  });
  app.use(router);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const start = () => fetch(`${base}/student-classroom?attempt=8`, { redirect: 'manual' });
  const callback = (state, headers) => fetch(`${base}/student-classroom/callback?state=${state}&code=abc`, { redirect: 'manual', headers });

  await start();
  const firstState = session.studentClassroomOAuth.state;
  assert.equal((await callback(firstState, { 'x-user': '4' })).status, 400);
  assert.equal(authorize.mock.callCount(), 0);
  assert.equal((await callback(firstState)).status, 400);

  await start();
  const secondState = session.studentClassroomOAuth.state;
  assert.notEqual(firstState, secondState);
  const response = await callback(secondState);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/attempt/8?classroom=connected');
  assert.equal(authorize.mock.callCount(), 1);
  assert.equal((await callback(secondState)).status, 400);
});
