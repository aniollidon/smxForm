const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('adding the sync snapshot preserves existing attempts without opting them in', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palamform-classroom-'));
  const schema = fs.readFileSync(path.join(__dirname, '../prisma/schema.prisma'), 'utf8');
  const oldSchemaPath = path.join(dir, 'old.prisma');
  const schemaPath = path.join(dir, 'schema.prisma');
  fs.writeFileSync(oldSchemaPath, schema.replace('  classroomSyncLinks String? // vincles existents quan s\'ha enviat, per no sincronitzar intents antics\n', ''));
  fs.writeFileSync(schemaPath, schema);
  const env = { ...process.env, DATABASE_URL: `file:${path.join(dir, 'test.db')}` };
  const cli = path.join(__dirname, '../node_modules/.bin/prisma');
  const run = (args, input) => {
    const result = spawnSync(cli, args, { env, input, encoding: 'utf8' });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  };
  let prisma;
  try {
    run(['db', 'push', '--schema', oldSchemaPath, '--skip-generate']);
    run(['db', 'execute', '--schema', oldSchemaPath, '--stdin'], `
      INSERT INTO "User" ("id", "email") VALUES (1, 'student@example.test');
      INSERT INTO "Quiz" ("id", "title", "teacherId", "publicSlug") VALUES (1, 'Test', 1, 'test');
      INSERT INTO "Attempt" ("id", "quizId", "userId", "seed", "status") VALUES (1, 1, 1, 1, 'GRADED');
    `);
    run(['db', 'push', '--schema', schemaPath, '--skip-generate']);
    const { PrismaClient } = require('@prisma/client');
    prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
    const attempt = await prisma.attempt.findUnique({ where: { id: 1 } });
    assert.equal(attempt.status, 'GRADED');
    assert.equal(attempt.classroomSyncLinks, null);
    await prisma.attempt.update({ where: { id: 1 }, data: { classroomSyncLinks: '[{"courseId":"1","courseWorkId":"2"}]' } });
  } finally {
    if (prisma) await prisma.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
