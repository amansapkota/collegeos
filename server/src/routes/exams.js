'use strict';
// Examinations: the exam itself, its per-class schedule, marks entry, and the
// result processing that turns marks into grades, GPA and a transcript.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V, buildUpdate } = require('../utils/validate');
const { crudRouter } = require('./_crud');
const { assertCanTeach, resolveStudent } = require('../utils/scope');
const grading = require('../services/grading');
const notify = require('../services/notify');
const mail = require('../services/mail');
const sms = require('../services/sms');
const settings = require('../services/settings');

const router = express.Router();

// --- Exam types and the grading scale --------------------------------------

router.use('/types', crudRouter({
  table: 'exam_types',
  entity: 'exam_type',
  viewPerm: 'exams.view',
  managePerm: 'exams.manage',
  searchable: ['exam_types.name'],
  orderBy: 'exam_types.id ASC',
  parse: (b, req, isUpdate) => ({
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 80 }),
    slug: V.str(b.slug, { field: 'Slug', required: !isUpdate, max: 60 }),
    weight: V.num(b.weight, { field: 'Weight', min: 0, max: 100 }),
    counts_toward: V.enum_(b.counts_toward, ['internal', 'external', 'none'], { field: 'Counts toward', fallback: undefined }),
    description: V.str(b.description, { field: 'Description', max: 255 }),
  }),
}));

router.get('/grade-scale', can('results.view'), asyncHandler(async (req, res) => {
  res.json(await db.query('SELECT * FROM grade_scales ORDER BY min_percent DESC'));
}));

router.put('/grade-scale', can('results.manage'), asyncHandler(async (req, res) => {
  const bands = Array.isArray(req.body.bands) ? req.body.bands : null;
  if (!bands || !bands.length) throw ApiError.unprocessable('Send the full list of grade bands');

  await db.tx(async (t) => {
    await t.exec('DELETE FROM grade_scales');
    for (const band of bands) {
      await t.exec(
        'INSERT INTO grade_scales (grade, min_percent, max_percent, grade_point, remarks, is_pass) VALUES (?,?,?,?,?,?)',
        [V.str(band.grade, { field: 'Grade', required: true, max: 5 }),
          V.num(band.min_percent, { field: 'Minimum percent', required: true, min: 0, max: 100 }),
          V.num(band.max_percent, { field: 'Maximum percent', required: true, min: 0, max: 100 }),
          V.num(band.grade_point, { field: 'Grade point', required: true, min: 0, max: 10 }),
          V.str(band.remarks, { field: 'Remarks', max: 80 }),
          V.bool(band.is_pass, { field: 'Pass' }) ?? 1],
      );
    }
  });

  grading.invalidateScale();
  await audit(req, 'grade_scale.update', 'grade_scale', null, { bands: bands.length });
  res.json(await db.query('SELECT * FROM grade_scales ORDER BY min_percent DESC'));
}));

// --- Exams -----------------------------------------------------------------

router.get('/', can('exams.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  if (req.query.term_id) { where.push('e.term_id = ?'); params.push(req.query.term_id); }
  if (req.query.status) { where.push('e.status = ?'); params.push(req.query.status); }
  if (req.query.q) { where.push('e.name LIKE ?'); params.push(`%${req.query.q}%`); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT e.*, et.name AS exam_type_name, et.counts_toward, t.name AS term_name,
            (SELECT COUNT(*) FROM exam_schedules es WHERE es.exam_id = e.id) AS scheduled_count
       FROM exams e
       JOIN exam_types et ON et.id = e.exam_type_id
       JOIN terms t ON t.id = e.term_id
       ${whereSql} ORDER BY e.start_date DESC, e.id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM exams e${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/:id', can('exams.view'), asyncHandler(async (req, res) => {
  const exam = await db.one(
    `SELECT e.*, et.name AS exam_type_name, et.counts_toward, t.name AS term_name
       FROM exams e JOIN exam_types et ON et.id = e.exam_type_id JOIN terms t ON t.id = e.term_id
      WHERE e.id = ?`, [req.params.id],
  );
  if (!exam) throw ApiError.notFound('Exam not found');

  const schedules = await db.query(
    `SELECT es.*, c.code AS course_code, c.title AS course_title, sec.name AS section_name,
            r.name AS room_name, u.full_name AS invigilator_name,
            (SELECT COUNT(*) FROM marks m WHERE m.exam_schedule_id = es.id) AS marks_entered,
            (SELECT COUNT(*) FROM enrollments en WHERE en.offering_id = es.offering_id AND en.status = 'enrolled') AS class_size
       FROM exam_schedules es
       JOIN course_offerings co ON co.id = es.offering_id
       JOIN courses c ON c.id = co.course_id
       LEFT JOIN sections sec ON sec.id = co.section_id
       LEFT JOIN rooms r ON r.id = es.room_id
       LEFT JOIN users u ON u.id = es.invigilator_id
      WHERE es.exam_id = ? ORDER BY es.exam_date, es.start_time, c.code`,
    [req.params.id],
  );
  res.json({ ...exam, schedules });
}));

router.post('/', can('exams.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const result = await db.exec(
    'INSERT INTO exams (exam_type_id, term_id, name, start_date, end_date, status) VALUES (?,?,?,?,?,?)',
    [V.int(b.exam_type_id, { field: 'Exam type', required: true }),
      V.int(b.term_id, { field: 'Term', required: true }),
      V.str(b.name, { field: 'Name', required: true, max: 150 }),
      V.date(b.start_date, { field: 'Start date' }),
      V.date(b.end_date, { field: 'End date' }),
      V.enum_(b.status, ['draft', 'scheduled', 'ongoing', 'completed', 'published'], { field: 'Status', fallback: 'draft' })],
  );
  await audit(req, 'exam.create', 'exam', result.insertId);
  res.status(201).json(await db.one('SELECT * FROM exams WHERE id = ?', [result.insertId]));
}));

router.put('/:id', can('exams.manage'), asyncHandler(async (req, res) => {
  const upd = buildUpdate('exams', {
    exam_type_id: V.int(req.body.exam_type_id, { field: 'Exam type' }),
    term_id: V.int(req.body.term_id, { field: 'Term' }),
    name: V.str(req.body.name, { field: 'Name', max: 150 }),
    start_date: V.date(req.body.start_date, { field: 'Start date' }),
    end_date: V.date(req.body.end_date, { field: 'End date' }),
    status: V.enum_(req.body.status, ['draft', 'scheduled', 'ongoing', 'completed', 'published'], { field: 'Status' }),
  }, { id: req.params.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');
  const result = await db.exec(upd.sql, upd.params);
  if (!result.affectedRows) throw ApiError.notFound('Exam not found');
  await audit(req, 'exam.update', 'exam', req.params.id);
  res.json(await db.one('SELECT * FROM exams WHERE id = ?', [req.params.id]));
}));

router.delete('/:id', can('exams.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec('DELETE FROM exams WHERE id = ?', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('Exam not found');
  await audit(req, 'exam.delete', 'exam', req.params.id);
  res.json({ ok: true });
}));

// --- Scheduling ------------------------------------------------------------

// Schedules one class, or every class in the term at once. Bulk is what an
// exam officer actually wants: a mid-term covers the whole term's timetable.
router.post('/:id/schedule', can('exams.manage'), asyncHandler(async (req, res) => {
  const exam = await db.one('SELECT * FROM exams WHERE id = ?', [req.params.id]);
  if (!exam) throw ApiError.notFound('Exam not found');

  if (req.body.all_in_term) {
    const offerings = await db.query(
      "SELECT id FROM course_offerings WHERE term_id = ? AND status <> 'cancelled'", [exam.term_id],
    );
    let added = 0;
    for (const o of offerings) {
      const r = await db.exec(
        `INSERT IGNORE INTO exam_schedules (exam_id, offering_id, max_marks, pass_marks) VALUES (?,?,?,?)`,
        [exam.id, o.id,
          V.num(req.body.max_marks, { field: 'Maximum marks', min: 1 }) ?? 100,
          V.num(req.body.pass_marks, { field: 'Pass marks', min: 0 }) ?? 40],
      );
      if (r.affectedRows) added += 1;
    }
    await audit(req, 'exam.schedule_bulk', 'exam', exam.id, { added });
    return res.json({ ok: true, scheduled: added });
  }

  const result = await db.exec(
    `INSERT INTO exam_schedules
       (exam_id, offering_id, exam_date, start_time, end_time, room_id, max_marks, pass_marks, invigilator_id)
     VALUES (?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       exam_date = VALUES(exam_date), start_time = VALUES(start_time), end_time = VALUES(end_time),
       room_id = VALUES(room_id), max_marks = VALUES(max_marks), pass_marks = VALUES(pass_marks),
       invigilator_id = VALUES(invigilator_id)`,
    [exam.id,
      V.int(req.body.offering_id, { field: 'Class', required: true }),
      V.date(req.body.exam_date, { field: 'Date' }),
      V.time(req.body.start_time, { field: 'Start time' }),
      V.time(req.body.end_time, { field: 'End time' }),
      V.int(req.body.room_id, { field: 'Room' }),
      V.num(req.body.max_marks, { field: 'Maximum marks', min: 1 }) ?? 100,
      V.num(req.body.pass_marks, { field: 'Pass marks', min: 0 }) ?? 40,
      V.int(req.body.invigilator_id, { field: 'Invigilator' })],
  );
  await audit(req, 'exam.schedule', 'exam', exam.id, { offeringId: req.body.offering_id });
  return res.status(201).json({ ok: true, id: result.insertId });
}));

router.delete('/schedule/:scheduleId', can('exams.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec('DELETE FROM exam_schedules WHERE id = ?', [req.params.scheduleId]);
  if (!result.affectedRows) throw ApiError.notFound('Exam schedule not found');
  res.json({ ok: true });
}));

// The student-facing exam routine: what they sit, when and where.
router.get('/routine/mine', can('exams.view'), asyncHandler(async (req, res) => {
  const student = await resolveStudent(req, req.query.student_id);
  const rows = await db.query(
    `SELECT es.exam_date, es.start_time, es.end_time, es.max_marks, es.pass_marks,
            e.name AS exam_name, et.name AS exam_type_name, e.status,
            c.code AS course_code, c.title AS course_title, r.name AS room_name
       FROM enrollments en
       JOIN exam_schedules es ON es.offering_id = en.offering_id
       JOIN exams e ON e.id = es.exam_id
       JOIN exam_types et ON et.id = e.exam_type_id
       JOIN course_offerings co ON co.id = en.offering_id
       JOIN courses c ON c.id = co.course_id
       LEFT JOIN rooms r ON r.id = es.room_id
      WHERE en.student_id = ? AND en.status = 'enrolled' AND e.status <> 'draft'
      ORDER BY es.exam_date, es.start_time`,
    [student.id],
  );
  res.json(rows);
}));

// --- Marks entry -----------------------------------------------------------

router.get('/marks/sheet', can('marks.view'), asyncHandler(async (req, res) => {
  const scheduleId = V.int(req.query.schedule_id, { field: 'Exam schedule', required: true });
  const schedule = await db.one(
    `SELECT es.*, c.code AS course_code, c.title AS course_title, e.name AS exam_name, e.status AS exam_status
       FROM exam_schedules es
       JOIN course_offerings co ON co.id = es.offering_id
       JOIN courses c ON c.id = co.course_id
       JOIN exams e ON e.id = es.exam_id
      WHERE es.id = ?`, [scheduleId],
  );
  if (!schedule) throw ApiError.notFound('Exam schedule not found');
  await assertCanTeach(req, schedule.offering_id);

  const students = await db.query(
    `SELECT s.id AS student_id, s.admission_no, s.roll_no, s.symbol_no, u.full_name,
            m.marks_obtained, m.is_absent, m.remarks
       FROM enrollments en
       JOIN students s ON s.id = en.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN marks m ON m.student_id = s.id AND m.exam_schedule_id = ?
      WHERE en.offering_id = ? AND en.status = 'enrolled'
      ORDER BY CAST(s.roll_no AS UNSIGNED), u.full_name`,
    [scheduleId, schedule.offering_id],
  );
  res.json({ schedule, students });
}));

// Saves a whole marks sheet, then recomputes the affected results so the
// grade a teacher sees is never out of step with the marks they just entered.
router.post('/marks/sheet', can('marks.manage'), asyncHandler(async (req, res) => {
  const scheduleId = V.int(req.body.schedule_id, { field: 'Exam schedule', required: true });
  const records = Array.isArray(req.body.records) ? req.body.records : null;
  if (!records || !records.length) throw ApiError.unprocessable('No marks were submitted');

  const schedule = await db.one('SELECT * FROM exam_schedules WHERE id = ?', [scheduleId]);
  if (!schedule) throw ApiError.notFound('Exam schedule not found');
  await assertCanTeach(req, schedule.offering_id);

  const enrolled = await db.query(
    "SELECT student_id FROM enrollments WHERE offering_id = ? AND status = 'enrolled'",
    [schedule.offering_id],
  );
  const allowed = new Set(enrolled.map((e) => e.student_id));
  const max = Number(schedule.max_marks);

  await db.tx(async (t) => {
    for (const rec of records) {
      const studentId = V.int(rec.student_id, { field: 'Student', required: true });
      if (!allowed.has(studentId)) throw ApiError.unprocessable('A student submitted is not enrolled in this class');

      const isAbsent = V.bool(rec.is_absent, { field: 'Absent' }) ?? 0;
      const marks = isAbsent ? null : V.num(rec.marks_obtained, { field: 'Marks', min: 0 });
      if (marks !== null && marks > max) {
        throw ApiError.unprocessable(`Marks cannot be more than the maximum of ${max}`);
      }
      await t.exec(
        `INSERT INTO marks (exam_schedule_id, student_id, marks_obtained, is_absent, remarks, entered_by)
         VALUES (?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE marks_obtained = VALUES(marks_obtained), is_absent = VALUES(is_absent),
           remarks = VALUES(remarks), entered_by = VALUES(entered_by)`,
        [scheduleId, studentId, marks, isAbsent,
          V.str(rec.remarks, { field: 'Remarks', max: 255 }), req.user.id],
      );
    }
  });

  for (const rec of records) {
    await grading.computeResult(Number(rec.student_id), schedule.offering_id);
  }

  await audit(req, 'marks.save', 'exam_schedule', scheduleId, { count: records.length });
  res.json({ ok: true, saved: records.length });
}));

// --- Results ---------------------------------------------------------------

// Recomputes every result and GPA in a term. Deliberately a separate step from
// publishing so the office can check the numbers before students see them.
router.post('/results/process', can('results.manage'), asyncHandler(async (req, res) => {
  const termId = V.int(req.body.term_id, { field: 'Term', required: true });

  const pairs = await db.query(
    `SELECT DISTINCT en.student_id, en.offering_id
       FROM enrollments en
       JOIN course_offerings co ON co.id = en.offering_id
      WHERE co.term_id = ? AND en.status = 'enrolled'`,
    [termId],
  );
  for (const p of pairs) await grading.computeResult(p.student_id, p.offering_id);

  const students = [...new Set(pairs.map((p) => p.student_id))];
  for (const sid of students) await grading.computeTermResult(sid, termId);
  const ranked = await grading.rankTerm(termId);

  await audit(req, 'results.process', 'term', termId, { students: students.length, results: pairs.length });
  res.json({ ok: true, results: pairs.length, students: students.length, ranked });
}));

router.post('/results/publish', can('results.publish'), asyncHandler(async (req, res) => {
  const termId = V.int(req.body.term_id, { field: 'Term', required: true });
  const term = await db.one('SELECT * FROM terms WHERE id = ?', [termId]);
  if (!term) throw ApiError.notFound('Term not found');

  await db.exec("UPDATE results SET status = 'published' WHERE term_id = ?", [termId]);
  await db.exec("UPDATE term_results SET status = 'published' WHERE term_id = ?", [termId]);

  const students = await db.query(
    `SELECT DISTINCT s.user_id, u.email, u.full_name
       FROM term_results tr JOIN students s ON s.id = tr.student_id JOIN users u ON u.id = s.user_id
      WHERE tr.term_id = ?`, [termId],
  );

  notify.push(students.map((s) => s.user_id), {
    kind: 'result',
    title: 'Results published',
    body: `Your results for ${term.name} are now available.`,
    link: '/results',
  }).catch(() => {});

  if (req.body.send_sms) {
    const institution = await settings.get('institution.short_name', 'College');
    (async () => {
      for (const s of students) {
        const st = await db.one('SELECT id FROM students WHERE user_id = ?', [s.user_id]);
        if (!st) continue;
        await sms.sendMany(await sms.studentContacts(st.id),
          `${institution}: results for ${term.name} are published. ${s.full_name} can view them in the student portal.`,
          { template: 'result_published' });
      }
    })().catch(() => {});
  }

  if (req.body.send_email) {
    for (const s of students) {
      mail.templates.resultPublished({ to: s.email, name: s.full_name, termName: term.name }).catch(() => {});
    }
  }

  await audit(req, 'results.publish', 'term', termId, { students: students.length });
  res.json({ ok: true, notified: students.length });
}));

// A full transcript: every term, every course, GPA and CGPA.
router.get('/results/transcript', can('results.view'), asyncHandler(async (req, res) => {
  const student = await resolveStudent(req, req.query.student_id);
  const isOwner = req.roles.includes('student') || req.roles.includes('guardian');
  const publishedOnly = isOwner ? " AND r.status = 'published'" : '';

  const [profile, courses, terms] = await Promise.all([
    db.one(
      `SELECT s.id, s.admission_no, s.roll_no, s.registration_no, u.full_name,
              p.name AS program_name, p.code AS program_code, p.required_credits,
              b.name AS batch_name
         FROM students s JOIN users u ON u.id = s.user_id
         LEFT JOIN programs p ON p.id = s.program_id
         LEFT JOIN batches b ON b.id = s.batch_id
        WHERE s.id = ?`, [student.id],
    ),
    db.query(
      `SELECT r.*, c.code AS course_code, c.title AS course_title, t.name AS term_name, t.number AS term_number
         FROM results r
         JOIN course_offerings co ON co.id = r.offering_id
         JOIN courses c ON c.id = co.course_id
         JOIN terms t ON t.id = r.term_id
        WHERE r.student_id = ?${publishedOnly}
        ORDER BY t.start_date, c.code`, [student.id],
    ),
    db.query(
      `SELECT tr.*, t.name AS term_name, t.number AS term_number
         FROM term_results tr JOIN terms t ON t.id = tr.term_id
        WHERE tr.student_id = ?${isOwner ? " AND tr.status = 'published'" : ''}
        ORDER BY t.start_date`, [student.id],
    ),
  ]);

  const latest = terms.length ? terms[terms.length - 1] : null;
  res.json({
    student: profile,
    courses,
    terms,
    cgpa: latest ? latest.cgpa : null,
    totalCredits: terms.reduce((a, t) => a + Number(t.credits_earned || 0), 0),
  });
}));

// The class-wide results grid an exam officer checks before publishing.
router.get('/results/term', can('results.view'), asyncHandler(async (req, res) => {
  const termId = V.int(req.query.term_id, { field: 'Term', required: true });
  const where = ['tr.term_id = ?'];
  const params = [termId];
  if (req.query.program_id) { where.push('s.program_id = ?'); params.push(req.query.program_id); }
  if (req.query.section_id) { where.push('s.section_id = ?'); params.push(req.query.section_id); }

  const rows = await db.query(
    `SELECT tr.*, s.admission_no, s.roll_no, u.full_name, p.name AS program_name, sec.name AS section_name
       FROM term_results tr
       JOIN students s ON s.id = tr.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id
       LEFT JOIN sections sec ON sec.id = s.section_id
      WHERE ${where.join(' AND ')}
      ORDER BY tr.rank_in_batch IS NULL, tr.rank_in_batch, u.full_name`,
    params,
  );
  res.json(rows);
}));

module.exports = router;
