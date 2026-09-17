'use strict';
// Settings, audit trail, file serving and the cross-module reports.
const express = require('express');
const db = require('../config/db');
const env = require('../config/env');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V } = require('../utils/validate');
const mail = require('../services/mail');
const settings = require('../services/settings');
const sms = require('../services/sms');
const { makeUploader, relPath, IMAGE_TYPES } = require('../middleware/upload');

const router = express.Router();

// =========================================================================
// Settings
// =========================================================================

router.get('/settings', can('settings.view'), asyncHandler(async (req, res) => {
  const rows = await db.query('SELECT * FROM settings ORDER BY `group`, `key`');
  const out = {};
  const secrets = {};
  for (const r of rows) {
    // Credentials never leave the server; the screen only learns whether one is set.
    if (settings.isSecret(r.key)) {
      secrets[r.key] = r.value !== null && r.value !== '' && r.value !== '""';
      continue;
    }
    let value = r.value;
    if (typeof value === 'string') { try { value = JSON.parse(value); } catch (e) { /* keep raw */ } }
    (out[r.group] = out[r.group] || {})[r.key] = value;
  }
  out._secrets = secrets;
  res.json(out);
}));

router.put('/settings', can('settings.manage'), asyncHandler(async (req, res) => {
  const updates = req.body && typeof req.body === 'object' ? req.body : null;
  if (!updates || !Object.keys(updates).length) throw ApiError.unprocessable('Nothing to save');

  const changed = [];
  for (const [key, value] of Object.entries(updates)) {
    if (!/^[a-z0-9_.]{2,100}$/i.test(key)) throw ApiError.unprocessable(`Invalid setting name: ${key}`);
    // An empty secret field means "leave it as it is", so saving the page
    // without retyping every key does not wipe them. `null` clears one.
    if (settings.isSecret(key) && value === '') continue;
    await settings.set(key, value);
    changed.push(settings.isSecret(key) ? `${key} (secret)` : key);
  }
  await audit(req, 'settings.update', 'settings', null, { keys: changed });
  res.json({ ok: true, changed: changed.length });
}));

// Public-facing branding, needed by the sign-in page before anyone is signed
// in, so it is mounted outside the authenticated router in index.js.
router.get('/branding', asyncHandler(async (req, res) => {
  const rows = await db.query(
    "SELECT `key`, value FROM settings WHERE `key` IN ('institution.name','institution.short_name','institution.logo_url','institution.logo_url_light','institution.website','institution.address','institution.phone','institution.email')",
  );
  const out = {};
  for (const r of rows) {
    let v = r.value;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { /* keep raw */ } }
    out[r.key.replace('institution.', '')] = v;
  }
  res.json({
    name: out.name || env.institution.name,
    shortName: out.short_name || env.institution.shortName,
    logoUrl: out.logo_url || env.institution.logoUrl,
    // A second variant for light backgrounds; a white-on-dark logo disappears
    // on the light theme, so the app falls back to the name lockup without it.
    logoLightUrl: out.logo_url_light || null,
    website: out.website || null,
    address: out.address || null,
    phone: out.phone || null,
    email: out.email || null,
    appName: env.appName,
  });
}));

router.post('/settings/test-mail', can('settings.manage'), asyncHandler(async (req, res) => {
  const to = V.email(req.body.to, { field: 'Address', required: true });
  const check = await mail.verify();
  if (!check.ok) {
    // 4xx, not 5xx: the operator can fix this from the settings screen, and a
    // 500 would be swallowed into a useless "try again".
    throw ApiError.unprocessable(`SMTP is not reachable: ${check.reason}`);
  }
  const result = await mail.send({
    to,
    subject: 'Test message from Astra College OS',
    title: 'Mail is working',
    template: 'test',
    html: '<p>If you are reading this, outgoing mail from the portal is configured correctly.</p>',
  });
  if (!result.ok) throw ApiError.unprocessable(`Sending failed: ${result.reason}`);
  res.json({ ok: true, message: `Test email sent to ${to}` });
}));

router.post('/settings/test-sms', can('settings.manage'), asyncHandler(async (req, res) => {
  const to = V.str(req.body.to, { field: 'Phone number', required: true, max: 20 });
  if (!sms.normalisePhone(to)) throw ApiError.unprocessable('Enter a 10-digit Nepali mobile number, e.g. 98XXXXXXXX');
  const cfg = await sms.config();
  if (!cfg.enabled || !cfg.token) throw ApiError.unprocessable('Turn SMS on and save a provider token first');
  const name = await settings.get('institution.name', 'Astra College');
  const result = await sms.send(to, `${name}: test message from the college portal. SMS is working.`, { template: 'test' });
  if (!result.ok) throw ApiError.unprocessable(`The SMS gateway rejected the message: ${result.reason}`);
  res.json({ ok: true, message: `Test SMS sent to ${sms.normalisePhone(to)}` });
}));

router.get('/settings/sms-log', can('settings.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const rows = await db.query(`SELECT * FROM sms_log ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`);
  const count = await db.one('SELECT COUNT(*) AS total FROM sms_log');
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/settings/ai-usage', can('settings.view'), asyncHandler(async (req, res) => {
  const [byDay, byFeature] = await Promise.all([
    db.query(`SELECT DATE(created_at) AS day, COUNT(*) AS requests,
                     COALESCE(SUM(input_tokens),0) AS input_tokens, COALESCE(SUM(output_tokens),0) AS output_tokens,
                     SUM(status <> 'ok') AS failed
                FROM ai_usage WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
               GROUP BY DATE(created_at) ORDER BY day DESC`),
    db.query(`SELECT feature, COUNT(*) AS requests, COALESCE(SUM(output_tokens),0) AS output_tokens
                FROM ai_usage WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
               GROUP BY feature ORDER BY requests DESC`),
  ]);
  res.json({ byDay, byFeature });
}));

router.get('/settings/mail-log', can('settings.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const rows = await db.query(
    `SELECT * FROM email_log ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`,
  );
  const count = await db.one('SELECT COUNT(*) AS total FROM email_log');
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

// =========================================================================
// Audit log
// =========================================================================

router.get('/audit', can('audit.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req, 50);
  const where = [];
  const params = [];
  if (req.query.user_id) { where.push('a.user_id = ?'); params.push(req.query.user_id); }
  if (req.query.action) { where.push('a.action LIKE ?'); params.push(`${req.query.action}%`); }
  if (req.query.entity) { where.push('a.entity = ?'); params.push(req.query.entity); }
  if (req.query.from) { where.push('a.created_at >= ?'); params.push(`${V.date(req.query.from, { field: 'From' })} 00:00:00`); }
  if (req.query.to) { where.push('a.created_at <= ?'); params.push(`${V.date(req.query.to, { field: 'To' })} 23:59:59`); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT a.*, u.username FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ${whereSql} ORDER BY a.id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM audit_logs a${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

// =========================================================================
// Reports
// =========================================================================

router.get('/reports/overview', can('reports.view'), asyncHandler(async (req, res) => {
  const from = req.query.from ? V.date(req.query.from, { field: 'From' }) : null;
  const to = req.query.to ? V.date(req.query.to, { field: 'To' }) : null;
  const range = from && to ? ' AND spent_on BETWEEN ? AND ?' : '';
  const rangeParams = from && to ? [from, to] : [];

  const [enrolment, feeCollection, expenses, attendance, results] = await Promise.all([
    db.query(
      `SELECT p.name AS program_name, b.name AS batch_name, COUNT(s.id) AS students,
              SUM(s.gender = 'male') AS male, SUM(s.gender = 'female') AS female
         FROM students s
         LEFT JOIN programs p ON p.id = s.program_id
         LEFT JOIN batches b ON b.id = s.batch_id
        WHERE s.status = 'active'
        GROUP BY p.id, b.id, p.name, b.name ORDER BY p.name, b.name`,
    ),
    db.query(
      `SELECT DATE_FORMAT(paid_at, '%Y-%m') AS month, method,
              COUNT(*) AS payments, COALESCE(SUM(amount),0) AS amount
         FROM payments WHERE status = 'confirmed'
           AND paid_at >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
        GROUP BY month, method ORDER BY month`,
    ),
    db.query(
      `SELECT ec.name AS category, COALESCE(SUM(e.amount),0) AS amount, COUNT(*) AS entries
         FROM expenses e LEFT JOIN expense_categories ec ON ec.id = e.category_id
        WHERE 1 = 1${range} GROUP BY ec.id, ec.name ORDER BY amount DESC`, rangeParams,
    ),
    db.query(
      `SELECT c.code, c.title, COUNT(ar.id) AS marked,
              ROUND(100 * SUM(ar.status IN ('present','late')) / NULLIF(COUNT(ar.id),0), 1) AS percent
         FROM attendance_records ar
         JOIN attendance_sessions s ON s.id = ar.session_id
         JOIN course_offerings co ON co.id = s.offering_id
         JOIN courses c ON c.id = co.course_id
        GROUP BY c.id, c.code, c.title HAVING marked > 0 ORDER BY percent ASC LIMIT 20`,
    ),
    db.query(
      `SELECT t.name AS term_name, COUNT(tr.id) AS students,
              ROUND(AVG(tr.gpa), 2) AS avg_gpa,
              SUM(tr.gpa >= 3.6) AS distinction
         FROM term_results tr JOIN terms t ON t.id = tr.term_id
        WHERE tr.status = 'published' GROUP BY t.id, t.name ORDER BY t.start_date DESC LIMIT 8`,
    ),
  ]);

  res.json({ enrolment, feeCollection, expenses, attendance, results });
}));

// Defaulters: who owes money, worst first. The single most-asked-for report.
router.get('/reports/fee-defaulters', can('reports.view', 'invoices.view'), asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT s.id AS student_id, s.admission_no, s.roll_no, u.full_name, u.email, u.phone,
            p.name AS program_name, sec.name AS section_name,
            COALESCE(SUM(i.balance),0) AS outstanding,
            MIN(i.due_date) AS oldest_due,
            COUNT(i.id) AS unpaid_invoices
       FROM invoices i
       JOIN students s ON s.id = i.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id
       LEFT JOIN sections sec ON sec.id = s.section_id
      WHERE i.status IN ('unpaid','partial','overdue') AND i.balance > 0
      GROUP BY s.id, s.admission_no, s.roll_no, u.full_name, u.email, u.phone, p.name, sec.name
      ORDER BY outstanding DESC LIMIT 500`,
  );
  const total = rows.reduce((a, r) => a + Number(r.outstanding), 0);
  res.json({ data: rows, totalOutstanding: Math.round(total * 100) / 100 });
}));

// Students below the attendance threshold across every class they take.
router.get('/reports/attendance-shortfall', can('reports.view', 'attendance.report'), asyncHandler(async (req, res) => {
  const threshold = Number(req.query.threshold || 75);
  const rows = await db.query(
    `SELECT s.id AS student_id, s.admission_no, s.roll_no, u.full_name, u.email,
            p.name AS program_name, sec.name AS section_name,
            COUNT(ar.id) AS total,
            SUM(ar.status IN ('present','late')) AS attended,
            SUM(ar.status = 'excused') AS excused
       FROM students s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id
       LEFT JOIN sections sec ON sec.id = s.section_id
       JOIN attendance_records ar ON ar.student_id = s.id
      WHERE s.status = 'active'
      GROUP BY s.id, s.admission_no, s.roll_no, u.full_name, u.email, p.name, sec.name
      HAVING total > 0`,
  );
  const data = rows
    .map((r) => {
      const counted = Number(r.total) - Number(r.excused);
      const percent = counted > 0 ? Math.round((Number(r.attended) / counted) * 1000) / 10 : null;
      return { ...r, percent };
    })
    .filter((r) => r.percent !== null && r.percent < threshold)
    .sort((a, b) => a.percent - b.percent);
  res.json({ threshold, data });
}));

// The college's own logo, used on every printed document and ID card. Stored
// as a file rather than a URL because pdfkit has to read the bytes, and a
// remote logo would make a printout depend on someone else's server.
const logoUpload = makeUploader('branding', { allow: IMAGE_TYPES, maxMb: 3 });

router.post('/settings/logo', can('settings.manage'), logoUpload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.unprocessable('Choose an image file');
  const rel = relPath(req.file);
  await settings.set('institution.logo_file', rel);
  await audit(req, 'settings.logo', 'settings', null, { path: rel });
  res.json({ ok: true, logo_file: rel });
}));

router.delete('/settings/logo', can('settings.manage'), asyncHandler(async (req, res) => {
  await settings.set('institution.logo_file', null);
  await audit(req, 'settings.logo_removed', 'settings', null, {});
  res.json({ ok: true });
}));

// =========================================================================
// Demo requests from the public product page (platform operator only)
// =========================================================================

const superOnly = (req, res, next) => (req.isSuper ? next() : next(ApiError.forbidden()));

router.get('/demo-requests', superOnly, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req, 25);
  const status = req.query.status ? V.enum_(req.query.status, ['new', 'contacted', 'closed'], { field: 'Status' }) : null;
  const whereSql = status ? ' WHERE status = ?' : '';
  const params = status ? [status] : [];
  const rows = await db.query(
    `SELECT id, full_name, email, phone, institution, role_title, student_count, message, status, created_at
       FROM demo_requests${whereSql} ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM demo_requests${whereSql}`, params);
  const fresh = await db.one("SELECT COUNT(*) AS n FROM demo_requests WHERE status = 'new'");
  res.json({ data: rows, page, limit, total: Number(count.total), newCount: Number(fresh.n) });
}));

router.patch('/demo-requests/:id', superOnly, asyncHandler(async (req, res) => {
  const status = V.enum_(req.body.status, ['new', 'contacted', 'closed'], { field: 'Status', required: true });
  const r = await db.exec('UPDATE demo_requests SET status = ? WHERE id = ?', [status, req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Demo request not found');
  await audit(req, 'demo_request.status', 'demo_request', req.params.id, { status });
  res.json({ ok: true });
}));

module.exports = router;
