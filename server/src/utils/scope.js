'use strict';
// Shared authorisation checks that several modules need. Kept out of the route
// files so attendance, materials and marks do not have to import each other.
const db = require('../config/db');
const { ApiError } = require('./http');

// The caller may act on this offering as its teacher: either they own it, or
// they hold the wider manage permission.
async function assertCanTeach(req, offeringId) {
  const offering = await db.one('SELECT id, faculty_id, term_id FROM course_offerings WHERE id = ?', [offeringId]);
  if (!offering) throw ApiError.notFound('Class not found');
  if (req.isSuper || req.permissions.includes('offerings.manage')) return offering;
  if (offering.faculty_id !== req.user.id) {
    throw ApiError.forbidden('You are not the teacher for this class');
  }
  return offering;
}

// Students may only read things belonging to a class they are enrolled in.
// Everyone else passes straight through.
async function assertEnrolled(req, offeringId) {
  if (!req.roles.includes('student')) return null;
  const student = await db.one('SELECT id FROM students WHERE user_id = ?', [req.user.id]);
  if (!student) throw ApiError.forbidden('No student record is linked to your account');
  const hit = await db.one(
    "SELECT id FROM enrollments WHERE student_id = ? AND offering_id = ? AND status = 'enrolled'",
    [student.id, offeringId],
  );
  if (!hit) throw ApiError.forbidden('You are not enrolled in this class');
  return student;
}

// The student row for the caller, or the one they are allowed to look at.
async function resolveStudent(req, requestedId) {
  if (req.roles.includes('student')) {
    const own = await db.one('SELECT * FROM students WHERE user_id = ?', [req.user.id]);
    if (!own) throw ApiError.forbidden('No student record is linked to your account');
    if (requestedId && Number(requestedId) !== own.id) {
      throw ApiError.forbidden('You can only view your own record');
    }
    return own;
  }

  if (req.roles.includes('guardian')) {
    const guardian = await db.one('SELECT id FROM guardians WHERE user_id = ?', [req.user.id]);
    if (!guardian) throw ApiError.forbidden('No guardian record is linked to your account');
    const wards = await db.query(
      'SELECT student_id FROM student_guardians WHERE guardian_id = ?', [guardian.id],
    );
    const ids = wards.map((w) => w.student_id);
    if (!ids.length) throw ApiError.forbidden('No student is linked to your account yet');
    const wanted = requestedId ? Number(requestedId) : ids[0];
    if (!ids.includes(wanted)) throw ApiError.forbidden('You can only view your own child');
    return db.one('SELECT * FROM students WHERE id = ?', [wanted]);
  }

  if (!requestedId) throw ApiError.badRequest('A student must be given');
  const student = await db.one('SELECT * FROM students WHERE id = ?', [requestedId]);
  if (!student) throw ApiError.notFound('Student not found');
  return student;
}

module.exports = { assertCanTeach, assertEnrolled, resolveStudent };
