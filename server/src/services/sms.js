'use strict';
// SMS through a Nepali gateway (Sparrow SMS or Aakash SMS). Like email, sending
// is best effort and always logged, so a gateway outage never blocks the action
// that triggered the message.
const db = require('../config/db');
const settings = require('./settings');

// Nepali mobile numbers are 10 digits starting with 9; accept +977 / 977 /
// spaces / dashes on the way in and reject anything else rather than paying
// the gateway to fail.
function normalisePhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('977') && digits.length === 13) digits = digits.slice(3);
  return /^9\d{9}$/.test(digits) ? digits : null;
}

async function config() {
  return {
    enabled: await settings.getBool('sms.enabled', false),
    provider: await settings.get('sms.provider', 'sparrow'),
    sender: await settings.get('sms.sender_id', null),
    token: await settings.get('secret.sms.token', null),
  };
}

async function log(entry) {
  await db.exec(
    'INSERT INTO sms_log (to_phone, message, provider, template, status, error, provider_ref) VALUES (?,?,?,?,?,?,?)',
    [entry.to, entry.message.slice(0, 2000), entry.provider || null, entry.template || null,
      entry.status, entry.error ? String(entry.error).slice(0, 500) : null, entry.ref || null],
  ).catch((e) => console.error('[sms] could not write log', e.message));
}

async function sendVia(cfg, phone, message) {
  if (cfg.provider === 'aakash') {
    const body = new URLSearchParams({ auth_token: cfg.token, to: phone, text: message });
    const r = await fetch('https://sms.aakashsms.com/sms/v3/send', {
      method: 'POST', body, signal: AbortSignal.timeout(15000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.error) throw new Error(data.message || `Aakash SMS HTTP ${r.status}`);
    const first = Array.isArray(data.data && data.data.valid) ? data.data.valid[0] : null;
    return first && first.id ? String(first.id) : null;
  }

  // Sparrow SMS
  const body = new URLSearchParams({ token: cfg.token, from: cfg.sender || 'Demo', to: phone, text: message });
  const r = await fetch('https://api.sparrowsms.com/v2/sms/', {
    method: 'POST', body, signal: AbortSignal.timeout(15000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || Number(data.response_code) !== 200) {
    throw new Error(data.response || `Sparrow SMS HTTP ${r.status}`);
  }
  return data.message_id ? String(data.message_id) : null;
}

async function send(to, message, { template } = {}) {
  const cfg = await config();
  const phone = normalisePhone(to);

  if (!phone) {
    await log({ to: String(to || ''), message, template, status: 'skipped', error: 'Not a valid Nepali mobile number' });
    return { ok: false, reason: 'invalid_number' };
  }
  if (!cfg.enabled || !cfg.token) {
    await log({ to: phone, message, template, provider: cfg.provider, status: 'skipped', error: 'SMS is not configured' });
    return { ok: false, reason: 'sms_disabled' };
  }

  try {
    const ref = await sendVia(cfg, phone, message);
    await log({ to: phone, message, template, provider: cfg.provider, status: 'sent', ref });
    return { ok: true, ref };
  } catch (err) {
    await log({ to: phone, message, template, provider: cfg.provider, status: 'failed', error: err.message });
    return { ok: false, reason: err.message };
  }
}

// Sends to many numbers one after another. Sequential on purpose: the box has
// one core and gateways rate-limit bursts; callers do not await this.
async function sendMany(recipients, message, opts) {
  const seen = new Set();
  let sent = 0;
  for (const r of recipients) {
    const phone = normalisePhone(r);
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    const out = await send(phone, message, opts);
    if (out.ok) sent += 1;
  }
  return { attempted: seen.size, sent };
}

// Phones to reach for a student: their own and every linked guardian's.
async function studentContacts(studentId, { includeStudent = true } = {}) {
  const guardians = await guardianPhones(studentId);
  if (!includeStudent) return guardians;
  const own = await db.one(
    'SELECT u.phone FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?', [studentId],
  );
  return [own && own.phone, ...guardians].filter(Boolean);
}

async function guardianPhones(studentId) {
  const rows = await db.query(
    `SELECT g.phone FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
      WHERE sg.student_id = ? ORDER BY sg.is_primary DESC`,
    [studentId],
  );
  return rows.map((r) => r.phone).filter(Boolean);
}

module.exports = { send, sendMany, normalisePhone, config, studentContacts, guardianPhones };
