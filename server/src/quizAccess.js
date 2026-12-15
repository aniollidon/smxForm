const prisma = require('./db');

const isTeacherAdmin = (user) => user?.role === 'TEACHER_ADMIN';

async function canAccessQuiz(user, quiz) {
  if (!user || !quiz || !['TEACHER', 'TEACHER_ADMIN'].includes(user.role)) return false;
  if (isTeacherAdmin(user) || quiz.teacherId === user.id) return true;
  return !!(await prisma.quizShare.findUnique({
    where: { quizId_teacherId: { quizId: quiz.id, teacherId: user.id } },
    select: { id: true },
  }));
}

function classroomLinkerId(link, quiz) {
  return link.linkedByTeacherId ?? quiz.teacherId;
}

module.exports = { canAccessQuiz, classroomLinkerId, isTeacherAdmin };
