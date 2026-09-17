'use strict';
const db = require('../config/db');

let scaleCache = null;
let scaleLoadedAt = 0;

async function gradeScale() {
  if (scaleCache && Date.now() - scaleLoadedAt < 60000) return scaleCache;
  scaleCache = await db.query('SELECT * FROM grade_scales ORDER BY min_percent DESC');
  scaleLoadedAt = Date.now();
  return scaleCache;
}

function invalidateScale() { scaleCache = null; }

// Percent -> grade row. The scale is read descending, so the first band whose
// floor the mark clears is the right one; a mark below every band fails.
async function gradeFor(percent) {
  const scale = await gradeScale();
  if (percent == null) return null;
  const hit = scale.find((g) => Number(percent) >= Number(g.min_percent));
  return hit || scale[scale.length - 1] || null;
}

// Rebuilds `results` for one student in one offering from the marks actually
// entered. Internal and external are summed separately because most Nepali
// affiliations weight them apart, then scaled against the total maximum that
// was actually examined - not a hardcoded 100, which would under-report every
// student whenever one exam of the term has not been held yet.
async function computeResult(studentId, offeringId) {
  const rows = await db.query(
    `SELECT m.marks_obtained, m.is_absent, es.max_marks, et.counts_toward
       FROM marks m
       JOIN exam_schedules es ON es.id = m.exam_schedule_id
       JOIN exams e ON e.id = es.exam_id
       JOIN exam_types et ON et.id = e.exam_type_id
      WHERE m.student_id = ? AND es.offering_id = ?`,
    [studentId, offeringId],
  );

  const offering = await db.one(
    `SELECT co.id, co.term_id, c.credit_hours, c.pass_marks
       FROM course_offerings co JOIN courses c ON c.id = co.course_id
      WHERE co.id = ?`,
    [offeringId],
  );
  if (!offering) return null;

  let internal = 0;
  let external = 0;
  let maxTotal = 0;
  let any = false;
  for (const r of rows) {
    if (r.marks_obtained == null && !r.is_absent) continue;
    const got = r.is_absent ? 0 : Number(r.marks_obtained || 0);
    any = true;
    maxTotal += Number(r.max_marks || 0);
    if (r.counts_toward === 'external') external += got;
    else internal += got;
  }
  if (!any) return null;

  const total = internal + external;
  const percentage = maxTotal > 0 ? Math.round((total / maxTotal) * 10000) / 100 : null;
  const g = await gradeFor(percentage);
  const isPass = g ? (g.is_pass ? 1 : 0) : (total >= Number(offering.pass_marks || 40) ? 1 : 0);

  await db.exec(
    `INSERT INTO results
       (student_id, offering_id, term_id, internal_marks, external_marks, total_marks,
        percentage, grade, grade_point, credit_hours, is_pass)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       internal_marks = VALUES(internal_marks), external_marks = VALUES(external_marks),
       total_marks = VALUES(total_marks), percentage = VALUES(percentage),
       grade = VALUES(grade), grade_point = VALUES(grade_point),
       credit_hours = VALUES(credit_hours), is_pass = VALUES(is_pass)`,
    [studentId, offeringId, offering.term_id, internal, external, total, percentage,
      g ? g.grade : null, g ? g.grade_point : null, offering.credit_hours, isPass],
  );

  return { internal, external, total, percentage, grade: g ? g.grade : null };
}

// GPA is credit-weighted over the courses that carry a grade point. CGPA walks
// every term up to and including this one, so republishing an older term moves
// the cumulative figure for the terms that follow it too.
async function computeTermResult(studentId, termId) {
  const rows = await db.query(
    `SELECT grade_point, credit_hours, is_pass, percentage
       FROM results WHERE student_id = ? AND term_id = ? AND grade_point IS NOT NULL`,
    [studentId, termId],
  );
  if (!rows.length) return null;

  let points = 0;
  let credits = 0;
  let earned = 0;
  let pctSum = 0;
  for (const r of rows) {
    const cr = Number(r.credit_hours || 0);
    credits += cr;
    points += Number(r.grade_point) * cr;
    if (r.is_pass) earned += cr;
    pctSum += Number(r.percentage || 0);
  }
  const gpa = credits > 0 ? Math.round((points / credits) * 100) / 100 : null;
  const percentage = rows.length ? Math.round((pctSum / rows.length) * 100) / 100 : null;

  const cum = await db.one(
    `SELECT SUM(r.grade_point * r.credit_hours) AS pts, SUM(r.credit_hours) AS crs
       FROM results r JOIN terms t ON t.id = r.term_id
      WHERE r.student_id = ? AND r.grade_point IS NOT NULL
        AND t.end_date <= (SELECT end_date FROM terms WHERE id = ?)`,
    [studentId, termId],
  );
  const cgpa = cum && Number(cum.crs) > 0
    ? Math.round((Number(cum.pts) / Number(cum.crs)) * 100) / 100
    : gpa;

  await db.exec(
    `INSERT INTO term_results
       (student_id, term_id, credits_earned, credits_attempted, gpa, cgpa, percentage)
     VALUES (?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       credits_earned = VALUES(credits_earned), credits_attempted = VALUES(credits_attempted),
       gpa = VALUES(gpa), cgpa = VALUES(cgpa), percentage = VALUES(percentage)`,
    [studentId, termId, earned, credits, gpa, cgpa, percentage],
  );

  return { gpa, cgpa, credits, earned, percentage };
}

// Standard competition ranking: equal GPAs share a rank and the next rank
// skips past them, so two firsts are followed by a third.
async function rankTerm(termId) {
  const rows = await db.query(
    'SELECT id, gpa FROM term_results WHERE term_id = ? AND gpa IS NOT NULL ORDER BY gpa DESC',
    [termId],
  );
  let rank = 0;
  let seen = 0;
  let lastGpa = null;
  for (const r of rows) {
    seen += 1;
    if (lastGpa === null || Number(r.gpa) < Number(lastGpa)) {
      rank = seen;
      lastGpa = r.gpa;
    }
    await db.exec('UPDATE term_results SET rank_in_batch = ? WHERE id = ?', [rank, r.id]);
  }
  return rows.length;
}

module.exports = {
  gradeScale, gradeFor, computeResult, computeTermResult, rankTerm, invalidateScale,
};
