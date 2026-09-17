'use strict';
// Class attendance is taken per session (one class meeting) and stored per
// student. Staff attendance is a separate, simpler daily register.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V } = require('../utils/validate');
const { assertCanTeach, resolveStudent } = require('../utils/scope');
const sms = require('../services/sms');
const settings = require('../services/settings');
const checkin = require('../services/checkin');

const router = express.Router();
const STATUSES = ['present', 'absent', 'late', 'excused'];

// The register for one class meeting: every enrolled student, with whatever
// has already been marked for that date. Opening it twice is safe - the second
// call just shows what the first one saved.
router.get('/sheet', can('attendance.view'), asyncHandler(async (req, res) => {
  const offeringId = V.int(req.query.offering_id, { field: 'Class', required: true });
  const date = V.date(req.query.date, { field: 'Date', required: true });
  const period = V.str(req.query.period, { field: 'Period', max: 30 });

  await assertCanTeach(req, offeringId);

  const session = await db.one(
    `SELECT * FROM attendance_sessions
      WHERE offering_id = ? AND session_date = ? AND ${period ? 'period = ?' : 'period IS NULL'}`,
    period ? [offeringId, date, period] : [offeringId, date],
  );

  const students = await db.query(
    `SELECT s.id AS student_id, s.admission_no, s.roll_no, u.full_name, u.avatar_path,
            ar.status, ar.remarks
       FROM enrollments e
       JOIN students s ON s.id = e.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN attendance_records ar ON ar.student_id = s.id AND ar.session_id = ?
      WHERE e.offering_id = ? AND e.status = 'enrolled'
      ORDER BY CAST(s.roll_no AS UNSIGNED), u.full_name`,
    [session ? session.id : 0, offeringId],
  );

  res.json({ session, date, period: period || null, students });
}));

// Saves the whole register in one transaction, so a half-marked class can
// never be written.
router.post('/sheet', can('attendance.manage'), asyncHandler(async (req, res) => {
  const offeringId = V.int(req.body.offering_id, { field: 'Class', required: true });
  const date = V.date(req.body.session_date, { field: 'Date', required: true });
  const period = V.str(req.body.period, { field: 'Period', max: 30 });
  const topic = V.str(req.body.topic, { field: 'Topic', max: 255 });
  const records = Array.isArray(req.body.records) ? req.body.records : null;
  if (!records || !records.length) throw ApiError.unprocessable('No attendance was submitted');

  await assertCanTeach(req, offeringId);

  // Marking a class that has not happened yet is almost always a typo.
  if (date > new Date().toISOString().slice(0, 10)) {
    throw ApiError.unprocessable('You cannot take attendance for a future date');
  }

  const enrolled = await db.query(
    "SELECT student_id FROM enrollments WHERE offering_id = ? AND status = 'enrolled'", [offeringId],
  );
  const allowed = new Set(enrolled.map((e) => e.student_id));

  // What was on the register before this save, to detect newly absent students.
  const previous = new Map((await db.query(
    `SELECT ar.student_id, ar.status FROM attendance_records ar
       JOIN attendance_sessions s ON s.id = ar.session_id
      WHERE s.offering_id = ? AND s.session_date = ? AND ${period ? 's.period = ?' : 's.period IS NULL'}`,
    period ? [offeringId, date, period] : [offeringId, date],
  )).map((r) => [r.student_id, r.status]));

  const sessionId = await db.tx(async (t) => {
    const existing = await t.one(
      `SELECT id, status FROM attendance_sessions
        WHERE offering_id = ? AND session_date = ? AND ${period ? 'period = ?' : 'period IS NULL'}`,
      period ? [offeringId, date, period] : [offeringId, date],
    );
    if (existing && existing.status === 'locked' && !req.isSuper) {
      throw ApiError.conflict('This register has been locked and can no longer be changed');
    }

    let id;
    if (existing) {
      id = existing.id;
      await t.exec('UPDATE attendance_sessions SET topic = ?, taken_by = ? WHERE id = ?',
        [topic, req.user.id, id]);
    } else {
      const r = await t.exec(
        `INSERT INTO attendance_sessions (offering_id, session_date, period, topic, taken_by, status)
         VALUES (?,?,?,?,?, 'submitted')`,
        [offeringId, date, period, topic, req.user.id],
      );
      id = r.insertId;
    }

    for (const rec of records) {
      const studentId = V.int(rec.student_id, { field: 'Student', required: true });
      if (!allowed.has(studentId)) {
        throw ApiError.unprocessable('One of the students submitted is not enrolled in this class');
      }
      await t.exec(
        `INSERT INTO attendance_records (session_id, student_id, status, remarks) VALUES (?,?,?,?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), remarks = VALUES(remarks)`,
        [id, studentId,
          V.enum_(rec.status, STATUSES, { field: 'Status', fallback: 'present' }),
          V.str(rec.remarks, { field: 'Remarks', max: 255 })],
      );
    }
    return id;
  });

  await audit(req, 'attendance.save', 'offering', offeringId, { date, period, count: records.length });

  // Absence alerts, when enabled: only students newly marked absent for this
  // register, so saving the same sheet twice does not text parents twice.
  if (await settings.getBool('sms.absence_alerts', false)) {
    const newlyAbsent = records
      .filter((r) => r.status === 'absent' && !(previous.get(Number(r.student_id)) === 'absent'))
      .map((r) => Number(r.student_id));
    if (newlyAbsent.length) {
      (async () => {
        const course = await db.one(
          'SELECT c.code, c.title FROM course_offerings co JOIN courses c ON c.id = co.course_id WHERE co.id = ?', [offeringId],
        );
        const institution = await settings.get('institution.short_name', 'College');
        for (const sid of newlyAbsent) {
          const st = await db.one('SELECT u.full_name FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?', [sid]);
          if (!st || !course) continue;
          await sms.sendMany(await sms.guardianPhones(sid),
            `${institution}: ${st.full_name} was marked absent in ${course.code} ${course.title} on ${date}.`,
            { template: 'absence_alert' });
        }
      })().catch((err) => console.error('[attendance] absence alerts failed', err.message));
    }
  }
  res.json({ ok: true, session_id: sessionId, saved: records.length });
}));

router.get('/sessions', can('attendance.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  if (req.query.offering_id) { where.push('s.offering_id = ?'); params.push(req.query.offering_id); }
  if (req.query.from) { where.push('s.session_date >= ?'); params.push(V.date(req.query.from, { field: 'From' })); }
  if (req.query.to) { where.push('s.session_date <= ?'); params.push(V.date(req.query.to, { field: 'To' })); }
  if (!req.isSuper && !req.permissions.includes('attendance.report') && req.roles.includes('faculty')) {
    where.push('co.faculty_id = ?'); params.push(req.user.id);
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT s.*, c.code AS course_code, c.title AS course_title, sec.name AS section_name,
            u.full_name AS taken_by_name,
            (SELECT COUNT(*) FROM attendance_records r WHERE r.session_id = s.id) AS marked,
            (SELECT COUNT(*) FROM attendance_records r WHERE r.session_id = s.id AND r.status = 'present') AS present
       FROM attendance_sessions s
       JOIN course_offerings co ON co.id = s.offering_id
       JOIN courses c ON c.id = co.course_id
       LEFT JOIN sections sec ON sec.id = co.section_id
       LEFT JOIN users u ON u.id = s.taken_by
       ${whereSql} ORDER BY s.session_date DESC, s.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const count = await db.one(
    `SELECT COUNT(*) AS total FROM attendance_sessions s
       JOIN course_offerings co ON co.id = s.offering_id${whereSql}`, params,
  );
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/sessions/:id/lock', can('attendance.manage'), asyncHandler(async (req, res) => {
  const session = await db.one('SELECT id, offering_id FROM attendance_sessions WHERE id = ?', [req.params.id]);
  if (!session) throw ApiError.notFound('Register not found');
  await assertCanTeach(req, session.offering_id);
  await db.exec("UPDATE attendance_sessions SET status = 'locked' WHERE id = ?", [session.id]);
  await audit(req, 'attendance.lock', 'attendance_session', session.id);
  res.json({ ok: true });
}));

// One student's attendance percentage per course, plus the overall figure the
// eligibility rule is checked against.
router.get('/student', can('attendance.view'), asyncHandler(async (req, res) => {
  const student = await resolveStudent(req, req.query.student_id);
  const termId = req.query.term_id ? V.int(req.query.term_id, { field: 'Term' }) : null;

  const params = [student.id];
  let termFilter = '';
  if (termId) { termFilter = ' AND co.term_id = ?'; params.push(termId); }

  const perCourse = await db.query(
    `SELECT co.id AS offering_id, c.code, c.title, t.name AS term_name,
            COUNT(ar.id) AS total,
            SUM(ar.status = 'present') AS present,
            SUM(ar.status = 'late') AS late,
            SUM(ar.status = 'absent') AS absent,
            SUM(ar.status = 'excused') AS excused
       FROM attendance_records ar
       JOIN attendance_sessions s ON s.id = ar.session_id
       JOIN course_offerings co ON co.id = s.offering_id
       JOIN courses c ON c.id = co.course_id
       JOIN terms t ON t.id = co.term_id
      WHERE ar.student_id = ?${termFilter}
      GROUP BY co.id, c.code, c.title, t.name
      ORDER BY c.code`,
    params,
  );

  // Late counts as attended; excused is removed from the denominator, because
  // penalising approved absence is what people complain about first.
  const rows = perCourse.map((r) => {
    const counted = Number(r.total) - Number(r.excused);
    const attended = Number(r.present) + Number(r.late);
    return {
      ...r,
      total: Number(r.total),
      present: Number(r.present),
      late: Number(r.late),
      absent: Number(r.absent),
      excused: Number(r.excused),
      percentage: counted > 0 ? Math.round((attended / counted) * 1000) / 10 : null,
    };
  });

  const totals = rows.reduce((acc, r) => {
    acc.counted += r.total - r.excused;
    acc.attended += r.present + r.late;
    return acc;
  }, { counted: 0, attended: 0 });

  res.json({
    student_id: student.id,
    courses: rows,
    overall: totals.counted > 0 ? Math.round((totals.attended / totals.counted) * 1000) / 10 : null,
  });
}));

// Class-wide summary: who is below the threshold, ordered worst first.
router.get('/report', can('attendance.report'), asyncHandler(async (req, res) => {
  const offeringId = V.int(req.query.offering_id, { field: 'Class', required: true });
  const threshold = Number(req.query.threshold || 75);

  const rows = await db.query(
    `SELECT s.id AS student_id, s.admission_no, s.roll_no, u.full_name,
            COUNT(ar.id) AS total,
            SUM(ar.status = 'present') AS present,
            SUM(ar.status = 'late') AS late,
            SUM(ar.status = 'absent') AS absent,
            SUM(ar.status = 'excused') AS excused
       FROM enrollments e
       JOIN students s ON s.id = e.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN attendance_sessions ses ON ses.offering_id = e.offering_id
       LEFT JOIN attendance_records ar ON ar.session_id = ses.id AND ar.student_id = s.id
      WHERE e.offering_id = ? AND e.status = 'enrolled'
      GROUP BY s.id, s.admission_no, s.roll_no, u.full_name
      ORDER BY u.full_name`,
    [offeringId],
  );

  const data = rows.map((r) => {
    const counted = Number(r.total) - Number(r.excused);
    const attended = Number(r.present) + Number(r.late);
    const percentage = counted > 0 ? Math.round((attended / counted) * 1000) / 10 : null;
    return { ...r, percentage, below_threshold: percentage !== null && percentage < threshold };
  }).sort((a, b) => (a.percentage ?? 101) - (b.percentage ?? 101));

  res.json({ offering_id: offeringId, threshold, data });
}));

// --- Staff attendance ------------------------------------------------------

router.get('/staff', can('attendance.view'), asyncHandler(async (req, res) => {
  const date = V.date(req.query.date, { field: 'Date', required: true });
  const rows = await db.query(
    `SELECT st.id AS staff_id, st.employee_id, u.full_name, d.name AS department_name,
            sa.id AS record_id, sa.check_in, sa.check_out, sa.status, sa.remarks
       FROM staff st
       JOIN users u ON u.id = st.user_id
       LEFT JOIN departments d ON d.id = st.department_id
       LEFT JOIN staff_attendance sa ON sa.staff_id = st.id AND sa.work_date = ?
      WHERE st.status IN ('active','on_leave')
      ORDER BY u.full_name`,
    [date],
  );
  res.json({ date, data: rows });
}));

router.post('/staff', can('attendance.manage'), asyncHandler(async (req, res) => {
  const date = V.date(req.body.work_date, { field: 'Date', required: true });
  const records = Array.isArray(req.body.records) ? req.body.records : null;
  if (!records || !records.length) throw ApiError.unprocessable('No attendance was submitted');

  await db.tx(async (t) => {
    for (const rec of records) {
      await t.exec(
        `INSERT INTO staff_attendance (staff_id, work_date, check_in, check_out, status, remarks)
         VALUES (?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE check_in = VALUES(check_in), check_out = VALUES(check_out),
           status = VALUES(status), remarks = VALUES(remarks)`,
        [V.int(rec.staff_id, { field: 'Staff', required: true }), date,
          V.time(rec.check_in, { field: 'Check in' }),
          V.time(rec.check_out, { field: 'Check out' }),
          V.enum_(rec.status, ['present', 'absent', 'late', 'leave', 'holiday', 'half_day'],
            { field: 'Status', fallback: 'present' }),
          V.str(rec.remarks, { field: 'Remarks', max: 255 })],
      );
    }
  });

  await audit(req, 'staff_attendance.save', 'date', date, { count: records.length });
  res.json({ ok: true, saved: records.length });
}));

// A teacher scanning cards with their own phone: same engine as the door
// kiosk, but authorised by their session and aimed at the class they opened.
router.post('/scan', can('attendance.manage'), asyncHandler(async (req, res) => {
  const offeringId = V.int(req.body.offering_id, { field: 'Class', required: true });
  const code = String(req.body.code || '').slice(0, 200);
  if (!code) throw ApiError.badRequest('No card was read');
  await assertCanTeach(req, offeringId);

  const out = await checkin.tap({
    code,
    offeringId,
    scannedBy: req.user.id,
    source: 'teacher',
    ip: req.ip,
  });
  res.json(out);
}));

// --- Day-wise registers -----------------------------------------------------
//
// Colleges that mark attendance once a day for a whole section, rather than
// in every class. The records land in the same table as subject registers, so
// a student's attendance percentage is still one calculation.

// Who may take a section's daily register: anyone who can manage attendance,
// but a plain teacher only for a section they actually teach.
async function assertCanTakeSection(req, sectionId) {
  if (req.isSuper || req.permissions.includes('attendance.report')) return;
  const mine = await db.one(
    `SELECT 1 AS ok FROM course_offerings o
       JOIN terms t ON t.id = o.term_id AND t.is_current = 1
      WHERE o.section_id = ? AND o.faculty_id = ? LIMIT 1`,
    [sectionId, req.user.id],
  );
  if (!mine) throw ApiError.forbidden('You do not teach this section');
}

router.get('/daily', can('attendance.view'), asyncHandler(async (req, res) => {
  const sectionId = V.int(req.query.section_id, { field: 'Section', required: true });
  const date = V.date(req.query.date, { field: 'Date', required: true });
  await assertCanTakeSection(req, sectionId);

  const session = await db.one(
    "SELECT * FROM attendance_sessions WHERE section_id = ? AND session_date = ? AND kind = 'daily'",
    [sectionId, date],
  );
  const students = await db.query(
    `SELECT s.id AS student_id, s.admission_no, s.roll_no, u.full_name, u.avatar_path,
            ar.status, ar.remarks
       FROM students s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN attendance_records ar ON ar.student_id = s.id AND ar.session_id = ?
      WHERE s.section_id = ? AND s.status = 'active'
      ORDER BY CAST(s.roll_no AS UNSIGNED), u.full_name`,
    [session ? session.id : 0, sectionId],
  );
  const section = await db.one(
    `SELECT sec.id, sec.name, b.name AS batch_name, p.name AS program_name
       FROM sections sec
       LEFT JOIN batches b ON b.id = sec.batch_id
       LEFT JOIN programs p ON p.id = b.program_id
      WHERE sec.id = ?`, [sectionId],
  );
  res.json({ session, section, date, students });
}));

router.post('/daily', can('attendance.manage'), asyncHandler(async (req, res) => {
  const sectionId = V.int(req.body.section_id, { field: 'Section', required: true });
  const date = V.date(req.body.session_date, { field: 'Date', required: true });
  const note = V.str(req.body.note, { field: 'Note', max: 255 });
  const records = Array.isArray(req.body.records) ? req.body.records : null;
  if (!records || !records.length) throw ApiError.unprocessable('No attendance was submitted');
  await assertCanTakeSection(req, sectionId);

  if (new Date(`${date}T00:00:00`) > new Date(new Date().toDateString())) {
    throw ApiError.unprocessable('That date is in the future');
  }

  const saved = await db.tx(async (t) => {
    let session = await t.one(
      "SELECT id, status FROM attendance_sessions WHERE section_id = ? AND session_date = ? AND kind = 'daily'",
      [sectionId, date],
    );
    if (session && session.status === 'locked') throw ApiError.conflict('That register is locked');
    if (session) {
      await t.exec('UPDATE attendance_sessions SET topic = ?, taken_by = ? WHERE id = ?', [note, req.user.id, session.id]);
    } else {
      const created = await t.exec(
        `INSERT INTO attendance_sessions (section_id, kind, session_date, topic, taken_by, status)
         VALUES (?, 'daily', ?, ?, ?, 'submitted')`,
        [sectionId, date, note, req.user.id],
      );
      session = { id: created.insertId };
    }

    let count = 0;
    for (const row of records) {
      const studentId = V.int(row.student_id, { field: 'Student', required: true });
      const status = V.enum_(row.status, STATUSES, { field: 'Status', required: true });
      await t.exec(
        `INSERT INTO attendance_records (session_id, student_id, status, remarks) VALUES (?,?,?,?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), remarks = VALUES(remarks)`,
        [session.id, studentId, status, V.str(row.remarks, { field: 'Remark', max: 255 })],
      );
      count += 1;
    }
    return { sessionId: session.id, count };
  });

  await audit(req, 'attendance.daily_save', 'section', sectionId, { date, count: saved.count });
  res.json({ ok: true, ...saved });
}));

// A teacher scanning cards into today's day register. Which register it is
// follows from the student's own section, so nothing has to be chosen.
router.post('/scan-day', can('attendance.manage'), asyncHandler(async (req, res) => {
  const code = String(req.body.code || '').slice(0, 200);
  if (!code) throw ApiError.badRequest('No card was read');
  if (await checkin.mode() !== 'daily') {
    throw ApiError.badRequest('This college takes attendance per class. Scan from inside a class register instead.');
  }
  const out = await checkin.tap({ code, scannedBy: req.user.id, source: 'teacher', ip: req.ip });
  res.json(out);
}));

module.exports = router;
