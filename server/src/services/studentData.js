'use strict';
// A compact, factual picture of one student's academic standing. Used as the
// evidence for AI insights and shown alongside them, so every statement the AI
// makes can be checked against the numbers it was given.
const db = require('../config/db');

async function progressBundle(studentId) {
  const profile = await db.one(
    `SELECT s.id, s.admission_no, s.current_term, u.full_name, p.name AS program_name, sec.name AS section_name
       FROM students s JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id
       LEFT JOIN sections sec ON sec.id = s.section_id
      WHERE s.id = ?`, [studentId],
  );
  if (!profile) return null;

  const [attendance, results, terms, assignments, quizzes] = await Promise.all([
    db.query(
      `SELECT c.code, c.title,
              COUNT(ar.id) AS classes,
              SUM(ar.status IN ('present','late')) AS attended,
              SUM(ar.status = 'excused') AS excused
         FROM enrollments e
         JOIN course_offerings co ON co.id = e.offering_id
         JOIN courses c ON c.id = co.course_id
         LEFT JOIN attendance_sessions ses ON ses.offering_id = co.id
         LEFT JOIN attendance_records ar ON ar.session_id = ses.id AND ar.student_id = e.student_id
        WHERE e.student_id = ? AND e.status = 'enrolled'
        GROUP BY c.id, c.code, c.title ORDER BY c.code`, [studentId],
    ),
    db.query(
      `SELECT c.code, c.title, t.name AS term, r.percentage, r.grade, r.is_pass, r.status
         FROM results r
         JOIN course_offerings co ON co.id = r.offering_id
         JOIN courses c ON c.id = co.course_id
         JOIN terms t ON t.id = r.term_id
        WHERE r.student_id = ? ORDER BY t.start_date, c.code`, [studentId],
    ),
    db.query(
      `SELECT t.name AS term, tr.gpa, tr.cgpa, tr.rank_in_batch, tr.status
         FROM term_results tr JOIN terms t ON t.id = tr.term_id
        WHERE tr.student_id = ? ORDER BY t.start_date`, [studentId],
    ),
    db.one(
      `SELECT COUNT(a.id) AS set_count,
              SUM(sub.id IS NOT NULL) AS submitted,
              SUM(sub.is_late = 1) AS late,
              SUM(sub.id IS NULL AND a.due_at < NOW()) AS missed,
              ROUND(AVG(CASE WHEN sub.marks IS NOT NULL THEN 100 * sub.marks / NULLIF(a.max_marks,0) END), 1) AS avg_percent
         FROM assignments a
         JOIN enrollments e ON e.offering_id = a.offering_id AND e.student_id = ? AND e.status = 'enrolled'
         LEFT JOIN assignment_submissions sub ON sub.assignment_id = a.id AND sub.student_id = e.student_id
        WHERE a.is_published = 1`, [studentId],
    ),
    db.one(
      `SELECT COUNT(*) AS attempts,
              ROUND(AVG(100 * qa.score / NULLIF(qz.total_marks,0)), 1) AS avg_percent
         FROM quiz_attempts qa JOIN quizzes qz ON qz.id = qa.quiz_id
        WHERE qa.student_id = ? AND qa.score IS NOT NULL`, [studentId],
    ),
  ]);

  return {
    student: profile,
    attendance: attendance.map((a) => {
      const counted = Number(a.classes) - Number(a.excused || 0);
      return {
        course: `${a.code} ${a.title}`,
        classes: Number(a.classes),
        percent: counted > 0 ? Math.round((Number(a.attended) / counted) * 1000) / 10 : null,
      };
    }),
    results: results.map((r) => ({
      course: `${r.code} ${r.title}`, term: r.term, percent: r.percentage, grade: r.grade, passed: !!r.is_pass,
    })),
    terms,
    assignments: {
      set: Number(assignments.set_count || 0),
      submitted: Number(assignments.submitted || 0),
      late: Number(assignments.late || 0),
      missed: Number(assignments.missed || 0),
      averagePercent: assignments.avg_percent,
    },
    quizzes: { attempts: Number(quizzes.attempts || 0), averagePercent: quizzes.avg_percent },
  };
}

module.exports = { progressBundle };
