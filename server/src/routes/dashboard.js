'use strict';
// One endpoint per portal. Each returns exactly what that role's home screen
// draws, so the client makes a single request instead of a dozen.
const express = require('express');
const db = require('../config/db');
const { asyncHandler } = require('../utils/http');
const { resolveStudent } = require('../utils/scope');

const router = express.Router();

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

async function currentTerm() {
  return db.one('SELECT * FROM terms WHERE is_current = 1 ORDER BY start_date DESC LIMIT 1');
}

// Notices the caller can see, newest first. Deliberately generous: the notice
// list screen applies the precise scoping, this is the headline feed.
async function recentNotices(limit = 5) {
  return db.query(
    `SELECT id, title, priority, published_at, is_pinned FROM notices
      WHERE status = 'published' AND (published_at IS NULL OR published_at <= NOW())
        AND (expires_at IS NULL OR expires_at >= NOW())
      ORDER BY is_pinned DESC, published_at DESC LIMIT ${Number(limit)}`,
  );
}

router.get('/', asyncHandler(async (req, res) => {
  const term = await currentTerm();

  if (req.roles.includes('student')) return res.json(await studentDashboard(req, term));
  if (req.roles.includes('guardian')) return res.json(await guardianDashboard(req, term));
  if (req.roles.includes('faculty') || req.roles.includes('hod')) {
    return res.json(await facultyDashboard(req, term));
  }
  return res.json(await adminDashboard(req, term));
}));

async function studentDashboard(req, term) {
  const student = await resolveStudent(req, null);
  const today = new Date().getDay();

  const [classes, todaySlots, attendance, assignments, fees, results, notices] = await Promise.all([
    db.one(
      `SELECT COUNT(*) AS n FROM enrollments e JOIN course_offerings co ON co.id = e.offering_id
        WHERE e.student_id = ? AND e.status = 'enrolled'${term ? ' AND co.term_id = ' + Number(term.id) : ''}`,
      [student.id],
    ),
    db.query(
      `SELECT ts.start_time, ts.end_time, ts.kind, c.code, c.title, r.name AS room_name, u.full_name AS faculty_name
         FROM timetable_slots ts
         JOIN course_offerings co ON co.id = ts.offering_id
         JOIN courses c ON c.id = co.course_id
         JOIN enrollments e ON e.offering_id = co.id AND e.student_id = ? AND e.status = 'enrolled'
         LEFT JOIN rooms r ON r.id = ts.room_id
         LEFT JOIN users u ON u.id = co.faculty_id
        WHERE ts.day_of_week = ? ORDER BY ts.start_time`,
      [student.id, today],
    ),
    db.one(
      `SELECT COUNT(ar.id) AS total,
              SUM(ar.status IN ('present','late')) AS attended,
              SUM(ar.status = 'excused') AS excused
         FROM attendance_records ar WHERE ar.student_id = ?`, [student.id],
    ),
    db.query(
      `SELECT a.id, a.title, a.due_at, a.max_marks, c.code AS course_code,
              sub.status AS submission_status
         FROM assignments a
         JOIN course_offerings co ON co.id = a.offering_id
         JOIN courses c ON c.id = co.course_id
         JOIN enrollments e ON e.offering_id = co.id AND e.student_id = ? AND e.status = 'enrolled'
         LEFT JOIN assignment_submissions sub ON sub.assignment_id = a.id AND sub.student_id = ?
        WHERE a.is_published = 1 AND (a.due_at IS NULL OR a.due_at >= NOW())
        ORDER BY a.due_at IS NULL, a.due_at LIMIT 5`,
      [student.id, student.id],
    ),
    db.one(
      `SELECT COALESCE(SUM(total),0) AS billed, COALESCE(SUM(paid),0) AS paid,
              COALESCE(SUM(balance),0) AS outstanding
         FROM invoices WHERE student_id = ? AND status NOT IN ('draft','cancelled')`, [student.id],
    ),
    db.one(
      `SELECT gpa, cgpa, rank_in_batch FROM term_results
        WHERE student_id = ? AND status = 'published' ORDER BY id DESC LIMIT 1`, [student.id],
    ),
    recentNotices(),
  ]);

  const counted = Number(attendance.total || 0) - Number(attendance.excused || 0);
  return {
    portal: 'student',
    term,
    stats: {
      courses: Number(classes.n),
      attendancePercent: counted > 0
        ? Math.round((Number(attendance.attended) / counted) * 1000) / 10 : null,
      outstandingFees: Number(fees.outstanding),
      gpa: results ? results.gpa : null,
      cgpa: results ? results.cgpa : null,
      rank: results ? results.rank_in_batch : null,
    },
    todayName: DAY_NAMES[today],
    todayClasses: todaySlots,
    upcomingAssignments: assignments,
    fees,
    notices,
  };
}

async function facultyDashboard(req, term) {
  const today = new Date().getDay();

  const [classes, todaySlots, pendingGrading, students, notices, leave] = await Promise.all([
    db.query(
      `SELECT co.id, c.code, c.title, sec.name AS section_name,
              (SELECT COUNT(*) FROM enrollments e WHERE e.offering_id = co.id AND e.status = 'enrolled') AS student_count
         FROM course_offerings co
         JOIN courses c ON c.id = co.course_id
         LEFT JOIN sections sec ON sec.id = co.section_id
        WHERE co.faculty_id = ?${term ? ' AND co.term_id = ' + Number(term.id) : ''}
        ORDER BY c.code`,
      [req.user.id],
    ),
    db.query(
      `SELECT ts.start_time, ts.end_time, ts.kind, c.code, c.title, r.name AS room_name,
              sec.name AS section_name, co.id AS offering_id
         FROM timetable_slots ts
         JOIN course_offerings co ON co.id = ts.offering_id
         JOIN courses c ON c.id = co.course_id
         LEFT JOIN sections sec ON sec.id = co.section_id
         LEFT JOIN rooms r ON r.id = ts.room_id
        WHERE co.faculty_id = ? AND ts.day_of_week = ? ORDER BY ts.start_time`,
      [req.user.id, today],
    ),
    db.one(
      `SELECT COUNT(*) AS n FROM assignment_submissions sub
         JOIN assignments a ON a.id = sub.assignment_id
         JOIN course_offerings co ON co.id = a.offering_id
        WHERE co.faculty_id = ? AND sub.status = 'submitted'`, [req.user.id],
    ),
    db.one(
      `SELECT COUNT(DISTINCT e.student_id) AS n FROM enrollments e
         JOIN course_offerings co ON co.id = e.offering_id
        WHERE co.faculty_id = ? AND e.status = 'enrolled'`, [req.user.id],
    ),
    recentNotices(),
    db.one(
      "SELECT COUNT(*) AS n FROM leave_applications WHERE user_id = ? AND status = 'pending'", [req.user.id],
    ),
  ]);

  return {
    portal: 'faculty',
    term,
    stats: {
      classes: classes.length,
      students: Number(students.n),
      pendingGrading: Number(pendingGrading.n),
      pendingLeave: Number(leave.n),
    },
    todayName: DAY_NAMES[today],
    todayClasses: todaySlots,
    myClasses: classes,
    notices,
  };
}

async function guardianDashboard(req, term) {
  const student = await resolveStudent(req, req.query.student_id);

  // Reuse the student view for the ward. A minimal stand-in request is built
  // rather than spreading the real one: Express defines `query` and friends as
  // prototype getters, so a spread copy would silently lose them.
  const asStudent = { roles: ['student'], permissions: req.permissions, isSuper: false, user: { id: student.user_id } };
  const base = await studentDashboard(asStudent, term).catch(() => null);

  // The guardian view is the student view with the ward named on it.
  const profile = await db.one(
    `SELECT s.id, s.admission_no, s.roll_no, u.full_name, p.name AS program_name, sec.name AS section_name
       FROM students s JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id
       LEFT JOIN sections sec ON sec.id = s.section_id
      WHERE s.id = ?`, [student.id],
  );
  return { ...(base || {}), portal: 'guardian', ward: profile };
}

async function adminDashboard(req, term) {
  const [counts, finance, admissions, attendanceToday, notices, pending] = await Promise.all([
    db.one(
      `SELECT
        (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
        (SELECT COUNT(*) FROM staff WHERE status = 'active') AS staff,
        (SELECT COUNT(*) FROM programs WHERE status = 'active') AS programs,
        (SELECT COUNT(*) FROM courses WHERE status = 'active') AS courses,
        (SELECT COUNT(*) FROM departments WHERE status = 'active') AS departments,
        (SELECT COUNT(*) FROM books) AS books`,
    ),
    db.one(
      `SELECT
        (SELECT COALESCE(SUM(total),0) FROM invoices WHERE status NOT IN ('draft','cancelled')) AS billed,
        (SELECT COALESCE(SUM(paid),0) FROM invoices WHERE status NOT IN ('draft','cancelled')) AS collected,
        (SELECT COALESCE(SUM(balance),0) FROM invoices WHERE status NOT IN ('draft','cancelled','paid')) AS outstanding,
        (SELECT COALESCE(SUM(amount),0) FROM payments
          WHERE status = 'confirmed' AND MONTH(paid_at) = MONTH(CURDATE()) AND YEAR(paid_at) = YEAR(CURDATE())) AS this_month,
        (SELECT COALESCE(SUM(amount),0) FROM expenses
          WHERE MONTH(spent_on) = MONTH(CURDATE()) AND YEAR(spent_on) = YEAR(CURDATE())) AS expenses_this_month`,
    ),
    db.query(
      `SELECT DATE_FORMAT(admission_date, '%Y-%m') AS month, COUNT(*) AS n
         FROM students WHERE admission_date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
        GROUP BY month ORDER BY month`,
    ),
    db.one(
      `SELECT COUNT(DISTINCT s.id) AS sessions,
              COALESCE(SUM(r.status IN ('present','late')),0) AS present,
              COUNT(r.id) AS marked
         FROM attendance_sessions s
         LEFT JOIN attendance_records r ON r.session_id = s.id
        WHERE s.session_date = CURDATE()`,
    ),
    recentNotices(6),
    db.one(
      `SELECT
        (SELECT COUNT(*) FROM leave_applications WHERE status = 'pending') AS leave_requests,
        (SELECT COUNT(*) FROM complaints WHERE status IN ('open','in_progress')) AS complaints,
        (SELECT COUNT(*) FROM book_issues WHERE status <> 'returned' AND returned_at IS NULL AND due_at < CURDATE()) AS overdue_books,
        (SELECT COUNT(*) FROM invoices WHERE status = 'overdue') AS overdue_invoices`,
    ),
  ]);

  const genderSplit = await db.query(
    "SELECT COALESCE(gender,'unspecified') AS gender, COUNT(*) AS n FROM students WHERE status = 'active' GROUP BY gender",
  );
  const byProgram = await db.query(
    `SELECT p.name, p.code, COUNT(s.id) AS n FROM programs p
       LEFT JOIN students s ON s.program_id = p.id AND s.status = 'active'
      GROUP BY p.id, p.name, p.code ORDER BY n DESC LIMIT 8`,
  );

  return {
    portal: 'admin',
    term,
    stats: counts,
    finance,
    pending,
    attendanceToday: {
      sessions: Number(attendanceToday.sessions),
      percent: Number(attendanceToday.marked) > 0
        ? Math.round((Number(attendanceToday.present) / Number(attendanceToday.marked)) * 1000) / 10 : null,
    },
    charts: { admissions, genderSplit, byProgram },
    notices,
  };
}

// The weekly grid, for whoever is asking.
router.get('/timetable', asyncHandler(async (req, res) => {
  let rows;
  if (req.roles.includes('student') || req.roles.includes('guardian')) {
    const student = await resolveStudent(req, req.query.student_id);
    rows = await db.query(
      `SELECT ts.*, c.code, c.title, r.name AS room_name, u.full_name AS faculty_name, co.id AS offering_id
         FROM timetable_slots ts
         JOIN course_offerings co ON co.id = ts.offering_id
         JOIN courses c ON c.id = co.course_id
         JOIN enrollments e ON e.offering_id = co.id AND e.student_id = ? AND e.status = 'enrolled'
         LEFT JOIN rooms r ON r.id = ts.room_id
         LEFT JOIN users u ON u.id = co.faculty_id
        ORDER BY ts.day_of_week, ts.start_time`, [student.id],
    );
  } else if (req.query.section_id) {
    rows = await db.query(
      `SELECT ts.*, c.code, c.title, r.name AS room_name, u.full_name AS faculty_name, co.id AS offering_id
         FROM timetable_slots ts
         JOIN course_offerings co ON co.id = ts.offering_id
         JOIN courses c ON c.id = co.course_id
         LEFT JOIN rooms r ON r.id = ts.room_id
         LEFT JOIN users u ON u.id = co.faculty_id
        WHERE co.section_id = ? ORDER BY ts.day_of_week, ts.start_time`, [req.query.section_id],
    );
  } else {
    rows = await db.query(
      `SELECT ts.*, c.code, c.title, r.name AS room_name, sec.name AS section_name, co.id AS offering_id
         FROM timetable_slots ts
         JOIN course_offerings co ON co.id = ts.offering_id
         JOIN courses c ON c.id = co.course_id
         LEFT JOIN sections sec ON sec.id = co.section_id
         LEFT JOIN rooms r ON r.id = ts.room_id
        WHERE co.faculty_id = ? ORDER BY ts.day_of_week, ts.start_time`, [req.user.id],
    );
  }

  const byDay = DAY_NAMES.map((name, i) => ({
    day: i, name, slots: rows.filter((r) => Number(r.day_of_week) === i),
  }));
  res.json(byDay);
}));

module.exports = router;
