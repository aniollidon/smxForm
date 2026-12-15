require('dotenv').config();
const prisma = require('../src/db');
const args = process.argv.slice(2);
const isAdmin = args.includes('--admin');
const email = args.find((arg) => arg !== '--admin')?.toLowerCase() || '';
if (!email.includes('@')) {
  console.error('Ús: npm run add-teacher -- correu@inspalamos.cat [--admin]');
  process.exitCode = 1;
} else {
  const role = isAdmin ? 'TEACHER_ADMIN' : 'TEACHER';
  prisma.user.upsert({ where: { email }, update: { role }, create: { email, role } })
    .then((user) => console.log(isAdmin ? 'Administrador del professorat:' : 'Professor:', user.email))
    .catch((error) => { console.error(error); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
