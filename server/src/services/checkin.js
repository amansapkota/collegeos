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

// Which kind of register this college keeps.
async function mode() {
  const value = await settings.get('attendance.mode', 'subject');
  return value === 'daily' ? 'daily' : 'subject';
}

// A tap in day mode: one register per section per day. No timetable is
// consulted, which is the point - the student is simply here today.
async function dailyTap(card, base, now) {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const student = await db.one('SELECT section_id FROM students WHERE id = ?', [card.student_id]);
  if (!student || !student.section_id) {
    await log({ ...base, result: 'no_session' });
    return {
      ok: false,
      result: 'no_session',
      message: 'This student is not in a section yet, so there is no daily register to mark.',
      student: holder(card),
    };
  }

  const dayStart = String(await settings.get('attendance.day_start', '10:00'));
  const lateAfter = Number(await settings.get('attendance.checkin_late_minutes', 10));
  const minutes = now.getHours() * 60 + now.getMinutes();
  const status = minutes > toMinutes(dayStart) + lateAfter ? 'late' : 'present';

  const outcome = await db.tx(async (t) => {
    let session = await t.one(
      "SELECT * FROM attendance_sessions WHERE section_id = ? AND session_date = ? AND kind = 'daily'",
      [student.section_id, date],
    );
    if (!session) {
      const created = await t.exec(
        `INSERT INTO attendance_sessions (section_id, kind, session_date, status)
         VALUES (?, 'daily', ?, 'open')`,
        [student.section_id, date],
      );
      session = { id: created.insertId };
    }
    const existing = await t.one(
      'SELECT * FROM attendance_records WHERE session_id = ? AND student_id = ?',
      [session.id, card.student_id],
    );
    if (existing && (existing.status === 'present' || existing.status === 'late')) {
      return { sessionId: session.id, duplicate: true, status: existing.status };
    }
    if (existing) {
      await t.exec('UPDATE attendance_records SET status = ?, remarks = ? WHERE id = ?',
        [status, 'Checked in by card', existing.id]);
    } else {
      await t.exec('INSERT INTO attendance_records (session_id, student_id, status, remarks) VALUES (?,?,?,?)',
        [session.id, card.student_id, status, 'Checked in by card']);
    }
    return { sessionId: session.id, duplicate: false, status };
  });

  await db.exec('UPDATE id_cards SET last_used_at = NOW() WHERE id = ?', [card.id]).catch(() => {});
  await log({ ...base, session_id: outcome.sessionId, result: outcome.duplicate ? 'duplicate' : outcome.status });

  return {
    ok: true,
    result: outcome.duplicate ? 'duplicate' : outcome.status,
    message: outcome.duplicate
      ? `Already marked ${outcome.status} today.`
      : outcome.status === 'late' ? 'Marked late for today.' : 'Marked present for today.',
    student: holder(card),
    session: { kind: 'daily', date },
  };
}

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
       (card_id, student_id, staff_id, device_id, scanned_by, offering_id, session_id, result, source, ip)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [row.card_id || null, row.student_id || null, row.staff_id || null, row.device_id || null,
      row.scanned_by || null, row.offering_id || null, row.session_id || null,
      row.result, row.source || 'kiosk', row.ip || null],
  ).catch((err) => console.error('[checkin] log failed', err.message));
}

// The person on the card, in the shape the kiosk and the log expect.
function holder(card) {
  return {
    id: card.student_id || card.staff_id,
    type: card.holder_type,
    name: card.full_name,
    admission_no: card.holder_ref,
    program: card.holder_type === 'staff' ? card.designation : card.program_name,
    section: card.holder_type === 'staff' ? card.department_name : card.section_name,
    photo: card.avatar_path || null,
  };
}

// A staff card at a reader is a working-day clock: the first tap is the
// arrival, a later one is the departure. Taps in between change nothing, so
// walking past the door twice cannot shorten someone's day.
async function staffTap(card, base, now) {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:00`;
  const minGapMinutes = 5;

  const outcome = await db.tx(async (t) => {
    const row = await t.one(
      'SELECT * FROM staff_attendance WHERE staff_id = ? AND work_date = ?', [card.staff_id, date],
    );
    if (!row) {
      await t.exec(
        `INSERT INTO staff_attendance (staff_id, work_date, check_in, status, remarks)
         VALUES (?,?,?, 'present', 'Checked in by card')`,
        [card.staff_id, date, time],
      );
      return { result: 'checked_in', at: time };
    }
    if (!row.check_in) {
      await t.exec('UPDATE staff_attendance SET check_in = ?, remarks = ? WHERE id = ?',
        [time, 'Checked in by card', row.id]);
      return { result: 'checked_in', at: time };
    }
    // Too soon after arriving to be a real departure.
    const inMinutes = toMinutes(row.check_in);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    if (nowMinutes - inMinutes < minGapMinutes) {
      return { result: 'duplicate', at: String(row.check_in).slice(0, 5) };
    }
    await t.exec('UPDATE staff_attendance SET check_out = ? WHERE id = ?', [time, row.id]);
    return { result: 'checked_out', at: time, since: String(row.check_in).slice(0, 5) };
  });

  await db.exec('UPDATE id_cards SET last_used_at = NOW() WHERE id = ?', [card.id]).catch(() => {});
  await log({ ...base, result: outcome.result });

  const hhmmNow = String(outcome.at).slice(0, 5);
  return {
    ok: true,
    result: outcome.result,
    message: outcome.result === 'checked_in'
      ? `Checked in at ${hhmmNow}.`
      : outcome.result === 'checked_out'
        ? `Checked out at ${hhmmNow}${outcome.since ? ` — in since ${outcome.since}` : ''}.`
        : `Already checked in at ${hhmmNow}.`,
    student: holder(card),
    session: null,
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
      student: holder(card),
    };
  }
  if (card.valid_until && new Date(card.valid_until) < new Date(now.toDateString())) {
    await log({ ...base, result: 'inactive_card' });
    return { ok: false, result: 'inactive_card', message: 'This card has expired.', student: holder(card) };
  }
  if (card.holder_type === 'staff') {
    base.staff_id = card.staff_id;
    // A staff card in a class register is a mis-scan, not a clock-in: say so
    // rather than quietly starting someone's working day.
    if (offeringId) {
      await log({ ...base, offering_id: offeringId, result: 'not_enrolled' });
      return {
        ok: false,
        result: 'not_enrolled',
        message: 'That is a staff card. Staff check in at a door device, not into a class register.',
        student: holder(card),
      };
    }
    if (card.staff_status !== 'active' && card.staff_status !== 'on_leave') {
      await log({ ...base, result: 'not_enrolled' });
      return { ok: false, result: 'not_enrolled', message: 'This staff member is no longer active.', student: holder(card) };
    }
    return staffTap(card, base, now);
  }

  if (card.student_status !== 'active') {
    await log({ ...base, result: 'not_enrolled' });
    return { ok: false, result: 'not_enrolled', message: 'This student is not currently active.', student: holder(card) };
  }

  // A college that marks once a day does not want a timetable lookup.
  if (!offeringId && await mode() === 'daily') return dailyTap(card, base, now);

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
      return { ok: false, result: 'not_enrolled', message: 'This student is not on this class list.', student: holder(card) };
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
      student: holder(card),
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
    student: holder(card),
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

module.exports = { tap, currentSlots, windows, mode };
