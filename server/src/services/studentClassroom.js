const crypto = require('crypto');
const { google } = require('googleapis');

const SCOPE = 'https://www.googleapis.com/auth/classroom.coursework.me';
const tokens = new Map();

const enabled = () => process.env.CLASSROOM_STUDENT_TURN_IN === '1';

function oauthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${process.env.BASE_URL}/auth/student-classroom/callback`
  );
}

function authUrl(state) {
  return oauthClient().generateAuthUrl({
    scope: ['openid', 'email', SCOPE],
    state,
    prompt: 'select_account',
    hd: process.env.ALLOWED_DOMAIN,
  });
}

async function authorize(user, code) {
  const client = oauthClient();
  const { tokens: credentials } = await client.getToken(code);
  if (!credentials.access_token || !credentials.expiry_date || !credentials.scope?.split(' ').includes(SCOPE)) {
    throw new Error('No s’ha concedit el permís de Classroom');
  }
  client.setCredentials(credentials);
  const { data } = await google.oauth2({ version: 'v2', auth: client }).userinfo.get();
  if (!data.verified_email || data.email?.toLowerCase() !== user.email.toLowerCase()) {
    throw new Error('El compte de Google no coincideix amb l’alumne connectat');
  }
  const entry = { access_token: credentials.access_token, expiry_date: credentials.expiry_date };
  tokens.set(user.id, entry);
  const timer = setTimeout(() => {
    if (tokens.get(user.id) === entry) tokens.delete(user.id);
  }, Math.max(0, entry.expiry_date - Date.now()));
  timer.unref();
}

function classroomFor(userId) {
  const credentials = tokens.get(userId);
  if (!credentials || credentials.expiry_date <= Date.now() + 30000) {
    tokens.delete(userId);
    return null;
  }
  const client = oauthClient();
  client.setCredentials(credentials);
  return google.classroom({ version: 'v1', auth: client });
}

function forget(userId) {
  tokens.delete(userId);
}

function newState() {
  return crypto.randomBytes(32).toString('hex');
}

// Each course is independent: report partial failures without undoing the local submission.
async function turnInEligible({ links, teacher, student, email, extensions, submittedAt, checkLink, extensionFor }) {
  const results = [];
  for (const link of links) {
    const name = link.courseName || link.courseId;
    try {
      const { data } = await teacher.courses.courseWork.studentSubmissions.list({
        courseId: link.courseId, courseWorkId: link.courseWorkId, userId: email,
      }, { timeout: 10000 });
      const assigned = data.studentSubmissions?.[0];
      if (!assigned) continue;
      const extension = extensionFor(extensions, email, assigned.userId);
      const access = await checkLink(teacher, link, extension?.expiresAt ?? null, submittedAt);
      if (!access.ok) continue;
      const response = await student.courses.courseWork.studentSubmissions.list({
        courseId: link.courseId, courseWorkId: link.courseWorkId, userId: 'me',
      }, { timeout: 10000 });
      const submission = response.data.studentSubmissions?.find((item) => item.id === assigned.id);
      if (!submission) throw new Error('No s’ha trobat l’entrega de l’alumne');
      if (submission.state === 'RETURNED') {
        results.push({ course: name, status: 'returned' });
      } else if (submission.state === 'TURNED_IN') {
        results.push({ course: name, status: 'done' });
      } else if (['CREATED', 'NEW', 'RECLAIMED_BY_STUDENT'].includes(submission.state)) {
        await student.courses.courseWork.studentSubmissions.turnIn({
          courseId: link.courseId, courseWorkId: link.courseWorkId, id: submission.id, requestBody: {},
        }, { timeout: 10000 });
        results.push({ course: name, status: 'done' });
      } else {
        throw new Error(`Estat de Classroom no admès: ${submission.state || 'desconegut'}`);
      }
    } catch (error) {
      console.error('Error en sincronitzar una entrega amb Classroom:', error.message);
      results.push({ course: name, status: 'error' });
    }
  }
  if (!results.length) return { status: 'error', results, message: 'No s’ha trobat cap tasca assignada i disponible a Classroom.' };
  return { status: results.some((result) => result.status === 'error') ? 'error' : 'complete', results };
}

module.exports = { enabled, authUrl, authorize, classroomFor, forget, newState, turnInEligible };
