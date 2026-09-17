'use strict';
// Course offerings are the unit everything else hangs off: a course, taught in
// a term, to a section, by a member of faculty. Enrolment and the timetable
// live here too because they are meaningless without one.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V, buildUpdate } = require('../utils/validate');
const { assertCanTeach, assertEnrolled } = require('../utils/scope');

const router = express.Router();

const OFFERING_COLUMNS = `
  co.*, c.code AS course_code, c.title AS course_title, c.credit_hours, c.term_number,
  t.name AS term_name, t.is_current AS term_is_current,
  sec.name AS section_name, b.name AS batch_name, p.name AS program_name, p.code AS program_code,
  u.full_name AS faculty_name, r.name AS room_name,
  (SELECT COUNT(*) FROM enrollments e WHERE e.offering_id = co.id AND e.status = 'enrolled') AS student_count`;

const OFFERING_FROM = `
  FROM course_offerings co
  JOIN courses c ON c.id = co.course_id
  JOIN terms t ON t.id = co.term_id
  LEFT JOIN sections sec ON sec.id = co.section_id
  LEFT JOIN batches b ON b.id = sec.batch_id
  LEFT JOIN programs p ON p.id = c.program_id
  LEFT JOIN users u ON u.id = co.faculty_id
  LEFT JOIN rooms r ON r.id = co.room_id`;

router.get('/', can('offerings.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  for (const [key, col] of Object.entries({
    term_id: 'co.term_id',
    course_id: 'co.course_id',
    section_id: 'co.section_id',
    faculty_id: 'co.faculty_id',
    status: 'co.status',
    program_id: 'c.program_id',
  })) {
    if (req.query[key]) { where.push(`${col} = ?`); params.push(req.query[key]); }
  }
  if (req.query.q) {
    where.push('(c.code LIKE ? OR c.title LIKE ?)');
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }
  if (req.query.current_term === 'true') where.push('t.is_current = 1');

  // "mine" is what the faculty dashboard asks for. Students are always scoped
  // to their own enrolments, whatever they ask for.
  if (req.query.mine === 'true' || req.roles.includes('student')) {
    if (req.roles.includes('student')) {
      where.push(`co.id IN (SELECT e.offering_id FROM enrollments e
        JOIN students s ON s.id = e.student_id
        WHERE s.user_id = ? AND e.status = 'enrolled')`);
      params.push(req.user.id);
    } else {
      where.push('co.faculty_id = ?');
      params.push(req.user.id);
    }
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT ${OFFERING_COLUMNS} ${OFFERING_FROM}${whereSql}
     ORDER BY t.start_date DESC, c.code ASC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${OFFERING_FROM}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/:id', can('offerings.view'), asyncHandler(async (req, res) => {
  const offering = await db.one(`SELECT ${OFFERING_COLUMNS} ${OFFERING_FROM} WHERE co.id = ?`, [req.params.id]);
  if (!offering) throw ApiError.notFound('Class not found');
  await assertEnrolled(req, offering.id);

  const [slots, counts] = await Promise.all([
    db.query(
      `SELECT ts.*, r.name AS room_name FROM timetable_slots ts
       LEFT JOIN rooms r ON r.id = ts.room_id
       WHERE ts.offering_id = ? ORDER BY ts.day_of_week, ts.start_time`, [req.params.id],
    ),
    db.one(
      `SELECT
        (SELECT COUNT(*) FROM course_materials m WHERE m.offering_id = ?) AS materials,
        (SELECT COUNT(*) FROM assignments a WHERE a.offering_id = ?) AS assignments,
        (SELECT COUNT(*) FROM quizzes qz WHERE qz.offering_id = ?) AS quizzes,
        (SELECT COUNT(*) FROM attendance_sessions s WHERE s.offering_id = ?) AS sessions`,
      [req.params.id, req.params.id, req.params.id, req.params.id],
    ),
  ]);

  res.json({ ...offering, timetable: slots, counts });
}));

router.post('/', can('offerings.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const fields = {
    course_id: V.int(b.course_id, { field: 'Course', required: true }),
    term_id: V.int(b.term_id, { field: 'Term', required: true }),
    section_id: V.int(b.section_id, { field: 'Section' }),
    faculty_id: V.int(b.faculty_id, { field: 'Faculty' }),
    room_id: V.int(b.room_id, { field: 'Room' }),
    max_students: V.int(b.max_students, { field: 'Capacity', min: 1, max: 2000 }),
    status: V.enum_(b.status, ['planned', 'running', 'completed', 'cancelled'], { field: 'Status', fallback: 'running' }),
  };
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined && fields[k] !== null);
  const result = await db.exec(
    `INSERT INTO course_offerings (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((k) => fields[k]),
  );
  await audit(req, 'offering.create', 'offering', result.insertId, fields);
  res.status(201).json(await db.one(`SELECT ${OFFERING_COLUMNS} ${OFFERING_FROM} WHERE co.id = ?`, [result.insertId]));
}));

router.put('/:id', can('offerings.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const upd = buildUpdate('course_offerings', {
    course_id: V.int(b.course_id, { field: 'Course' }),
    term_id: V.int(b.term_id, { field: 'Term' }),
    section_id: V.int(b.section_id, { field: 'Section' }),
    faculty_id: V.int(b.faculty_id, { field: 'Faculty' }),
    room_id: V.int(b.room_id, { field: 'Room' }),
    max_students: V.int(b.max_students, { field: 'Capacity', min: 1, max: 2000 }),
    status: V.enum_(b.status, ['planned', 'running', 'completed', 'cancelled'], { field: 'Status' }),
  }, { id: req.params.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');

  const result = await db.exec(upd.sql, upd.params);
  if (!result.affectedRows) throw ApiError.notFound('Class not found');
  await audit(req, 'offering.update', 'offering', req.params.id);
  res.json(await db.one(`SELECT ${OFFERING_COLUMNS} ${OFFERING_FROM} WHERE co.id = ?`, [req.params.id]));
}));

router.delete('/:id', can('offerings.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec('DELETE FROM course_offerings WHERE id = ?', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('Class not found');
  await audit(req, 'offering.delete', 'offering', req.params.id);
  res.json({ ok: true });
}));

// --- Enrolment -------------------------------------------------------------

router.get('/:id/students', can('offerings.view'), asyncHandler(async (req, res) => {
  await assertEnrolled(req, req.params.id);
  const isStudent = req.roles.includes('student') && !req.isSuper;
  const rows = await db.query(
    `SELECT e.id AS enrollment_id, e.status AS enrollment_status, s.id AS student_id,
            s.admission_no, s.roll_no, u.full_name, u.email, u.avatar_path
       FROM enrollments e
       JOIN students s ON s.id = e.student_id
       JOIN users u ON u.id = s.user_id
      WHERE e.offering_id = ?
      ORDER BY CAST(s.roll_no AS UNSIGNED), u.full_name`,
    [req.params.id],
  );
  res.json(isStudent ? rows.map(({ email, ...rest }) => rest) : rows);
}));

// Bulk enrolment: give it a list of student ids, or a section, and everyone
// lands in the class. Re-running it is harmless.
router.post('/:id/enroll', can('enrollment.manage'), asyncHandler(async (req, res) => {
  const offering = await db.one('SELECT id, section_id FROM course_offerings WHERE id = ?', [req.params.id]);
  if (!offering) throw ApiError.notFound('Class not found');

  let studentIds = Array.isArray(req.body.student_ids) ? req.body.student_ids.map(Number).filter(Boolean) : [];

  if (!studentIds.length) {
    const sectionId = V.int(req.body.section_id, { field: 'Section' }) || offering.section_id;
    if (!sectionId) throw ApiError.unprocessable('Give either student_ids or a section to enrol from');
    const rows = await db.query(
      "SELECT id FROM students WHERE section_id = ? AND status = 'active'", [sectionId],
    );
    studentIds = rows.map((r) => r.id);
  }
  if (!studentIds.length) throw ApiError.unprocessable('There are no active students to enrol');

  let added = 0;
  for (const sid of studentIds) {
    const r = await db.exec(
      "INSERT INTO enrollments (student_id, offering_id) VALUES (?,?) ON DUPLICATE KEY UPDATE status = 'enrolled', dropped_at = NULL",
      [sid, offering.id],
    );
    if (r.affectedRows) added += 1;
  }

  await audit(req, 'enrollment.bulk', 'offering', offering.id, { count: added });
  res.json({ ok: true, enrolled: added });
}));

router.delete('/:id/enroll/:studentId', can('enrollment.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec(
    "UPDATE enrollments SET status = 'dropped', dropped_at = NOW() WHERE offering_id = ? AND student_id = ?",
    [req.params.id, req.params.studentId],
  );
  if (!result.affectedRows) throw ApiError.notFound('That student is not enrolled in this class');
  await audit(req, 'enrollment.drop', 'offering', req.params.id, { studentId: req.params.studentId });
  res.json({ ok: true });
}));

// --- Timetable -------------------------------------------------------------

router.post('/:id/timetable', can('timetable.manage'), asyncHandler(async (req, res) => {
  await assertCanTeach(req, req.params.id);
  const b = req.body;
  const start = V.time(b.start_time, { field: 'Start time', required: true });
  const end = V.time(b.end_time, { field: 'End time', required: true });
  if (end <= start) throw ApiError.unprocessable('The end time must be after the start time');

  const day = V.int(b.day_of_week, { field: 'Day', required: true, min: 0, max: 6 });
  const roomId = V.int(b.room_id, { field: 'Room' });

  // A room cannot host two classes at once; catching it here is far cheaper
  // than discovering it on the first day of term.
  if (roomId) {
    const clash = await db.one(
      `SELECT ts.id, c.code FROM timetable_slots ts
         JOIN course_offerings co ON co.id = ts.offering_id
         JOIN courses c ON c.id = co.course_id
        WHERE ts.room_id = ? AND ts.day_of_week = ?
          AND ts.start_time < ? AND ts.end_time > ? AND ts.offering_id <> ?`,
      [roomId, day, end, start, req.params.id],
    );
    if (clash) throw ApiError.conflict(`That room is already booked for ${clash.code} at this time`);
  }

  const result = await db.exec(
    'INSERT INTO timetable_slots (offering_id, day_of_week, start_time, end_time, room_id, kind) VALUES (?,?,?,?,?,?)',
    [req.params.id, day, start, end, roomId,
      V.enum_(b.kind, ['lecture', 'lab', 'tutorial'], { field: 'Kind', fallback: 'lecture' })],
  );
  await audit(req, 'timetable.create', 'offering', req.params.id, { day, start, end });
  res.status(201).json(await db.one('SELECT * FROM timetable_slots WHERE id = ?', [result.insertId]));
}));

router.delete('/timetable/:slotId', can('timetable.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec('DELETE FROM timetable_slots WHERE id = ?', [req.params.slotId]);
  if (!result.affectedRows) throw ApiError.notFound('Timetable slot not found');
  res.json({ ok: true });
}));

module.exports = router;
