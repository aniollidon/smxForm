const test = require('node:test');
const assert = require('node:assert/strict');
const { google } = require('googleapis');

const dbPath = require.resolve('../src/db');
const prisma = {
  user: { findUnique: async () => ({ googleTokens: '{}' }) },
  quiz: { findUnique: async () => null },
  quizClassroom: { findMany: async () => [] },
  attempt: { findMany: async () => [], update: async () => {} },
  classroomGradeExport: { upsert: async () => {} },
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: prisma };
const classroom = require('../src/services/classroom');

test('Classroom exports use only links created by the requesting teacher and their OAuth account', async (t) => {
  t.mock.method(prisma.quiz, 'findUnique', async () => ({ id: 8, teacherId: 1, gradeToExport: 'BEST', maxScore: 10 }));
  t.mock.method(prisma.quizClassroom, 'findMany', async () => [
    { courseId: 'owner-course', courseWorkId: 'work-1', courseName: 'Owner course', linkedByTeacherId: 1 },
    { courseId: 'shared-course', courseWorkId: 'work-2', courseName: 'Shared course', linkedByTeacherId: 2 },
    { courseId: 'legacy-course', courseWorkId: 'work-3', courseName: 'Legacy course', linkedByTeacherId: null },
  ]);
  t.mock.method(prisma.attempt, 'findMany', async () => []);
  const oauthAccounts = [];
  t.mock.method(prisma.user, 'findUnique', async ({ where }) => {
    oauthAccounts.push(where.id);
    return { googleTokens: '{}' };
  });

  await assert.rejects(
    classroom.exportGrades(8, { teacherId: 3, returnToStudents: true }),
    (error) => error.status === 403
  );
  assert.deepEqual(oauthAccounts, []);

  const collaboratorEvents = [];
  await classroom.exportGrades(8, {
    teacherId: 2,
    returnToStudents: true,
    onEvent: (event) => collaboratorEvents.push(event),
  });
  assert.deepEqual(oauthAccounts, [2]);
  assert.deepEqual(collaboratorEvents[0], {
    type: 'start', total: 0, skipped: 0, courses: 1, courseNames: ['Shared course'],
  });

  const ownerEvents = [];
  await classroom.exportGrades(8, {
    teacherId: 1,
    onEvent: (event) => ownerEvents.push(event),
  });
  assert.deepEqual(oauthAccounts, [2, 1]);
  assert.deepEqual(ownerEvents[0].courseNames, ['Owner course', 'Legacy course']);
});

test('unchanged export tracking is per Classroom link, not shared across a quiz', async (t) => {
  const exportedCourses = [];
  const savedExports = [];
  const attempt = {
    id: 20,
    userId: 50,
    score: 8,
    submittedAt: new Date('2025-01-01T00:00:00Z'),
    exportedAt: new Date('2025-01-02T00:00:00Z'),
    exportedScore: 8,
    user: { email: 'student@example.test', name: 'Student' },
    classroomExports: [{ quizClassroomId: 2, exportedScore: 8 }],
  };
  t.mock.method(prisma.quiz, 'findUnique', async () => ({ id: 8, teacherId: 1, gradeToExport: 'BEST', maxScore: 10 }));
  t.mock.method(prisma.quizClassroom, 'findMany', async () => [
    { id: 1, courseId: 'owner-course', courseWorkId: 'work-1', courseName: 'Owner course', linkedByTeacherId: 1 },
    { id: 2, courseId: 'shared-course', courseWorkId: 'work-2', courseName: 'Shared course', linkedByTeacherId: 2 },
  ]);
  t.mock.method(prisma.attempt, 'findMany', async () => [attempt]);
  t.mock.method(prisma.attempt, 'update', async () => {});
  t.mock.method(prisma.classroomGradeExport, 'upsert', async ({ create }) => savedExports.push(create));
  t.mock.method(prisma.user, 'findUnique', async () => ({ googleTokens: '{}' }));
  t.mock.method(google, 'classroom', () => ({
    courses: {
      courseWork: {
        studentSubmissions: {
          list: async ({ courseId }) => ({ data: { studentSubmissions: [{ id: `${courseId}-submission` }] } }),
          patch: async ({ courseId }) => exportedCourses.push(courseId),
          return: async () => {},
        },
      },
    },
  }));

  await classroom.exportGrades(8, { teacherId: 1, skipUnchanged: true });
  assert.deepEqual(exportedCourses, ['owner-course']);
  assert.deepEqual(savedExports, [{ attemptId: 20, quizClassroomId: 1, exportedScore: 8 }]);

  const events = [];
  await classroom.exportGrades(8, {
    teacherId: 2,
    skipUnchanged: true,
    onEvent: (event) => events.push(event),
  });
  assert.deepEqual(exportedCourses, ['owner-course']);
  assert.equal(events[0].skipped, 1);
});

test('legacy quiz-level export state is not reused across multiple Classroom links', async (t) => {
  const exportedCourses = [];
  t.mock.method(prisma.quiz, 'findUnique', async () => ({ id: 8, teacherId: 1, gradeToExport: 'BEST', maxScore: 10 }));
  t.mock.method(prisma.quizClassroom, 'findMany', async () => [
    { id: 1, courseId: 'legacy-course-1', courseWorkId: 'work-1', courseName: 'Legacy course 1', linkedByTeacherId: null },
    { id: 2, courseId: 'legacy-course-2', courseWorkId: 'work-2', courseName: 'Legacy course 2', linkedByTeacherId: null },
  ]);
  t.mock.method(prisma.attempt, 'findMany', async () => [{
    id: 20,
    userId: 50,
    score: 8,
    submittedAt: new Date('2025-01-01T00:00:00Z'),
    exportedAt: new Date('2025-01-02T00:00:00Z'),
    exportedScore: 8,
    user: { email: 'student@example.test', name: 'Student' },
    classroomExports: [],
  }]);
  t.mock.method(prisma.user, 'findUnique', async () => ({ googleTokens: '{}' }));
  t.mock.method(google, 'classroom', () => ({
    courses: {
      courseWork: {
        studentSubmissions: {
          list: async () => ({ data: { studentSubmissions: [{ id: 'submission' }] } }),
          patch: async ({ courseId }) => exportedCourses.push(courseId),
          return: async () => {},
        },
      },
    },
  }));

  await classroom.exportGrades(8, { teacherId: 1, skipUnchanged: true });

  assert.deepEqual(exportedCourses, ['legacy-course-1', 'legacy-course-2']);
});
