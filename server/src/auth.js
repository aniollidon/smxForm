const express = require('express');
const passport = require('passport');
const { Strategy: GoogleStrategy } = require('passport-google-oauth20');
const prisma = require('./db');
const classroom = require('./services/classroom');
const studentClassroom = require('./services/studentClassroom');

const domain = () => (process.env.ALLOWED_DOMAIN || 'inspalamos.cat').toLowerCase();

function setupPassport() {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID || 'x',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'x',
        callbackURL: `${process.env.BASE_URL}/auth/google/callback`,
      },
      async (_at, _rt, profile, done) => {
        try {
          const email = (profile.emails?.[0]?.value || '').toLowerCase();
          if (!email.endsWith('@' + domain())) return done(null, false);
          const user = await prisma.user.upsert({
            where: { email },
            update: { name: profile.displayName },
            create: { email, name: profile.displayName, role: 'STUDENT' },
          });
          done(null, user);
        } catch (e) {
          done(e);
        }
      }
    )
  );
  passport.serializeUser((u, cb) => cb(null, u.id));
  passport.deserializeUser(async (id, cb) => {
    try {
      cb(null, (await prisma.user.findUnique({ where: { id } })) || false);
    } catch (e) {
      cb(e);
    }
  });
}

const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)/.test(n) ? n : '/');

const router = express.Router();

router.get('/google', (req, res, next) => {
  req.session.next = safeNext(req.query.next);
  passport.authenticate('google', { scope: ['profile', 'email'], hd: domain(), prompt: 'select_account' })(req, res, next);
});

router.get(
  '/google/callback',
  passport.authenticate('google', { failureRedirect: '/login?error=domain' }),
  (req, res) => {
    const next = safeNext(req.session.next);
    delete req.session.next;
    // En entrar de nou s'amaga qualsevol impersonació anterior
    delete req.session.impersonatorId;
    res.redirect(next);
  }
);

// Només desenvolupament: entra com a alumne de prova sense Google (DEV_LOGIN=1, mai en producció)
const devLogin = process.env.DEV_LOGIN === '1' && process.env.NODE_ENV !== 'production';
if (devLogin) {
  router.get('/dev', async (req, res, next) => {
    try {
      const n = String(req.query.n || '1').replace(/[^a-z0-9]/gi, '').slice(0, 20) || '1';
      const email = `prova.${n}@${domain()}`.toLowerCase();
      const user = await prisma.user.upsert({
        where: { email },
        update: { role: 'STUDENT' },
        create: { email, name: `Alumne prova ${n}`, role: 'STUDENT' },
      });
      delete req.session.impersonatorId;
      req.login(user, (err) => (err ? next(err) : res.redirect(safeNext(req.query.next || '/s'))));
    } catch (e) {
      next(e);
    }
  });
  router.get('/dev-teacher', async (req, res, next) => {
    try {
      const email = `prova.professor@${domain()}`.toLowerCase();
      const user = await prisma.user.upsert({
        where: { email },
        update: { role: 'TEACHER' },
        create: { email, name: 'Professor prova', role: 'TEACHER' },
      });
      delete req.session.impersonatorId;
      req.login(user, (err) => (err ? next(err) : res.redirect(safeNext(req.query.next || '/t'))));
    } catch (e) {
      next(e);
    }
  });
  router.get('/dev-admin', async (req, res, next) => {
    try {
      const email = `prova.admin@${domain()}`.toLowerCase();
      const user = await prisma.user.upsert({
        where: { email },
        update: { role: 'TEACHER_ADMIN' },
        create: { email, name: 'Administrador prova', role: 'TEACHER_ADMIN' },
      });
      delete req.session.impersonatorId;
      req.login(user, (err) => (err ? next(err) : res.redirect(safeNext(req.query.next || '/t'))));
    } catch (e) {
      next(e);
    }
  });
}

router.post('/logout', (req, res) => {
  if (req.user) studentClassroom.forget(req.user.id);
  req.session = null;
  res.json({ ok: true });
});

// Impersonació: el professorat pot navegar com un alumne concret.
// L'id del professor es desa a la mateixa sessió per poder-hi tornar.
const impersonatorId = (req) => (req.session?.impersonatorId ? Number(req.session.impersonatorId) : null);

router.post('/impersonate/stop', async (req, res, next) => {
  try {
    const teacherId = impersonatorId(req);
    if (!teacherId) return res.status(400).json({ error: 'No estàs veient com a cap alumne' });
    const teacher = await prisma.user.findUnique({ where: { id: teacherId } });
    if (!teacher || !['TEACHER', 'TEACHER_ADMIN'].includes(teacher.role)) {
      delete req.session.impersonatorId;
      return res.status(403).json({ error: 'No autoritzat' });
    }
    req.login(teacher, (err) => {
      if (err) return next(err);
      delete req.session.impersonatorId;
      res.json({ ok: true });
    });
  } catch (e) {
    next(e);
  }
});

// Connexió de Classroom (només professors)
router.get('/classroom', requireTeacher, (req, res) => {
  res.redirect(classroom.authUrl(String(req.user.id)));
});
router.get('/classroom/callback', requireTeacher, async (req, res, next) => {
  try {
    if (req.query.state !== String(req.user.id) || !req.query.code) return res.redirect('/t?classroom=error');
    await classroom.saveTokensFromCode(req.user.id, String(req.query.code));
    res.redirect('/t?classroom=ok');
  } catch (e) {
    next(e);
  }
});

router.get('/student-classroom', requireAuth, async (req, res, next) => {
  try {
    if (!studentClassroom.enabled() || req.user.role !== 'STUDENT' || impersonatorId(req)) {
      return res.status(403).send('Connexió de Classroom no disponible');
    }
    const id = Number(req.query.attempt);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).send('Intent invàlid');
    const attempt = await prisma.attempt.findFirst({ where: { id, userId: req.user.id, status: { not: 'IN_PROGRESS' }, classroomSyncLinks: { not: null } } });
    if (!attempt) return res.status(404).send('Intent no trobat');
    const state = studentClassroom.newState();
    req.session.studentClassroomOAuth = { state, userId: req.user.id, attemptId: id, createdAt: Date.now() };
    res.redirect(studentClassroom.authUrl(state));
  } catch (e) {
    next(e);
  }
});

router.get('/student-classroom/callback', requireAuth, async (req, res, next) => {
  const pending = req.session.studentClassroomOAuth;
  delete req.session.studentClassroomOAuth;
  if (!studentClassroom.enabled() || !pending || pending.userId !== req.user.id || impersonatorId(req)
      || Date.now() - pending.createdAt > 10 * 60 * 1000 || req.query.state !== pending.state) {
    return res.status(400).send('La sol·licitud de connexió ha caducat o és invàlida');
  }
  const destination = `/attempt/${pending.attemptId}`;
  if (!req.query.code || req.query.error) return res.redirect(`${destination}?classroom=denied`);
  try {
    await studentClassroom.authorize(req.user, String(req.query.code));
    res.redirect(`${destination}?classroom=connected`);
  } catch (e) {
    console.error('Error en autoritzar Classroom per a l’alumne:', e.message);
    res.redirect(`${destination}?classroom=error`);
  }
});

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'No autenticat' });
  next();
}
function requireTeacher(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'No autenticat' });
  if (!['TEACHER', 'TEACHER_ADMIN'].includes(req.user.role)) return res.status(403).json({ error: 'Només professors' });
  next();
}

module.exports = { router, setupPassport, requireAuth, requireTeacher, impersonatorId };
