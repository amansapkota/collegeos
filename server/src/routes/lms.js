'use strict';
// The learning side: notes and materials, assignments, and the submissions
// students hand in against them.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V, buildUpdate } = require('../utils/validate');
const { assertCanTeach, assertEnrolled, resolveStudent } = require('../utils/scope');
const { makeUploader, relPath, removeFile, DOC_TYPES, IMAGE_TYPES } = require('../middleware/upload');
const notify = require('../services/notify');

const router = express.Router();
const materialUpload = makeUploader('materials', { allow: [...DOC_TYPES, ...IMAGE_TYPES, 'video/mp4'] });
const submissionUpload = makeUploader('submissions', { allow: [...DOC_TYPES, ...IMAGE_TYPES] });

// =========================================================================
// Course materials
// =========================================================================

router.get('/materials', can('materials.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  if (req.query.offering_id) {
    await assertEnrolled(req, req.query.offering_id);
    where.push('m.offering_id = ?'); params.push(req.query.offering_id);
  } else if (req.roles.includes('student')) {
    where.push(`m.offering_id IN (SELECT e.offering_id FROM enrollments e
      JOIN students s ON s.id = e.student_id WHERE s.user_id = ? AND e.status = 'enrolled')`);
    params.push(req.user.id);
  }
  if (req.query.q) { where.push('(m.title LIKE ? OR m.description LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (req.query.week_number) { where.push('m.week_number = ?'); params.push(req.query.week_number); }
  // Students never see an unpublished draft.
  if (req.roles.includes('student') || req.roles.includes('guardian')) where.push('m.is_published = 1');

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT m.*, c.code AS course_code, c.title AS course_title, u.full_name AS uploaded_by_name
       FROM course_materials m
       JOIN course_offerings co ON co.id = m.offering_id
       JOIN courses c ON c.id = co.course_id
       LEFT JOIN users u ON u.id = m.uploaded_by
       ${whereSql} ORDER BY m.week_number IS NULL, m.week_number, m.created_at DESC
       LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(
    `SELECT COUNT(*) AS total FROM course_materials m
       JOIN course_offerings co ON co.id = m.offering_id${whereSql}`, params,
  );
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/materials', can('materials.manage'), materialUpload.single('file'), asyncHandler(async (req, res) => {
  const b = req.body;
  const offeringId = V.int(b.offering_id, { field: 'Class', required: true });
  await assertCanTeach(req, offeringId);

  const kind = V.enum_(b.kind, ['file', 'link', 'video', 'note'], { field: 'Kind', fallback: 'file' });
  if (kind === 'file' && !req.file) throw ApiError.unprocessable('Choose a file to upload');
  if (kind === 'link' && !b.url) throw ApiError.unprocessable('Give the link address');

  const result = await db.exec(
    `INSERT INTO course_materials
      (offering_id, title, description, kind, file_path, file_name, file_size, mime_type,
       url, week_number, is_published, uploaded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [offeringId,
      V.str(b.title, { field: 'Title', required: true, max: 190 }),
      V.str(b.description, { field: 'Description' }),
      kind,
      req.file ? relPath(req.file) : null,
      req.file ? req.file.originalname.slice(0, 255) : null,
      req.file ? req.file.size : null,
      req.file ? req.file.mimetype : null,
      V.str(b.url, { field: 'Link', max: 500 }),
      V.int(b.week_number, { field: 'Week', min: 1, max: 60 }),
      V.bool(b.is_published, { field: 'Published' }) ?? 1,
      req.user.id],
  );

  await audit(req, 'material.create', 'material', result.insertId, { offeringId });

  // Tell the class, but only once it is actually visible to them.
  const created = await db.one('SELECT * FROM course_materials WHERE id = ?', [result.insertId]);
  if (created.is_published) {
    const ids = await notify.audienceUserIds({ audience: 'students', offering_id: offeringId });
    notify.push(ids, {
      kind: 'material',
      title: 'New material posted',
      body: created.title,
      link: `/classes/${offeringId}`,
    }).catch(() => {});
  }

  res.status(201).json(created);
}));

router.put('/materials/:id', can('materials.manage'), asyncHandler(async (req, res) => {
  const material = await db.one('SELECT * FROM course_materials WHERE id = ?', [req.params.id]);
  if (!material) throw ApiError.notFound('Material not found');
  await assertCanTeach(req, material.offering_id);

  const upd = buildUpdate('course_materials', {
    title: V.str(req.body.title, { field: 'Title', max: 190 }),
    description: V.str(req.body.description, { field: 'Description' }),
    url: V.str(req.body.url, { field: 'Link', max: 500 }),
    week_number: V.int(req.body.week_number, { field: 'Week', min: 1, max: 60 }),
    is_published: V.bool(req.body.is_published, { field: 'Published' }),
  }, { id: material.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');

  await db.exec(upd.sql, upd.params);
  res.json(await db.one('SELECT * FROM course_materials WHERE id = ?', [material.id]));
}));

router.delete('/materials/:id', can('materials.manage'), asyncHandler(async (req, res) => {
  const material = await db.one('SELECT * FROM course_materials WHERE id = ?', [req.params.id]);
  if (!material) throw ApiError.notFound('Material not found');
  await assertCanTeach(req, material.offering_id);
  await db.exec('DELETE FROM course_materials WHERE id = ?', [material.id]);
  removeFile(material.file_path);
  await audit(req, 'material.delete', 'material', material.id);
  res.json({ ok: true });
}));

// =========================================================================
// Assignments
// =========================================================================

router.get('/assignments', can('assignments.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  let studentId = null;

  if (req.roles.includes('student')) {
    const student = await db.one('SELECT id FROM students WHERE user_id = ?', [req.user.id]);
    if (!student) throw ApiError.forbidden('No student record is linked to your account');
    studentId = student.id;
    where.push(`a.offering_id IN (SELECT e.offering_id FROM enrollments e
      WHERE e.student_id = ? AND e.status = 'enrolled')`);
    params.push(studentId);
    where.push('a.is_published = 1');
  }
  if (req.query.offering_id) { where.push('a.offering_id = ?'); params.push(req.query.offering_id); }
  if (req.query.mine === 'true' && !studentId) { where.push('co.faculty_id = ?'); params.push(req.user.id); }
  if (req.query.q) { where.push('a.title LIKE ?'); params.push(`%${req.query.q}%`); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';

  // For a student the row carries their own submission; for staff it carries
  // how many have handed in, which is what each side actually looks at.
  // studentId came from our own students table via the session, so it is an
  // integer by construction; it is coerced again here because it is inlined
  // rather than bound (the placeholder count must stay stable for the count
  // query that reuses `params`).
  const sid = Number(studentId);
  const extra = studentId
    ? `, (SELECT sub.status FROM assignment_submissions sub
          WHERE sub.assignment_id = a.id AND sub.student_id = ${sid}) AS my_status,
        (SELECT sub.marks FROM assignment_submissions sub
          WHERE sub.assignment_id = a.id AND sub.student_id = ${sid}) AS my_marks`
    : `, (SELECT COUNT(*) FROM assignment_submissions sub WHERE sub.assignment_id = a.id) AS submission_count,
        (SELECT COUNT(*) FROM assignment_submissions sub
          WHERE sub.assignment_id = a.id AND sub.status = 'graded') AS graded_count,
        (SELECT COUNT(*) FROM enrollments e WHERE e.offering_id = a.offering_id AND e.status = 'enrolled') AS class_size`;

  const rows = await db.query(
    `SELECT a.*, c.code AS course_code, c.title AS course_title, u.full_name AS created_by_name${extra}
       FROM assignments a
       JOIN course_offerings co ON co.id = a.offering_id
       JOIN courses c ON c.id = co.course_id
       LEFT JOIN users u ON u.id = a.created_by
       ${whereSql} ORDER BY a.due_at IS NULL, a.due_at DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(
    `SELECT COUNT(*) AS total FROM assignments a
       JOIN course_offerings co ON co.id = a.offering_id${whereSql}`, params,
  );
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/assignments/:id', can('assignments.view'), asyncHandler(async (req, res) => {
  const assignment = await db.one(
    `SELECT a.*, c.code AS course_code, c.title AS course_title, co.faculty_id
       FROM assignments a
       JOIN course_offerings co ON co.id = a.offering_id
       JOIN courses c ON c.id = co.course_id
      WHERE a.id = ?`, [req.params.id],
  );
  if (!assignment) throw ApiError.notFound('Assignment not found');
  await assertEnrolled(req, assignment.offering_id);

  if (req.roles.includes('student')) {
    const student = await db.one('SELECT id FROM students WHERE user_id = ?', [req.user.id]);
    const mine = await db.one(
      'SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?',
      [assignment.id, student.id],
    );
    return res.json({ ...assignment, mySubmission: mine });
  }

  const submissions = await db.query(
    `SELECT sub.*, s.admission_no, s.roll_no, u.full_name, g.full_name AS graded_by_name
       FROM enrollments e
       JOIN students s ON s.id = e.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN assignment_submissions sub ON sub.assignment_id = ? AND sub.student_id = s.id
       LEFT JOIN users g ON g.id = sub.graded_by
      WHERE e.offering_id = ? AND e.status = 'enrolled'
      ORDER BY CAST(s.roll_no AS UNSIGNED), u.full_name`,
    [assignment.id, assignment.offering_id],
  );
  return res.json({ ...assignment, submissions });
}));

router.post('/assignments', can('assignments.manage'), materialUpload.single('file'), asyncHandler(async (req, res) => {
  const b = req.body;
  const offeringId = V.int(b.offering_id, { field: 'Class', required: true });
  await assertCanTeach(req, offeringId);

  const result = await db.exec(
    `INSERT INTO assignments
      (offering_id, title, description, instructions, max_marks, weight, due_at, allow_late,
       attachment_path, attachment_name, is_published, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [offeringId,
      V.str(b.title, { field: 'Title', required: true, max: 190 }),
      V.str(b.description, { field: 'Description' }),
      V.str(b.instructions, { field: 'Instructions' }),
      V.num(b.max_marks, { field: 'Maximum marks', min: 0, max: 10000 }) ?? 100,
      V.num(b.weight, { field: 'Weight', min: 0, max: 100 }),
      V.datetime(b.due_at, { field: 'Due date' }),
      V.bool(b.allow_late, { field: 'Allow late' }) ?? 1,
      req.file ? relPath(req.file) : null,
      req.file ? req.file.originalname.slice(0, 255) : null,
      V.bool(b.is_published, { field: 'Published' }) ?? 1,
      req.user.id],
  );

  const created = await db.one('SELECT * FROM assignments WHERE id = ?', [result.insertId]);
  await audit(req, 'assignment.create', 'assignment', created.id, { offeringId });

  if (created.is_published) {
    const ids = await notify.audienceUserIds({ audience: 'students', offering_id: offeringId });
    notify.push(ids, {
      kind: 'assignment',
      title: 'New assignment',
      body: created.title,
      link: `/assignments/${created.id}`,
    }).catch(() => {});
  }

  res.status(201).json(created);
}));

router.put('/assignments/:id', can('assignments.manage'), asyncHandler(async (req, res) => {
  const assignment = await db.one('SELECT * FROM assignments WHERE id = ?', [req.params.id]);
  if (!assignment) throw ApiError.notFound('Assignment not found');
  await assertCanTeach(req, assignment.offering_id);

  const upd = buildUpdate('assignments', {
    title: V.str(req.body.title, { field: 'Title', max: 190 }),
    description: V.str(req.body.description, { field: 'Description' }),
    instructions: V.str(req.body.instructions, { field: 'Instructions' }),
    max_marks: V.num(req.body.max_marks, { field: 'Maximum marks', min: 0, max: 10000 }),
    weight: V.num(req.body.weight, { field: 'Weight', min: 0, max: 100 }),
    due_at: V.datetime(req.body.due_at, { field: 'Due date' }),
    allow_late: V.bool(req.body.allow_late, { field: 'Allow late' }),
    is_published: V.bool(req.body.is_published, { field: 'Published' }),
  }, { id: assignment.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');

  await db.exec(upd.sql, upd.params);
  res.json(await db.one('SELECT * FROM assignments WHERE id = ?', [assignment.id]));
}));

router.delete('/assignments/:id', can('assignments.manage'), asyncHandler(async (req, res) => {
  const assignment = await db.one('SELECT * FROM assignments WHERE id = ?', [req.params.id]);
  if (!assignment) throw ApiError.notFound('Assignment not found');
  await assertCanTeach(req, assignment.offering_id);
  await db.exec('DELETE FROM assignments WHERE id = ?', [assignment.id]);
  removeFile(assignment.attachment_path);
  await audit(req, 'assignment.delete', 'assignment', assignment.id);
  res.json({ ok: true });
}));

// --- Submissions -----------------------------------------------------------

router.post('/assignments/:id/submit', submissionUpload.single('file'), asyncHandler(async (req, res) => {
  const assignment = await db.one('SELECT * FROM assignments WHERE id = ?', [req.params.id]);
  if (!assignment) throw ApiError.notFound('Assignment not found');
  if (!assignment.is_published) throw ApiError.forbidden('This assignment is not open yet');

  const student = await db.one('SELECT id FROM students WHERE user_id = ?', [req.user.id]);
  if (!student) throw ApiError.forbidden('Only students can submit work');
  await assertEnrolled(req, assignment.offering_id);

  const now = new Date();
  const isLate = assignment.due_at ? now > new Date(assignment.due_at) : false;
  if (isLate && !assignment.allow_late) {
    throw ApiError.forbidden('The deadline for this assignment has passed');
  }

  const existing = await db.one(
    'SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?',
    [assignment.id, student.id],
  );
  if (existing && existing.status === 'graded') {
    throw ApiError.conflict('This assignment has already been graded and cannot be resubmitted');
  }

  const content = V.str(req.body.content, { field: 'Answer' });
  if (!content && !req.file) throw ApiError.unprocessable('Write an answer or attach a file');

  // A resubmission replaces the old file rather than orphaning it on disk.
  if (existing && req.file && existing.file_path) removeFile(existing.file_path);

  await db.exec(
    `INSERT INTO assignment_submissions
       (assignment_id, student_id, content, file_path, file_name, submitted_at, is_late, status)
     VALUES (?,?,?,?,?,NOW(),?, 'submitted')
     ON DUPLICATE KEY UPDATE
       content = VALUES(content),
       file_path = COALESCE(VALUES(file_path), file_path),
       file_name = COALESCE(VALUES(file_name), file_name),
       submitted_at = VALUES(submitted_at), is_late = VALUES(is_late), status = 'submitted'`,
    [assignment.id, student.id, content,
      req.file ? relPath(req.file) : null,
      req.file ? req.file.originalname.slice(0, 255) : null,
      isLate ? 1 : 0],
  );

  await audit(req, 'assignment.submit', 'assignment', assignment.id, { late: isLate });
  res.status(201).json(await db.one(
    'SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?',
    [assignment.id, student.id],
  ));
}));

router.put('/submissions/:id/grade', can('assignments.grade'), asyncHandler(async (req, res) => {
  const submission = await db.one(
    `SELECT sub.*, a.offering_id, a.max_marks, a.title, s.user_id AS student_user_id
       FROM assignment_submissions sub
       JOIN assignments a ON a.id = sub.assignment_id
       JOIN students s ON s.id = sub.student_id
      WHERE sub.id = ?`, [req.params.id],
  );
  if (!submission) throw ApiError.notFound('Submission not found');
  await assertCanTeach(req, submission.offering_id);

  const marks = V.num(req.body.marks, { field: 'Marks', required: true, min: 0 });
  if (marks > Number(submission.max_marks)) {
    throw ApiError.unprocessable(`Marks cannot be more than the maximum of ${submission.max_marks}`);
  }

  await db.exec(
    `UPDATE assignment_submissions
        SET marks = ?, feedback = ?, graded_by = ?, graded_at = NOW(), status = 'graded'
      WHERE id = ?`,
    [marks, V.str(req.body.feedback, { field: 'Feedback' }), req.user.id, submission.id],
  );

  notify.push([submission.student_user_id], {
    kind: 'grade',
    title: 'Assignment graded',
    body: `${submission.title}: ${marks} / ${submission.max_marks}`,
    link: `/assignments/${submission.assignment_id}`,
  }).catch(() => {});

  await audit(req, 'assignment.grade', 'submission', submission.id, { marks });
  res.json(await db.one('SELECT * FROM assignment_submissions WHERE id = ?', [submission.id]));
}));

// A student's own work across every class, for the portal list.
router.get('/submissions/mine', asyncHandler(async (req, res) => {
  const student = await resolveStudent(req, req.query.student_id);
  const rows = await db.query(
    `SELECT sub.*, a.title, a.max_marks, a.due_at, c.code AS course_code, c.title AS course_title
       FROM assignment_submissions sub
       JOIN assignments a ON a.id = sub.assignment_id
       JOIN course_offerings co ON co.id = a.offering_id
       JOIN courses c ON c.id = co.course_id
      WHERE sub.student_id = ? ORDER BY sub.submitted_at DESC LIMIT 100`,
    [student.id],
  );
  res.json(rows);
}));

module.exports = router;
