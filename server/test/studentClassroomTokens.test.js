const test = require('node:test');
const assert = require('node:assert/strict');
const { google } = require('googleapis');
const studentClassroom = require('../src/services/studentClassroom');

test('student authorization requires the requested scope and the same verified account', async (t) => {
  const scope = 'https://www.googleapis.com/auth/classroom.coursework.me';
  let credentials = { access_token: 'test-token', expiry_date: Date.now() + 3600000, scope };
  let profile = { email: 'other@example.test', verified_email: true };
  t.mock.method(google.auth, 'OAuth2', function OAuth2() {
    this.getToken = async () => ({ tokens: credentials });
    this.setCredentials = () => {};
  });
  t.mock.method(google, 'oauth2', () => ({ userinfo: { get: async () => ({ data: profile }) } }));
  t.mock.method(google, 'classroom', () => ({ classroom: true }));
  const user = { id: 10, email: 'student@example.test' };
  await assert.rejects(studentClassroom.authorize(user, 'code'), /no coincideix/);
  assert.equal(studentClassroom.classroomFor(user.id), null);
  profile = { email: user.email, verified_email: false };
  await assert.rejects(studentClassroom.authorize(user, 'code'), /no coincideix/);
  credentials = { ...credentials, scope: 'email' };
  await assert.rejects(studentClassroom.authorize(user, 'code'), /permís/);
  credentials = { ...credentials, scope };
  profile = { email: user.email, verified_email: true };
  await studentClassroom.authorize(user, 'code');
  assert.deepEqual(studentClassroom.classroomFor(user.id), { classroom: true });
  studentClassroom.forget(user.id);
  assert.equal(studentClassroom.classroomFor(user.id), null);
});
