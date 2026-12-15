const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const express = require('express');
const { ZodError } = require('zod');

test('shared teachers can collaborate while unshared quizzes remain private and admins can access all', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palamform-sharing-'));
  const env = { ...process.env, DATABASE_URL: `file:${path.join(dir, 'test.db')}` };
  const prismaCli = path.join(__dirname, '../node_modules/.bin/prisma');
  const generatedDbPath = path.join(__dirname, '../prisma/schema.prisma');
  const prismaCommand = (args) => {
    const result = spawnSync(prismaCli, args, { env, encoding: 'utf8' });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  };
  let server;
  let prisma;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  try {
    prismaCommand(['db', 'push', '--schema', generatedDbPath, '--skip-generate']);
    process.env.DATABASE_URL = env.DATABASE_URL;
    prisma = require('../src/db');
    const owner = await prisma.user.create({ data: { email: 'owner@example.test', role: 'TEACHER' } });
    const collaborator = await prisma.user.create({ data: { email: 'collaborator@example.test', role: 'TEACHER' } });
    const outsider = await prisma.user.create({ data: { email: 'outsider@example.test', role: 'TEACHER' } });
    const admin = await prisma.user.create({ data: { email: 'admin@example.test', role: 'TEACHER_ADMIN' } });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: Number(req.get('x-teacher-id')), role: req.get('x-teacher-role') || 'TEACHER' };
      next();
    });
    app.use('/api/teacher', require('../src/routes/teacher'));
    app.use((error, _req, res, _next) => {
      res.status(error instanceof ZodError ? 400 : error.status || 500).json({ error: error.message });
    });
    server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const request = async (endpoint, { method = 'GET', body, teacher = owner, role = 'TEACHER' } = {}) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/teacher${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-teacher-id': String(teacher.id), 'x-teacher-role': role },
        ...(body && { body: JSON.stringify(body) }),
      });
      return { status: response.status, data: await response.json() };
    };

    const owned = await request('/quizzes', { method: 'POST', body: { title: 'Pràctica compartida', subject: 'Matemàtiques' } });
    const privateQuiz = await request('/quizzes', { method: 'POST', teacher: outsider, body: { title: 'Privada' } });
    assert.equal(owned.status, 201);
    assert.equal(privateQuiz.status, 201);
    assert.equal((await request('/quizzes', { teacher: collaborator })).data.length, 0);
    assert.equal((await request(`/quizzes/${owned.data.id}`, { teacher: collaborator })).status, 404);

    const granted = await request(`/quizzes/${owned.data.id}/shares`, {
      method: 'POST', body: { email: ' COLLABORATOR@example.test ' },
    });
    assert.equal(granted.status, 201);
    const sharedList = await request('/quizzes', { teacher: collaborator });
    assert.equal(sharedList.data.length, 1);
    assert.equal(sharedList.data[0].isSharedWithMe, true);
    assert.equal(sharedList.data[0].teacher.email, owner.email);

    const edited = await request(`/quizzes/${owned.data.id}`, {
      method: 'PUT', teacher: collaborator, body: { title: 'Editada en col·laboració' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.title, 'Editada en col·laboració');
    assert.equal((await request(`/quizzes/${owned.data.id}`, { method: 'DELETE', teacher: collaborator })).status, 404);
    assert.equal((await request(`/quizzes/${owned.data.id}/shares`, { method: 'POST', teacher: collaborator, body: { email: outsider.email } })).status, 404);

    const adminList = await request('/quizzes', { teacher: admin, role: 'TEACHER_ADMIN' });
    assert.equal(adminList.data.length, 2);
    assert.equal((await request(`/quizzes/${privateQuiz.data.id}`, { teacher: admin, role: 'TEACHER_ADMIN' })).status, 200);

    assert.equal((await request(`/quizzes/${owned.data.id}/shares/${collaborator.id}`, {
      method: 'DELETE',
    })).status, 200);
    assert.equal((await request(`/quizzes/${owned.data.id}`, { teacher: collaborator })).status, 404);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (prisma) await prisma.$disconnect();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
