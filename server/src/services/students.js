'use strict';
// Admitting a student: login + student record + optional guardian, in the
// caller's transaction. Shared by the admission form and the CSV import so the
// two can never create a student differently.
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../config/db');
const { ApiError } = require('../utils/http');
const { V } = require('../utils/validate');

const tempPassword = () => `${crypto.randomBytes(5).toString('base64url')}A1!`;

// A readable login name that is certainly free: first name plus a numeric
// suffix. `reserved` holds names already handed out earlier in the same
// import, which are not in the database yet.
async function uniqueUsername(fullName, reserved = new Set()) {
  const base = String(fullName || 'student').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'student';
  for (let i = 0; i < 500; i += 1) {
    const candidate = i === 0 ? base : `${base}${i}`;
    if (reserved.has(candidate)) continue;
    const hit = await db.one('SELECT id FROM users WHERE username = ?', [candidate]);
    if (!hit) {
      reserved.add(candidate);
      return candidate;
    }
  }
  const fallback = `${base}${Date.now().toString().slice(-6)}`;
  reserved.add(fallback);
  return fallback;
}

// Validates and normalises one admission. Throws ApiError(422) naming the
// first problem, which the import shows against the row.
function parseAdmission(b) {
  return {
    full_name: V.str(b.full_name, { field: 'Full name', required: true, max: 150 }),
    email: V.email(b.email, { field: 'Email', required: true }),
    admission_no: V.str(b.admission_no, { field: 'Admission number', required: true, max: 50 }),
    username: V.str(b.username, { field: 'Username', max: 80 }),
    password: V.str(b.password, { field: 'Password', min: 8, max: 200 }),
    phone: V.str(b.phone, { field: 'Phone', max: 40 }),
    campus_id: V.int(b.campus_id, { field: 'Campus' }),
    roll_no: V.str(b.roll_no, { field: 'Roll number', max: 50 }),
    registration_no: V.str(b.registration_no, { field: 'Registration number', max: 60 }),
    symbol_no: V.str(b.symbol_no, { field: 'Symbol number', max: 60 }),
    program_id: V.int(b.program_id, { field: 'Programme' }),
    batch_id: V.int(b.batch_id, { field: 'Batch' }),
    section_id: V.int(b.section_id, { field: 'Section' }),
    current_term: V.int(b.current_term, { field: 'Current term', min: 1, max: 24 }),
    admission_date: V.date(b.admission_date, { field: 'Admission date' }),
    dob: V.date(b.dob, { field: 'Date of birth' }),
    gender: V.enum_(b.gender ? String(b.gender).toLowerCase() : b.gender, ['male', 'female', 'other'], { field: 'Gender' }),
    blood_group: V.str(b.blood_group, { field: 'Blood group', max: 10 }),
    nationality: V.str(b.nationality, { field: 'Nationality', max: 60 }),
    religion: V.str(b.religion, { field: 'Religion', max: 60 }),
    address_current: V.str(b.address_current, { field: 'Current address', max: 255 }),
    address_permanent: V.str(b.address_permanent, { field: 'Permanent address', max: 255 }),
    emergency_contact: V.str(b.emergency_contact, { field: 'Emergency contact', max: 120 }),
    previous_school: V.str(b.previous_school, { field: 'Previous school', max: 190 }),
    status: V.enum_(b.status, ['active', 'graduated', 'dropped', 'suspended', 'transferred'], { field: 'Status', fallback: 'active' }),
    notes: V.str(b.notes, { field: 'Notes' }),
    guardian: b.guardian_name ? {
      full_name: V.str(b.guardian_name, { field: 'Guardian name', max: 150 }),
      relation: V.str(b.guardian_relation, { field: 'Relation', max: 40 }) || 'guardian',
      phone: V.str(b.guardian_phone, { field: 'Guardian phone', max: 40 }),
      email: V.email(b.guardian_email, { field: 'Guardian email' }),
      occupation: V.str(b.guardian_occupation, { field: 'Occupation', max: 120 }),
      address: V.str(b.guardian_address, { field: 'Guardian address', max: 255 }),
    } : null,
  };
}

// Inserts one admission inside transaction `t`. Returns ids and the password
// that was set (generated when none was given).
async function createStudent(t, a, { username, password }) {
  const hash = await bcrypt.hash(password, 11);
  const u = await t.exec(
    `INSERT INTO users (username, email, password_hash, full_name, phone, campus_id, status, must_change_password)
     VALUES (?,?,?,?,?,?, 'active', 1)`,
    [username, a.email, hash, a.full_name, a.phone, a.campus_id],
  );
  const role = await t.one("SELECT id FROM roles WHERE slug = 'student'");
  if (!role) throw ApiError.unprocessable('The student role is missing; run the seed');
  await t.exec('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?,?)', [u.insertId, role.id]);

  const s = await t.exec(
    `INSERT INTO students
      (user_id, admission_no, roll_no, registration_no, symbol_no, program_id, batch_id, section_id,
       current_term, admission_date, dob, gender, blood_group, nationality, religion,
       address_current, address_permanent, emergency_contact, previous_school, status, notes)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [u.insertId, a.admission_no, a.roll_no, a.registration_no, a.symbol_no, a.program_id, a.batch_id,
      a.section_id, a.current_term || 1, a.admission_date, a.dob, a.gender, a.blood_group, a.nationality,
      a.religion, a.address_current, a.address_permanent, a.emergency_contact, a.previous_school,
      a.status || 'active', a.notes],
  );

  if (a.guardian && a.guardian.full_name) {
    const g = await t.exec(
      'INSERT INTO guardians (full_name, relation, phone, email, occupation, address) VALUES (?,?,?,?,?,?)',
      [a.guardian.full_name, a.guardian.relation, a.guardian.phone, a.guardian.email, a.guardian.occupation, a.guardian.address],
    );
    await t.exec('INSERT INTO student_guardians (student_id, guardian_id, is_primary) VALUES (?,?,1)', [s.insertId, g.insertId]);
  }

  return { userId: u.insertId, studentId: s.insertId, username, password };
}

module.exports = { parseAdmission, createStudent, uniqueUsername, tempPassword };
