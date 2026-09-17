'use strict';
const crypto = require('crypto');
const db = require('../config/db');
const { nextNumber } = require('./ledger');

// Student ID cards. The QR carries a random uid, never the admission number:
// a printed card can be photographed, so the code has to be worthless without
// a registered device behind it, and revocable on its own.
const PREFIX = 'ACO';
const TOKEN = 'AC1'; // payload version, so a future card format is distinguishable

const newUid = () => crypto.randomBytes(16).toString('hex');
const payloadFor = (uid) => `${TOKEN}:${uid}`;

// Accepts what a scanner actually sends: our payload, a bare uid, or a URL
// whose last segment is the uid (some readers prepend a configured prefix).
function parsePayload(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const direct = s.match(/^AC1:([0-9a-f]{32})$/i);
  if (direct) return direct[1].toLowerCase();
  if (/^[0-9a-f]{32}$/i.test(s)) return s.toLowerCase();
  const tail = s.split(/[/?#=]/).pop();
  if (/^[0-9a-f]{32}$/i.test(tail)) return tail.toLowerCase();
  return null;
}

const CARD_SELECT = `
  SELECT c.*, s.admission_no, s.roll_no, s.program_id, s.section_id, s.batch_id,
         s.status AS student_status, u.id AS user_id, u.full_name, u.avatar_path,
         p.name AS program_name, p.code AS program_code,
         sec.name AS section_name, b.name AS batch_name
    FROM id_cards c
    JOIN students s ON s.id = c.student_id
    JOIN users u ON u.id = s.user_id
    LEFT JOIN programs p ON p.id = s.program_id
    LEFT JOIN sections sec ON sec.id = s.section_id
    LEFT JOIN batches b ON b.id = s.batch_id`;

async function getById(id) {
  return db.one(`${CARD_SELECT} WHERE c.id = ?`, [id]);
}

async function resolve(rawCode) {
  const uid = parsePayload(rawCode);
  if (uid) {
    const byUid = await db.one(`${CARD_SELECT} WHERE c.uid = ?`, [uid]);
    if (byUid) return byUid;
  }
  // Physical NFC/RFID cards report their own serial instead.
  const nfc = String(rawCode || '').trim().toUpperCase().replace(/[^0-9A-F]/g, '');
  if (nfc.length >= 8) {
    return db.one(`${CARD_SELECT} WHERE c.nfc_uid = ?`, [nfc]);
  }
  return null;
}

// Issuing again replaces the old card: the previous uid stops working the
// moment the new one is printed, which is the point of a reissue.
async function issue(studentId, { issuedBy = null, validUntil = null, reason = 'new' } = {}) {
  return db.tx(async (t) => {
    const student = await t.one('SELECT id FROM students WHERE id = ?', [studentId]);
    if (!student) return { error: 'Student not found' };

    const current = await t.one(
      "SELECT * FROM id_cards WHERE student_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1",
      [studentId],
    );
    if (current) {
      await t.exec(
        "UPDATE id_cards SET status = 'replaced', revoked_at = NOW() WHERE id = ?", [current.id],
      );
    }

    const serial = await nextNumber(t, 'id_cards', 'serial', PREFIX);
    const uid = newUid();
    const res = await t.exec(
      `INSERT INTO id_cards (student_id, serial, uid, issue_no, valid_until, issued_by)
       VALUES (?,?,?,?,?,?)`,
      [studentId, serial, uid, current ? Number(current.issue_no) + 1 : 1, validUntil, issuedBy],
    );
    return { id: res.insertId, serial, uid, replaced: current ? current.serial : null, reason };
  });
}

async function setStatus(cardId, status, { revoke = false } = {}) {
  const res = await db.exec(
    'UPDATE id_cards SET status = ?, revoked_at = ? WHERE id = ?',
    [status, revoke ? new Date() : null, cardId],
  );
  return res.affectedRows > 0;
}

async function setNfc(cardId, nfcUid) {
  const clean = nfcUid ? String(nfcUid).toUpperCase().replace(/[^0-9A-F]/g, '') : null;
  if (clean && clean.length < 8) return { error: 'That NFC serial looks too short' };
  const clash = clean ? await db.one('SELECT id FROM id_cards WHERE nfc_uid = ? AND id <> ?', [clean, cardId]) : null;
  if (clash) return { error: 'That NFC serial is already linked to another card' };
  await db.exec('UPDATE id_cards SET nfc_uid = ? WHERE id = ?', [clean, cardId]);
  return { ok: true, nfc_uid: clean };
}

module.exports = {
  issue, resolve, getById, setStatus, setNfc, payloadFor, parsePayload, CARD_SELECT,
};
