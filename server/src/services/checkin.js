'use strict';
const db = require('../config/db');
const cards = require('./cards');
const settings = require('./settings');

// Turns a card tap into an attendance record.
//
// The card's QR is printed, so it is not a secret: a tap is only accepted from
// a registered device or a signed-in teacher, it only counts for a class that
// is actually timetabled right now and that the student is enrolled in, and
// every attempt is written to attendance_checkins whether it succeeds or not.

const toMinutes = (t) => {
  const [h, m] = String(t).split(':');
  return Number(h) * 60 + Number(m);
};
const hhmm = (t) => String(t).slice(0, 5);

async function windows() {
  return {
    early: Number(await settings.get('attendance.checkin_early_minutes', 15)),
    late: Number(await settings.get('attendance.checkin_late_minutes', 10)),
    after: Number(await settings.get('attendance.checkin_after_minutes', 15)),
  };
}

// Classes this student could be tapping in for at this moment.
async function currentSlots(studentId, dayOfWeek) {
  return db.query(
    `SELECT ts.id AS slot_id, ts.start_time, ts.end_time, ts.room_id, ts.kind,
            o.id AS offering_id, c.code AS course_code, c.title AS course_title,
            r.name AS room_name
       FROM enrollments e
       JOIN course_offerings o ON o.id = e.offering_id
       JOIN terms t ON t.id = o.term_id AND t.is_current = 1
       JOIN courses c ON c.id = o.course_id
       JOIN timetable_slots ts ON ts.offering_id = o.id AND ts.day_of_week = ?
       LEFT JOIN rooms r ON r.id = ts.room_id
      WHERE e.student_id = ? AND e.status = 'enrolled'
        AND o.status IN ('running', 'planned')`,
    [dayOfWeek, studentId],
  );
}

async function log(row) {
  await db.exec(
    `INSERT INTO attendance_checkins
       (card_id, student_id, device_id, scanned_by, offering_id, session_id, result, source, ip)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [row.card_id || null, row.student_id || null, row.device_id || null, row.scanned_by || null,
      row.offering_id || null, row.session_id || null, row.result, row.source || 'kiosk', row.ip || null],
  ).catch((err) => console.error('[checkin] log failed', err.message));
}

function student(card) {
  return {
    id: card.student_id,
    name: card.full_name,
    admission_no: card.admission_no,
    program: card.program_name,
    section: card.section_name,
    photo: card.avatar_path || null,
  };
}

async function tap({ code, device = null, scannedBy = null, offeringId = null, source = 'kiosk', ip = null, now = new Date() }) {
  const base = { device_id: device ? device.id : null, scanned_by: scannedBy, source, ip };

  const card = await cards.resolve(code);
  if (!card) {
    await log({ ...base, result: 'unknown_card' });
    return { ok: false, result: 'unknown_card', message: 'This card is not recognised.' };
  }
  base.card_id = card.id;
  base.student_id = card.student_id;

  if (card.status !== 'active') {
    await log({ ...base, result: 'inactive_card' });
    return {
      ok: false,
      result: 'inactive_card',
      message: card.status === 'replaced'
        ? 'This card has been replaced. Please use the new one.'
        : `This card is marked ${card.status}.`,
      student: student(card),
    };
  }
  if (card.valid_until && new Date(card.valid_until) < new Date(now.toDateString())) {
    await log({ ...base, result: 'inactive_card' });
    return { ok: false, result: 'inactive_card', message: 'This card has expired.', student: student(card) };
  }
  if (card.student_status !== 'active') {
    await log({ ...base, result: 'not_enrolled' });
    return { ok: false, result: 'not_enrolled', message: 'This student is not currently active.', student: student(card) };
  }

  // Which class is this tap for?
  const w = await windows();
  const minutes = now.getHours() * 60 + now.getMinutes();
  let slot = null;

  if (offeringId) {
    // A teacher scanning into a class they chose: the class must be theirs to
    // take and the student must be on its roll, but the clock does not matter.
    const enrolled = await db.one(
      "SELECT 1 AS ok FROM enrollments WHERE student_id = ? AND offering_id = ? AND status = 'enrolled'",
      [card.student_id, offeringId],
    );
    if (!enrolled) {
      await log({ ...base, offering_id: offeringId, result: 'not_enrolled' });
      return { ok: false, result: 'not_enrolled', message: 'This student is not on this class list.', student: student(card) };
    }
    const info = await db.one(
      `SELECT o.id AS offering_id, c.code AS course_code, c.title AS course_title
         FROM course_offerings o JOIN courses c ON c.id = o.course_id WHERE o.id = ?`, [offeringId],
    );
    slot = { ...info, start_time: null, end_time: null };
  } else {
    const slots = await currentSlots(card.student_id, now.getDay());
    const live = slots.filter((s) => {
      const start = toMinutes(s.start_time);
      const end = toMinutes(s.end_time);
      return minutes >= start - w.early && minutes <= end + w.after;
    });
    // A device fixed to a room only opens the classes taught in that room.
    const scoped = device && device.room_id ? live.filter((s) => s.room_id === device.room_id) : live;
    const pool = scoped.length ? scoped : (device && device.room_id ? [] : live);
    pool.sort((a, b) => Math.abs(toMinutes(a.start_time) - minutes) - Math.abs(toMinutes(b.start_time) - minutes));
    slot = pool[0] || null;
  }

  if (!slot) {
    await log({ ...base, result: 'no_session' });
    return {
      ok: false,
      result: 'no_session',
      message: device && device.room_id
        ? 'No class for this student in this room right now.'
        : 'No class scheduled for this student right now.',
      student: student(card),
    };
  }

  const status = slot.start_time && minutes > toMinutes(slot.start_time) + w.late ? 'late' : 'present';
  const period = slot.start_time ? `${hhmm(slot.start_time)}-${hhmm(slot.end_time)}` : 'scan';
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const outcome = await db.tx(async (t) => {
    let session = await t.one(
      'SELECT * FROM attendance_sessions WHERE offering_id = ? AND session_date = ? AND period = ?',
      [slot.offering_id, date, period],
    );
    if (!session) {
      const res = await t.exec(
        `INSERT INTO attendance_sessions (offering_id, session_date, period, taken_by, status)
         VALUES (?,?,?,?, 'open')`,
        [slot.offering_id, date, period, scannedBy],
      );
      session = { id: res.insertId };
    }

    const existing = await t.one(
      'SELECT * FROM attendance_records WHERE session_id = ? AND student_id = ?',
      [session.id, card.student_id],
    );
    if (existing && (existing.status === 'present' || existing.status === 'late')) {
      return { sessionId: session.id, duplicate: true, status: existing.status };
    }
    if (existing) {
      // Someone marked them absent or excused earlier; the tap is evidence
      // they are here, so it wins and says why.
      await t.exec(
        'UPDATE attendance_records SET status = ?, remarks = ? WHERE id = ?',
        [status, `Checked in by card at ${hhmm(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)}`, existing.id],
      );
      return { sessionId: session.id, duplicate: false, status, corrected: existing.status };
    }
    await t.exec(
      'INSERT INTO attendance_records (session_id, student_id, status, remarks) VALUES (?,?,?,?)',
      [session.id, card.student_id, status, 'Checked in by card'],
    );
    return { sessionId: session.id, duplicate: false, status };
  });

  await db.exec('UPDATE id_cards SET last_used_at = NOW() WHERE id = ?', [card.id]).catch(() => {});
  await log({
    ...base,
    offering_id: slot.offering_id,
    session_id: outcome.sessionId,
    result: outcome.duplicate ? 'duplicate' : outcome.status,
  });

  return {
    ok: true,
    result: outcome.duplicate ? 'duplicate' : outcome.status,
    message: outcome.duplicate
      ? `Already marked ${outcome.status} for this class.`
      : outcome.status === 'late' ? 'Marked late.' : 'Marked present.',
    student: student(card),
    session: {
      offering_id: slot.offering_id,
      course_code: slot.course_code,
      course_title: slot.course_title,
      room: slot.room_name || null,
      period,
      date,
    },
  };
}

module.exports = { tap, currentSlots, windows };
