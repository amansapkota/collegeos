'use strict';
// Students, staff, guardians, and the user/role administration behind them.
// Admitting a student and hiring a member of staff both create the login as
// part of the same transaction, so there is never a person without an account
// or an account without a person.
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../config/db');
const mail = require('../services/mail');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V, buildUpdate } = require('../utils/validate');
const fs = require('fs');
const { makeUploader, relPath, IMAGE_TYPES } = require('../middleware/upload');
const csv = require('../utils/csv');
const {
  parseAdmission, createStudent, uniqueUsername: uniqueStudentUsername, tempPassword: studentTempPassword,
} = require('../services/students');

const router = express.Router();
const avatarUpload = makeUploader('avatars', { allow: IMAGE_TYPES, maxMb: 4 });
const importUpload = makeUploader('imports', { allow: ['text/csv', 'application/vnd.ms-excel', 'text/plain', 'application/octet-stream'], maxMb: 5 });

const tempPassword = () => `${crypto.randomBytes(5).toString('base64url')}A1!`;

// A login name that is readable and certainly free: first name plus a numeric
// suffix, bumped until the insert would not collide.
async function uniqueUsername(fullName, fallbackPrefix) {
  const base = String(fullName || fallbackPrefix || 'user')
    .toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
  for (let i = 0; i < 200; i += 1) {
    const candidate = i === 0 ? base : `${base}${i}`;
    const hit = await db.one('SELECT id FROM users WHERE username = ?', [candidate]);
    if (!hit) return candidate;
  }
  return `${base}${Date.now().toString().slice(-6)}`;
}

async function assignRole(exec, userId, slug) {
  const role = await db.one('SELECT id FROM roles WHERE slug = ?', [slug]);
  if (!role) throw ApiError.unprocessable(`Role "${slug}" does not exist`);
  await exec('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?,?)', [userId, role.id]);
}

// =========================================================================
// Students
// =========================================================================

const STUDENT_COLUMNS = `
  s.*, u.username, u.email, u.full_name, u.phone, u.avatar_path, u.status AS user_status,
  u.last_login_at, p.name AS program_name, p.code AS program_code,
  b.name AS batch_name, sec.name AS section_name, d.name AS department_name`;

const STUDENT_FROM = `
  FROM students s
  JOIN users u ON u.id = s.user_id
  LEFT JOIN programs p ON p.id = s.program_id
  LEFT JOIN departments d ON d.id = p.department_id
  LEFT JOIN batches b ON b.id = s.batch_id
  LEFT JOIN sections sec ON sec.id = s.section_id`;

router.get('/students', can('students.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  if (req.query.q) {
    where.push('(u.full_name LIKE ? OR s.admission_no LIKE ? OR s.roll_no LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)');
    for (let i = 0; i < 5; i += 1) params.push(`%${req.query.q}%`);
  }
  for (const [key, col] of Object.entries({
    program_id: 's.program_id',
    batch_id: 's.batch_id',
    section_id: 's.section_id',
    status: 's.status',
    current_term: 's.current_term',
    gender: 's.gender',
  })) {
    if (req.query[key]) { where.push(`${col} = ?`); params.push(req.query[key]); }
  }
  // A teacher who is not an administrator sees only students in their classes.
  if (!req.isSuper && !req.permissions.includes('students.manage') && req.roles.includes('faculty')) {
    where.push(`s.id IN (SELECT e.student_id FROM enrollments e
      JOIN course_offerings co ON co.id = e.offering_id WHERE co.faculty_id = ?)`);
    params.push(req.user.id);
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT ${STUDENT_COLUMNS} ${STUDENT_FROM}${whereSql}
     ORDER BY u.full_name ASC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${STUDENT_FROM}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/students/:id', can('students.view'), asyncHandler(async (req, res) => {
  const student = await db.one(`SELECT ${STUDENT_COLUMNS} ${STUDENT_FROM} WHERE s.id = ?`, [req.params.id]);
  if (!student) throw ApiError.notFound('Student not found');

  const [guardians, enrollments, termResults] = await Promise.all([
    db.query(
      `SELECT g.*, sg.is_primary FROM student_guardians sg
       JOIN guardians g ON g.id = sg.guardian_id WHERE sg.student_id = ?`, [req.params.id],
    ),
    db.query(
      `SELECT e.id, e.status, c.code, c.title, c.credit_hours, t.name AS term_name, co.id AS offering_id
         FROM enrollments e
         JOIN course_offerings co ON co.id = e.offering_id
         JOIN courses c ON c.id = co.course_id
         JOIN terms t ON t.id = co.term_id
        WHERE e.student_id = ? ORDER BY t.start_date DESC, c.code`, [req.params.id],
    ),
    db.query(
      `SELECT tr.*, t.name AS term_name FROM term_results tr
       JOIN terms t ON t.id = tr.term_id
       WHERE tr.student_id = ? ORDER BY t.start_date`, [req.params.id],
    ),
  ]);

  res.json({ ...student, guardians, enrollments, termResults });
}));

router.post('/students', can('students.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const a = parseAdmission(b);

  if (await db.one('SELECT id FROM users WHERE email = ?', [a.email])) {
    throw ApiError.conflict('Another account already uses that email address');
  }

  const username = a.username || await uniqueStudentUsername(a.full_name);
  const password = a.password || studentTempPassword();
  const created = await db.tx((t) => createStudent(t, a, { username, password }));

  await audit(req, 'student.admit', 'student', created.studentId, { admissionNo: a.admission_no, fullName: a.full_name });

  if (b.send_welcome_email !== false) {
    mail.templates.welcome({ to: a.email, name: a.full_name, username, password, portal: 'Student' })
      .catch(() => {});
  }

  const row = await db.one(`SELECT ${STUDENT_COLUMNS} ${STUDENT_FROM} WHERE s.id = ?`, [created.studentId]);
  res.status(201).json({ ...row, generatedPassword: a.password ? undefined : password });
}));

// --- Bulk import -------------------------------------------------------------

const IMPORT_COLUMNS = [
  'full_name', 'email', 'admission_no', 'roll_no', 'phone', 'gender', 'dob', 'admission_date',
  'program_code', 'batch_name', 'section_name', 'current_term', 'registration_no', 'address_current',
  'guardian_name', 'guardian_relation', 'guardian_phone', 'guardian_email',
];

router.get('/students/import/template', can('students.manage'), (req, res) => {
  const sample = ['Sita Thapa', 'sita.thapa@example.edu.np', '2026-0101', '1', '9800000000', 'female', '2007-04-12',
    '2026-07-15', 'BSCCSIT', '2026 Intake', 'A', '1', '', 'Kathmandu', 'Hari Thapa', 'father', '9811111111', ''];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="student-import-template.csv"');
  res.send(`\uFEFF${csv.stringify([IMPORT_COLUMNS, sample])}\r\n`);
});

const placeholders = (list) => (list.length ? list.map(() => '?').join(',') : 'NULL');

// Two steps with one endpoint: `commit=false` validates every row and reports
// problems without writing anything; `commit=true` re-validates and creates
// the valid rows, each in its own transaction so one bad row cannot undo the
// others. Codes (programme, batch, section) are resolved to ids here so the
// office can fill the sheet without knowing internal ids.
router.post('/students/import', can('students.manage'), importUpload.single('file'), asyncHandler(async (req, res) => {
  const commit = req.body.commit === true || req.body.commit === 'true';
  let text = typeof req.body.csv === 'string' ? req.body.csv : null;
  if (req.file) {
    try {
      text = await fs.promises.readFile(req.file.path, 'utf8');
    } finally {
      fs.promises.unlink(req.file.path).catch(() => {});
    }
  }
  if (!text) throw ApiError.badRequest('Upload a CSV file');

  const { headers, records } = csv.toObjects(text);
  const missing = ['full_name', 'email', 'admission_no'].filter((h) => !headers.includes(h));
  if (missing.length) {
    throw ApiError.unprocessable(`The file is missing required column(s): ${missing.join(', ')}. Download the template to see the expected columns.`);
  }
  if (!records.length) throw ApiError.unprocessable('The file has no data rows');
  if (records.length > 2000) throw ApiError.unprocessable('Import at most 2000 students per file');

  const [programs, batches, sections] = await Promise.all([
    db.query('SELECT id, code, name FROM programs'),
    db.query('SELECT id, program_id, name FROM batches'),
    db.query('SELECT id, batch_id, name FROM sections'),
  ]);
  const norm = (v) => String(v || '').trim().toLowerCase();

  const emailsInFile = new Map();
  const admissionsInFile = new Map();
  records.forEach((r, i) => {
    const e = norm(r.email);
    const a = norm(r.admission_no);
    if (e) emailsInFile.set(e, (emailsInFile.get(e) || []).concat(i));
    if (a) admissionsInFile.set(a, (admissionsInFile.get(a) || []).concat(i));
  });

  const emailKeys = [...emailsInFile.keys()];
  const admissionKeys = [...admissionsInFile.keys()];
  const existingEmails = new Set((await db.query(
    `SELECT LOWER(email) AS e FROM users WHERE LOWER(email) IN (${placeholders(emailKeys)})`, emailKeys,
  )).map((r) => r.e));
  const existingAdmissions = new Set((await db.query(
    `SELECT LOWER(admission_no) AS a FROM students WHERE LOWER(admission_no) IN (${placeholders(admissionKeys)})`, admissionKeys,
  )).map((r) => r.a));

  const rows = records.map((r, i) => {
    const errors = [];
    const program = r.program_code ? programs.find((p) => norm(p.code) === norm(r.program_code)) : null;
    if (r.program_code && !program) errors.push(`Unknown programme code "${r.program_code}"`);
    if (r.batch_name && !r.program_code) errors.push('A batch needs a programme code');
    const batch = r.batch_name && program
      ? batches.find((b) => b.program_id === program.id && norm(b.name) === norm(r.batch_name)) : null;
    if (r.batch_name && program && !batch) errors.push(`No batch "${r.batch_name}" in ${program.code}`);
    if (r.section_name && !r.batch_name) errors.push('A section needs a batch name');
    const section = r.section_name && batch
      ? sections.find((x) => x.batch_id === batch.id && norm(x.name) === norm(r.section_name)) : null;
    if (r.section_name && batch && !section) errors.push(`No section "${r.section_name}" in ${batch.name}`);

    let admission = null;
    try {
      admission = parseAdmission({
        ...r,
        program_id: program ? program.id : undefined,
        batch_id: batch ? batch.id : undefined,
        section_id: section ? section.id : undefined,
      });
    } catch (err) {
      errors.push(err.message);
    }

    const e = norm(r.email);
    const a = norm(r.admission_no);
    if (e && existingEmails.has(e)) errors.push('Email already belongs to an account');
    if (e && emailsInFile.get(e).length > 1) errors.push(`Email repeated on rows ${emailsInFile.get(e).map((x) => x + 2).join(', ')}`);
    if (a && existingAdmissions.has(a)) errors.push('Admission number already exists');
    if (a && admissionsInFile.get(a).length > 1) errors.push(`Admission number repeated on rows ${admissionsInFile.get(a).map((x) => x + 2).join(', ')}`);

    return { row: i + 2, full_name: r.full_name, email: r.email, admission_no: r.admission_no, errors, admission };
  });

  const valid = rows.filter((r) => !r.errors.length);
  if (!commit) {
    return res.json({
      committed: false,
      total: rows.length,
      valid: valid.length,
      invalid: rows.length - valid.length,
      rows: rows.map(({ admission, ...rest }) => rest),
    });
  }

  const reserved = new Set();
  const created = [];
  const failed = [];
  for (const r of valid) {
    try {
      const username = await uniqueStudentUsername(r.admission.full_name, reserved);
      const password = studentTempPassword();
      const out = await db.tx((t) => createStudent(t, r.admission, { username, password }));
      created.push({
        row: r.row, full_name: r.full_name, email: r.email, admission_no: r.admission_no,
        username, password, student_id: out.studentId,
      });
    } catch (err) {
      failed.push({ row: r.row, full_name: r.full_name, error: err.code === 'ER_DUP_ENTRY' ? 'Duplicate email or admission number' : err.message });
    }
  }

  await audit(req, 'student.import', 'student', null, { created: created.length, failed: failed.length, skipped: rows.length - valid.length });

  // Welcome emails go out in the background, one at a time.
  if (req.body.send_welcome_email === true || req.body.send_welcome_email === 'true') {
    (async () => {
      for (const c of created) {
        await mail.templates.welcome({ to: c.email, name: c.full_name, username: c.username, password: c.password, portal: 'Student' }).catch(() => {});
      }
    })();
  }

  // Passwords are returned once so the office can download a credentials
  // sheet; they are not stored anywhere readable.
  return res.json({
    committed: true,
    total: rows.length,
    created: created.length,
    failed: failed.length,
    skipped: rows.length - valid.length,
    credentials: created,
    failures: failed,
  });
}));

router.put('/students/:id', can('students.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const student = await db.one('SELECT * FROM students WHERE id = ?', [req.params.id]);
  if (!student) throw ApiError.notFound('Student not found');

  const studentFields = {
    admission_no: V.str(b.admission_no, { field: 'Admission number', max: 50 }),
    roll_no: V.str(b.roll_no, { field: 'Roll number', max: 50 }),
    registration_no: V.str(b.registration_no, { field: 'Registration number', max: 60 }),
    symbol_no: V.str(b.symbol_no, { field: 'Symbol number', max: 60 }),
    program_id: V.int(b.program_id, { field: 'Programme' }),
    batch_id: V.int(b.batch_id, { field: 'Batch' }),
    section_id: V.int(b.section_id, { field: 'Section' }),
    current_term: V.int(b.current_term, { field: 'Current term', min: 1, max: 24 }),
    admission_date: V.date(b.admission_date, { field: 'Admission date' }),
    dob: V.date(b.dob, { field: 'Date of birth' }),
    gender: V.enum_(b.gender, ['male', 'female', 'other'], { field: 'Gender' }),
    blood_group: V.str(b.blood_group, { field: 'Blood group', max: 10 }),
    nationality: V.str(b.nationality, { field: 'Nationality', max: 60 }),
    religion: V.str(b.religion, { field: 'Religion', max: 60 }),
    address_current: V.str(b.address_current, { field: 'Current address', max: 255 }),
    address_permanent: V.str(b.address_permanent, { field: 'Permanent address', max: 255 }),
    emergency_contact: V.str(b.emergency_contact, { field: 'Emergency contact', max: 120 }),
    previous_school: V.str(b.previous_school, { field: 'Previous school', max: 190 }),
    status: V.enum_(b.status, ['active', 'graduated', 'dropped', 'suspended', 'transferred'], { field: 'Status' }),
    notes: V.str(b.notes, { field: 'Notes' }),
  };
  const userFields = {
    full_name: V.str(b.full_name, { field: 'Full name', max: 150 }),
    email: V.email(b.email, { field: 'Email' }),
    phone: V.str(b.phone, { field: 'Phone', max: 40 }),
    campus_id: V.int(b.campus_id, { field: 'Campus' }),
    status: V.enum_(b.user_status, ['active', 'inactive', 'suspended'], { field: 'Account status' }),
  };

  await db.tx(async (t) => {
    const su = buildUpdate('students', studentFields, { id: student.id });
    if (su) await t.exec(su.sql, su.params);
    const uu = buildUpdate('users', userFields, { id: student.user_id });
    if (uu) await t.exec(uu.sql, uu.params);
  });

  await audit(req, 'student.update', 'student', student.id);
  res.json(await db.one(`SELECT ${STUDENT_COLUMNS} ${STUDENT_FROM} WHERE s.id = ?`, [student.id]));
}));

// Deleting removes the login too, and every dependent row cascades from there.
router.delete('/students/:id', can('students.delete'), asyncHandler(async (req, res) => {
  const student = await db.one('SELECT user_id, admission_no FROM students WHERE id = ?', [req.params.id]);
  if (!student) throw ApiError.notFound('Student not found');
  await db.exec('DELETE FROM users WHERE id = ?', [student.user_id]);
  await audit(req, 'student.delete', 'student', req.params.id, { admissionNo: student.admission_no });
  res.json({ ok: true });
}));

router.post('/students/:id/guardians', can('students.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const student = await db.one('SELECT id FROM students WHERE id = ?', [req.params.id]);
  if (!student) throw ApiError.notFound('Student not found');

  const guardianId = await db.tx(async (t) => {
    let gid = V.int(b.guardian_id, { field: 'Guardian' });
    if (!gid) {
      const g = await t.exec(
        'INSERT INTO guardians (full_name, relation, phone, email, occupation, address) VALUES (?,?,?,?,?,?)',
        [V.str(b.full_name, { field: 'Full name', required: true, max: 150 }),
          V.str(b.relation, { field: 'Relation', max: 40 }) || 'guardian',
          V.str(b.phone, { field: 'Phone', max: 40 }),
          V.email(b.email, { field: 'Email' }),
          V.str(b.occupation, { field: 'Occupation', max: 120 }),
          V.str(b.address, { field: 'Address', max: 255 })],
      );
      gid = g.insertId;
    }
    await t.exec(
      `INSERT INTO student_guardians (student_id, guardian_id, is_primary) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE is_primary = VALUES(is_primary)`,
      [student.id, gid, V.bool(b.is_primary, { field: 'Primary' }) || 0],
    );
    return gid;
  });

  await audit(req, 'student.guardian_linked', 'student', student.id, { guardianId });
  res.status(201).json(await db.one('SELECT * FROM guardians WHERE id = ?', [guardianId]));
}));

// The children a signed-in guardian may view, for the portal's ward switcher.
router.get('/my-wards', asyncHandler(async (req, res) => {
  if (!req.roles.includes('guardian')) return res.json([]);
  const rows = await db.query(
    `SELECT s.id, s.admission_no, u.full_name, p.name AS program_name, sec.name AS section_name, sg.is_primary
       FROM guardians g
       JOIN student_guardians sg ON sg.guardian_id = g.id
       JOIN students s ON s.id = sg.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id
       LEFT JOIN sections sec ON sec.id = s.section_id
      WHERE g.user_id = ?
      ORDER BY sg.is_primary DESC, u.full_name`, [req.user.id],
  );
  return res.json(rows);
}));

// Gives a guardian their own login, linked to the students already attached.
router.post('/guardians/:id/create-login', can('guardians.manage'), asyncHandler(async (req, res) => {
  const guardian = await db.one('SELECT * FROM guardians WHERE id = ?', [req.params.id]);
  if (!guardian) throw ApiError.notFound('Guardian not found');
  if (guardian.user_id) throw ApiError.conflict('This guardian already has a login');
  if (!guardian.email) throw ApiError.unprocessable('Add an email address to the guardian first');

  const existing = await db.one('SELECT id FROM users WHERE email = ?', [guardian.email]);
  if (existing) throw ApiError.conflict('Another account already uses that email address');

  const username = await uniqueUsername(guardian.full_name, 'guardian');
  const password = tempPassword();

  await db.tx(async (t) => {
    const u = await t.exec(
      `INSERT INTO users (username, email, password_hash, full_name, phone, status, must_change_password)
       VALUES (?,?,?,?,?, 'active', 1)`,
      [username, guardian.email, await bcrypt.hash(password, 11), guardian.full_name, guardian.phone],
    );
    await assignRole(t.exec, u.insertId, 'guardian');
    await t.exec('UPDATE guardians SET user_id = ? WHERE id = ?', [u.insertId, guardian.id]);
  });

  mail.templates.welcome({
    to: guardian.email, name: guardian.full_name, username, password, portal: 'Parent / Guardian',
  }).catch(() => {});

  await audit(req, 'guardian.login_created', 'guardian', guardian.id);
  res.status(201).json({ ok: true, username, password });
}));

// =========================================================================
// Staff
// =========================================================================

const STAFF_COLUMNS = `
  st.*, u.username, u.email, u.full_name, u.phone, u.avatar_path, u.status AS user_status,
  u.last_login_at, d.name AS department_name,
  (SELECT GROUP_CONCAT(r.slug) FROM user_roles ur JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = u.id) AS role_slugs`;

const STAFF_FROM = `
  FROM staff st
  JOIN users u ON u.id = st.user_id
  LEFT JOIN departments d ON d.id = st.department_id`;

router.get('/staff', can('staff.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  if (req.query.q) {
    where.push('(u.full_name LIKE ? OR st.employee_id LIKE ? OR u.email LIKE ? OR st.designation LIKE ?)');
    for (let i = 0; i < 4; i += 1) params.push(`%${req.query.q}%`);
  }
  for (const [key, col] of Object.entries({
    department_id: 'st.department_id',
    staff_type: 'st.staff_type',
    employment_type: 'st.employment_type',
    status: 'st.status',
  })) {
    if (req.query[key]) { where.push(`${col} = ?`); params.push(req.query[key]); }
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT ${STAFF_COLUMNS} ${STAFF_FROM}${whereSql} ORDER BY u.full_name ASC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${STAFF_FROM}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/staff/:id', can('staff.view'), asyncHandler(async (req, res) => {
  const row = await db.one(`SELECT ${STAFF_COLUMNS} ${STAFF_FROM} WHERE st.id = ?`, [req.params.id]);
  if (!row) throw ApiError.notFound('Staff member not found');
  const teaching = await db.query(
    `SELECT co.id, c.code, c.title, t.name AS term_name, sec.name AS section_name,
            (SELECT COUNT(*) FROM enrollments e WHERE e.offering_id = co.id AND e.status = 'enrolled') AS student_count
       FROM course_offerings co
       JOIN courses c ON c.id = co.course_id
       JOIN terms t ON t.id = co.term_id
       LEFT JOIN sections sec ON sec.id = co.section_id
      WHERE co.faculty_id = ? ORDER BY t.start_date DESC, c.code`,
    [row.user_id],
  );
  res.json({ ...row, teaching });
}));

router.post('/staff', can('staff.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const fullName = V.str(b.full_name, { field: 'Full name', required: true, max: 150 });
  const email = V.email(b.email, { field: 'Email', required: true });
  const employeeId = V.str(b.employee_id, { field: 'Employee ID', required: true, max: 50 });
  const roleSlugs = Array.isArray(b.roles) && b.roles.length ? b.roles : ['faculty'];

  if (await db.one('SELECT id FROM users WHERE email = ?', [email])) {
    throw ApiError.conflict('Another account already uses that email address');
  }

  const username = V.str(b.username, { field: 'Username', max: 80 }) || await uniqueUsername(fullName, 'staff');
  const password = V.str(b.password, { field: 'Password', min: 8, max: 200 }) || tempPassword();

  const staffId = await db.tx(async (t) => {
    const u = await t.exec(
      `INSERT INTO users (username, email, password_hash, full_name, phone, campus_id, status, must_change_password)
       VALUES (?,?,?,?,?,?, 'active', 1)`,
      [username, email, await bcrypt.hash(password, 11), fullName,
        V.str(b.phone, { field: 'Phone', max: 40 }), V.int(b.campus_id, { field: 'Campus' })],
    );
    for (const slug of roleSlugs) await assignRole(t.exec, u.insertId, slug);

    const s = await t.exec(
      `INSERT INTO staff
        (user_id, employee_id, department_id, designation, staff_type, employment_type, join_date,
         qualification, specialization, experience_years, dob, gender, address,
         bank_account, bank_name, pan_no, basic_salary, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [u.insertId, employeeId,
        V.int(b.department_id, { field: 'Department' }),
        V.str(b.designation, { field: 'Designation', max: 120 }),
        V.enum_(b.staff_type, ['faculty', 'admin', 'support', 'management'], { field: 'Staff type', fallback: 'faculty' }),
        V.enum_(b.employment_type, ['full_time', 'part_time', 'contract', 'visiting'],
          { field: 'Employment type', fallback: 'full_time' }),
        V.date(b.join_date, { field: 'Join date' }),
        V.str(b.qualification, { field: 'Qualification', max: 255 }),
        V.str(b.specialization, { field: 'Specialization', max: 190 }),
        V.num(b.experience_years, { field: 'Experience', min: 0, max: 80 }),
        V.date(b.dob, { field: 'Date of birth' }),
        V.enum_(b.gender, ['male', 'female', 'other'], { field: 'Gender' }),
        V.str(b.address, { field: 'Address', max: 255 }),
        V.str(b.bank_account, { field: 'Bank account', max: 80 }),
        V.str(b.bank_name, { field: 'Bank name', max: 120 }),
        V.str(b.pan_no, { field: 'PAN', max: 40 }),
        V.num(b.basic_salary, { field: 'Basic salary', min: 0 }) || 0,
        V.enum_(b.status, ['active', 'on_leave', 'resigned', 'terminated'], { field: 'Status', fallback: 'active' })],
    );
    return s.insertId;
  });

  await audit(req, 'staff.create', 'staff', staffId, { employeeId, fullName, roles: roleSlugs });

  if (b.send_welcome_email !== false) {
    mail.templates.welcome({ to: email, name: fullName, username, password, portal: 'Staff' }).catch(() => {});
  }

  const created = await db.one(`SELECT ${STAFF_COLUMNS} ${STAFF_FROM} WHERE st.id = ?`, [staffId]);
  res.status(201).json({ ...created, generatedPassword: b.password ? undefined : password });
}));

router.put('/staff/:id', can('staff.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const staff = await db.one('SELECT * FROM staff WHERE id = ?', [req.params.id]);
  if (!staff) throw ApiError.notFound('Staff member not found');

  const staffFields = {
    employee_id: V.str(b.employee_id, { field: 'Employee ID', max: 50 }),
    department_id: V.int(b.department_id, { field: 'Department' }),
    designation: V.str(b.designation, { field: 'Designation', max: 120 }),
    staff_type: V.enum_(b.staff_type, ['faculty', 'admin', 'support', 'management'], { field: 'Staff type' }),
    employment_type: V.enum_(b.employment_type, ['full_time', 'part_time', 'contract', 'visiting'], { field: 'Employment type' }),
    join_date: V.date(b.join_date, { field: 'Join date' }),
    end_date: V.date(b.end_date, { field: 'End date' }),
    qualification: V.str(b.qualification, { field: 'Qualification', max: 255 }),
    specialization: V.str(b.specialization, { field: 'Specialization', max: 190 }),
    experience_years: V.num(b.experience_years, { field: 'Experience', min: 0, max: 80 }),
    dob: V.date(b.dob, { field: 'Date of birth' }),
    gender: V.enum_(b.gender, ['male', 'female', 'other'], { field: 'Gender' }),
    address: V.str(b.address, { field: 'Address', max: 255 }),
    bank_account: V.str(b.bank_account, { field: 'Bank account', max: 80 }),
    bank_name: V.str(b.bank_name, { field: 'Bank name', max: 120 }),
    pan_no: V.str(b.pan_no, { field: 'PAN', max: 40 }),
    basic_salary: V.num(b.basic_salary, { field: 'Basic salary', min: 0 }),
    status: V.enum_(b.status, ['active', 'on_leave', 'resigned', 'terminated'], { field: 'Status' }),
  };
  const userFields = {
    full_name: V.str(b.full_name, { field: 'Full name', max: 150 }),
    email: V.email(b.email, { field: 'Email' }),
    phone: V.str(b.phone, { field: 'Phone', max: 40 }),
    campus_id: V.int(b.campus_id, { field: 'Campus' }),
    status: V.enum_(b.user_status, ['active', 'inactive', 'suspended'], { field: 'Account status' }),
  };

  await db.tx(async (t) => {
    const su = buildUpdate('staff', staffFields, { id: staff.id });
    if (su) await t.exec(su.sql, su.params);
    const uu = buildUpdate('users', userFields, { id: staff.user_id });
    if (uu) await t.exec(uu.sql, uu.params);

    if (Array.isArray(b.roles)) {
      await t.exec('DELETE FROM user_roles WHERE user_id = ?', [staff.user_id]);
      for (const slug of b.roles) await assignRole(t.exec, staff.user_id, slug);
    }
  });

  await audit(req, 'staff.update', 'staff', staff.id);
  res.json(await db.one(`SELECT ${STAFF_COLUMNS} ${STAFF_FROM} WHERE st.id = ?`, [staff.id]));
}));

router.delete('/staff/:id', can('staff.delete'), asyncHandler(async (req, res) => {
  const staff = await db.one('SELECT user_id, employee_id FROM staff WHERE id = ?', [req.params.id]);
  if (!staff) throw ApiError.notFound('Staff member not found');
  await db.exec('DELETE FROM users WHERE id = ?', [staff.user_id]);
  await audit(req, 'staff.delete', 'staff', req.params.id, { employeeId: staff.employee_id });
  res.json({ ok: true });
}));

// =========================================================================
// Guardians, users, roles
// =========================================================================

router.get('/guardians', can('guardians.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  if (req.query.q) {
    where.push('(g.full_name LIKE ? OR g.phone LIKE ? OR g.email LIKE ?)');
    for (let i = 0; i < 3; i += 1) params.push(`%${req.query.q}%`);
  }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT g.*, (SELECT COUNT(*) FROM student_guardians sg WHERE sg.guardian_id = g.id) AS student_count
       FROM guardians g${whereSql} ORDER BY g.full_name LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM guardians g${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/users', can('users.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  if (req.query.q) {
    where.push('(u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ?)');
    for (let i = 0; i < 3; i += 1) params.push(`%${req.query.q}%`);
  }
  if (req.query.status) { where.push('u.status = ?'); params.push(req.query.status); }
  if (req.query.role) {
    where.push('EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.slug = ?)');
    params.push(req.query.role);
  }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT u.id, u.username, u.email, u.full_name, u.phone, u.status, u.last_login_at, u.created_at,
            (SELECT GROUP_CONCAT(r.slug) FROM user_roles ur JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = u.id) AS role_slugs
       FROM users u${whereSql} ORDER BY u.full_name LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM users u${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.put('/users/:id/roles', can('roles.manage'), asyncHandler(async (req, res) => {
  const user = await db.one('SELECT id, username FROM users WHERE id = ?', [req.params.id]);
  if (!user) throw ApiError.notFound('User not found');
  if (!Array.isArray(req.body.roles)) throw ApiError.unprocessable('roles must be a list of role slugs');

  // Refuse to remove the last super admin, which would lock everybody out.
  if (!req.body.roles.includes('super_admin')) {
    const supers = await db.one(
      `SELECT COUNT(*) AS n FROM user_roles ur JOIN roles r ON r.id = ur.role_id
        WHERE r.slug = 'super_admin' AND ur.user_id <> ?`, [user.id],
    );
    const wasSuper = await db.one(
      `SELECT 1 AS x FROM user_roles ur JOIN roles r ON r.id = ur.role_id
        WHERE r.slug = 'super_admin' AND ur.user_id = ?`, [user.id],
    );
    if (wasSuper && Number(supers.n) === 0) {
      throw ApiError.conflict('This is the only super administrator. Promote someone else first.');
    }
  }

  await db.tx(async (t) => {
    await t.exec('DELETE FROM user_roles WHERE user_id = ?', [user.id]);
    for (const slug of req.body.roles) await assignRole(t.exec, user.id, slug);
  });
  await audit(req, 'user.roles_changed', 'user', user.id, { roles: req.body.roles });
  res.json({ ok: true });
}));

router.put('/users/:id/status', can('users.manage'), asyncHandler(async (req, res) => {
  const status = V.enum_(req.body.status, ['active', 'inactive', 'suspended'], { field: 'Status', required: true });
  if (Number(req.params.id) === req.user.id) {
    throw ApiError.badRequest('You cannot change the status of your own account');
  }
  const result = await db.exec('UPDATE users SET status = ? WHERE id = ?', [status, req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('User not found');
  if (status !== 'active') {
    await db.exec("UPDATE user_tokens SET revoked_at = NOW() WHERE user_id = ? AND kind = 'refresh'", [req.params.id]);
  }
  await audit(req, 'user.status_changed', 'user', req.params.id, { status });
  res.json({ ok: true });
}));

router.post('/users/:id/reset-password', can('users.manage'), asyncHandler(async (req, res) => {
  const user = await db.one('SELECT id, email, full_name, username FROM users WHERE id = ?', [req.params.id]);
  if (!user) throw ApiError.notFound('User not found');
  const password = tempPassword();
  await db.exec('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?',
    [await bcrypt.hash(password, 11), user.id]);
  await db.exec("UPDATE user_tokens SET revoked_at = NOW() WHERE user_id = ? AND kind = 'refresh'", [user.id]);
  await audit(req, 'user.password_reset_by_admin', 'user', user.id);

  mail.templates.welcome({
    to: user.email, name: user.full_name, username: user.username, password, portal: 'Portal',
  }).catch(() => {});

  res.json({ ok: true, password });
}));

router.get('/roles', can('roles.view'), asyncHandler(async (req, res) => {
  const roles = await db.query(
    `SELECT r.*, (SELECT COUNT(*) FROM user_roles ur WHERE ur.role_id = r.id) AS user_count
       FROM roles r ORDER BY r.id`,
  );
  const perms = await db.query(
    `SELECT rp.role_id, p.slug FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id`,
  );
  const byRole = {};
  for (const p of perms) (byRole[p.role_id] = byRole[p.role_id] || []).push(p.slug);
  res.json(roles.map((r) => ({ ...r, permissions: byRole[r.id] || [] })));
}));

router.get('/permissions', can('roles.view'), asyncHandler(async (req, res) => {
  res.json(await db.query('SELECT * FROM permissions ORDER BY module, slug'));
}));

router.put('/roles/:id/permissions', can('roles.manage'), asyncHandler(async (req, res) => {
  const role = await db.one('SELECT id, slug FROM roles WHERE id = ?', [req.params.id]);
  if (!role) throw ApiError.notFound('Role not found');
  if (role.slug === 'super_admin') throw ApiError.badRequest('The super administrator role always has every permission');
  if (!Array.isArray(req.body.permissions)) throw ApiError.unprocessable('permissions must be a list of slugs');

  await db.tx(async (t) => {
    await t.exec('DELETE FROM role_permissions WHERE role_id = ?', [role.id]);
    for (const slug of req.body.permissions) {
      const p = await db.one('SELECT id FROM permissions WHERE slug = ?', [slug]);
      if (p) await t.exec('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?,?)', [role.id, p.id]);
    }
  });
  await audit(req, 'role.permissions_changed', 'role', role.id, { count: req.body.permissions.length });
  res.json({ ok: true });
}));

// Avatar upload works for the caller's own account, or for anyone when the
// caller administers users.
router.post('/users/:id/avatar', avatarUpload.single('file'), asyncHandler(async (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId !== req.user.id && !req.isSuper && !req.permissions.includes('users.manage')) {
    throw ApiError.forbidden('You can only change your own picture');
  }
  if (!req.file) throw ApiError.badRequest('No image was uploaded');
  const rel = relPath(req.file);
  await db.exec('UPDATE users SET avatar_path = ? WHERE id = ?', [rel, targetId]);
  res.json({ ok: true, avatar: rel });
}));

module.exports = router;
