'use strict';
// Attendance anomaly detection. Deterministic rules, not a model: every flag
// names the register entries behind it, so a teacher can check it in seconds.
const express = require('express');
const db = require('../config/db');
const sms = require('../services/sms');
const mail = require('../services/mail');
const notify = require('../services/notify');
const settings = require('../services/settings');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler } = require('../utils/http');
const { V } = require('../utils/validate');

const router = express.Router();

const DAY = 86400000;

// Administrators see the whole college; anyone who teaches is limited to the
// classes they teach, even if a report permission would otherwise widen it.
const seesWholeCollege = (req) => req.isSuper
  || (req.permissions.includes('reports.view') && !req.roles.includes('faculty') && !req.roles.includes('hod'));

// Rules (per student, per class):
//  consecutive  - the last N registers taken were all absences
//  drop         - attendance in the last 14 days is far below the 45 days before
//  chronic      - overall attendance under the danger line with enough history
// And per class: individual sessions where most of the class was missing.
async function detect({ facultyId, minConsecutive = 3, dropPoints = 25, chronicBelow = 60 }) {
  const params = [];
  let scope = '';
  if (facultyId) { scope = ' AND co.faculty_id = ?'; params.push(facultyId); }

  const rows = await db.query(
    `SELECT ar.student_id, ar.status, ses.session_date, ses.offering_id,
            c.code, c.title, sec.name AS section_name, u.full_name, s.admission_no, s.roll_no
       FROM attendance_records ar
       JOIN attendance_sessions ses ON ses.id = ar.session_id
       JOIN course_offerings co ON co.id = ses.offering_id
       JOIN terms t ON t.id = co.term_id AND t.is_current = 1
       JOIN courses c ON c.id = co.course_id
       LEFT JOIN sections sec ON sec.id = co.section_id
       JOIN students s ON s.id = ar.student_id AND s.status = 'active'
       JOIN users u ON u.id = s.user_id
      WHERE ses.session_date >= DATE_SUB(CURDATE(), INTERVAL 120 DAY)${scope}
      ORDER BY ses.session_date ASC`,
    params,
  );

  const groups = new Map();
  const classSessions = new Map();
  for (const r of rows) {
    const key = `${r.student_id}:${r.offering_id}`;
    if (!groups.has(key)) groups.set(key, { meta: r, records: [] });
    groups.get(key).records.push(r);

    const sKey = `${r.offering_id}:${r.session_date}`;
    if (!classSessions.has(sKey)) classSessions.set(sKey, { meta: r, total: 0, absent: 0 });
    const cs = classSessions.get(sKey);
    cs.total += 1;
    if (r.status === 'absent') cs.absent += 1;
  }

  const now = Date.now();
  const pct = (list) => {
    const counted = list.filter((x) => x.status !== 'excused');
    if (!counted.length) return null;
    return Math.round((counted.filter((x) => x.status !== 'absent').length / counted.length) * 1000) / 10;
  };

  const flags = [];
  for (const { meta, records } of groups.values()) {
    const base = {
      student_id: meta.student_id,
      full_name: meta.full_name,
      admission_no: meta.admission_no,
      roll_no: meta.roll_no,
      offering_id: meta.offering_id,
      course: `${meta.code} ${meta.title}`,
      section_name: meta.section_name,
    };

    let streak = 0;
    for (let i = records.length - 1; i >= 0 && records[i].status === 'absent'; i -= 1) streak += 1;
    if (streak >= minConsecutive) {
      flags.push({
        ...base,
        type: 'consecutive',
        severity: streak >= minConsecutive + 2 ? 'high' : 'medium',
        detail: `Absent for the last ${streak} classes (since ${String(records[records.length - streak].session_date).slice(0, 10)})`,
        value: streak,
      });
    }

    const recent = records.filter((r) => now - new Date(r.session_date).getTime() <= 14 * DAY);
    const before = records.filter((r) => {
      const age = now - new Date(r.session_date).getTime();
      return age > 14 * DAY && age <= 59 * DAY;
    });
    const recentPct = pct(recent);
    const beforePct = pct(before);
    if (recent.length >= 4 && before.length >= 4 && recentPct !== null && beforePct !== null
        && beforePct - recentPct >= dropPoints) {
      flags.push({
        ...base,
        type: 'drop',
        severity: recentPct < 50 ? 'high' : 'medium',
        detail: `Attendance fell from ${beforePct}% to ${recentPct}% in the last two weeks`,
        value: Math.round((beforePct - recentPct) * 10) / 10,
      });
    }

    const overall = pct(records);
    if (records.length >= 5 && overall !== null && overall < chronicBelow) {
      flags.push({
        ...base,
        type: 'chronic',
        severity: overall < chronicBelow - 20 ? 'high' : 'medium',
        detail: `Only ${overall}% attendance across ${records.length} classes this term`,
        value: overall,
      });
    }
  }

  const classFlags = [];
  for (const { meta, total, absent } of classSessions.values()) {
    if (total >= 5 && absent / total >= 0.5) {
      classFlags.push({
        offering_id: meta.offering_id,
        course: `${meta.code} ${meta.title}`,
        section_name: meta.section_name,
        session_date: String(meta.session_date).slice(0, 10),
        absent,
        total,
        detail: `${absent} of ${total} students absent`,
      });
    }
  }

  const order = { high: 0, medium: 1 };
  flags.sort((a, b) => order[a.severity] - order[b.severity] || a.full_name.localeCompare(b.full_name));
  classFlags.sort((a, b) => b.session_date.localeCompare(a.session_date));
  return { flags, classFlags };
}

router.get('/attendance-anomalies', can('attendance.report'), asyncHandler(async (req, res) => {
  const result = await detect({
    facultyId: seesWholeCollege(req) ? null : req.user.id,
    minConsecutive: V.int(req.query.consecutive, { field: 'Consecutive', min: 2, max: 20 }) ?? 3,
    chronicBelow: V.num(req.query.below, { field: 'Threshold', min: 10, max: 95 }) ?? 60,
  });
  res.json(result);
}));

// Tells the guardians (and the student) about a flag, by the channels chosen.
router.post('/attendance-anomalies/notify', can('attendance.report'), asyncHandler(async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 200) : [];
  if (!items.length) throw ApiError.unprocessable('Choose at least one student to notify');
  const channels = Array.isArray(req.body.channels) ? req.body.channels : ['app'];
  const institution = await settings.get('institution.name', 'College');

  let notified = 0;
  for (const item of items) {
    const studentId = V.int(item.student_id, { field: 'Student', required: true });
    const detail = V.str(item.detail, { field: 'Detail', max: 200 }) || 'Attendance needs attention';
    const course = V.str(item.course, { field: 'Course', max: 200 }) || '';

    const student = await db.one(
      'SELECT s.id, s.user_id, u.full_name, u.email FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?',
      [studentId],
    );
    if (!student) continue;
    // A teacher may only raise alerts for students in classes they teach.
    if (!seesWholeCollege(req)) {
      const teaches = await db.one(
        `SELECT 1 AS x FROM enrollments e JOIN course_offerings co ON co.id = e.offering_id
          WHERE e.student_id = ? AND co.faculty_id = ? LIMIT 1`, [studentId, req.user.id],
      );
      if (!teaches) continue;
    }

    const text = `${institution}: ${student.full_name} - ${course}: ${detail}. Please contact the college if there is a reason.`;
    const guardians = await db.query(
      `SELECT g.user_id, g.email, g.phone FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
        WHERE sg.student_id = ?`, [studentId],
    );

    if (channels.includes('app')) {
      await notify.push([student.user_id, ...guardians.map((g) => g.user_id)], {
        kind: 'attendance', title: 'Attendance alert', body: `${course}: ${detail}`, link: '/attendance',
      });
    }
    if (channels.includes('sms')) {
      sms.sendMany(guardians.map((g) => g.phone), text, { template: 'attendance_alert' }).catch(() => {});
    }
    if (channels.includes('email')) {
      for (const g of guardians.filter((x) => x.email)) {
        mail.templates.notice({ to: g.email, title: `Attendance alert: ${student.full_name}`, body: text }).catch(() => {});
      }
    }
    notified += 1;
  }

  await audit(req, 'attendance.alerts_sent', 'attendance', null, { notified, channels });
  res.json({ ok: true, notified });
}));

module.exports = router;
module.exports.detect = detect;
