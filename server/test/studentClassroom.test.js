const test = require('node:test');
const assert = require('node:assert/strict');
const { turnInEligible } = require('../src/services/studentClassroom');

function client(submissions, turnIn) {
  return { courses: { courseWork: { studentSubmissions: {
    list: async ({ courseId }) => {
      const value = submissions[courseId];
      if (value instanceof Error) throw value;
      return { data: { studentSubmissions: value ? [value] : [] } };
    },
    turnIn,
  } } } };
}

test('syncs each eligible course, preserves returned work and reports partial failures', async () => {
  const links = ['new', 'done', 'returned', 'error', 'unassigned', 'closed'].map((courseId) => ({ courseId, courseWorkId: courseId }));
  const assigned = Object.fromEntries(links.filter((link) => link.courseId !== 'unassigned').map((link) => [link.courseId, { id: link.courseId, userId: 'student' }]));
  const states = {
    new: { id: 'new', state: 'CREATED' },
    done: { id: 'done', state: 'TURNED_IN' },
    returned: { id: 'returned', state: 'RETURNED' },
    error: new Error('denied'),
  };
  const turnedIn = [];
  const submittedAt = new Date('2026-01-01');
  const result = await turnInEligible({
    links,
    teacher: client(assigned),
    student: client(states, async ({ courseId }) => turnedIn.push(courseId)),
    email: 'student@example.test',
    extensions: [],
    submittedAt,
    checkLink: async (_teacher, link, _extension, at) => {
      assert.equal(at, submittedAt);
      return { ok: link.courseId !== 'closed' };
    },
    extensionFor: () => null,
  });
  assert.deepEqual(turnedIn, ['new']);
  assert.deepEqual(result, { status: 'error', results: [
    { course: 'new', status: 'done' },
    { course: 'done', status: 'done' },
    { course: 'returned', status: 'returned' },
    { course: 'error', status: 'error' },
  ] });
});

test('does not turn in a submission belonging to another student or an unknown state', async () => {
  const links = ['other', 'unknown'].map((courseId) => ({ courseId, courseWorkId: courseId }));
  const turnedIn = [];
  const result = await turnInEligible({
    links,
    teacher: client({ other: { id: 'expected' }, unknown: { id: 'unknown' } }),
    student: client({ other: { id: 'other', state: 'CREATED' }, unknown: { id: 'unknown', state: 'UNRECOGNIZED' } }, async (value) => turnedIn.push(value)),
    email: 'student@example.test', extensions: [], submittedAt: new Date(),
    checkLink: async () => ({ ok: true }), extensionFor: () => null,
  });
  assert.equal(result.status, 'error');
  assert.deepEqual(result.results.map((r) => r.status), ['error', 'error']);
  assert.deepEqual(turnedIn, []);
});
