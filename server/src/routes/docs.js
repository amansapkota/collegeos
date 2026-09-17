'use strict';
// Downloadable PDFs. Mounted under /api/files/doc so the same path-scoped
// cookie that lets <img> tags load uploads also lets a plain link open a PDF;
// the full permission and ownership checks then run exactly as on the API.
const express = require('express');
const db = require('../config/db');
const pdf = require('../services/pdf');
const { requireViewer } = require('./files');
const { loadAccess } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../utils/http');
const { resolveStudent } = require('../utils/scope');
const cards = require('../services/cards');
const template = require('../services/cardTemplate');
const settings = require('../services/settings');

const router = express.Router();

// Turns the cookie's user id into the same req.user / roles / permissions the
// bearer-token middleware provides.
const loadViewer = asyncHandler(async (req, res, next) => {
  const user = await db.one(
    'SELECT id, username, email, full_name, phone, status FROM users WHERE id = ?', [req.viewerId],
  );
  if (!user || user.status !== 'active') throw ApiError.unauthorized('Sign in to view this document');
  const { roles, permissions } = await loadAccess(user.id);
  req.user = user;
  req.roles = roles;
  req.permissions = permissions;
  req.isSuper = roles.includes('super_admin');
  next();
});

router.use(requireViewer, loadViewer);

const has = (req, perm) => req.isSuper || req.permissions.includes(perm);
const isOwnerRole = (req) => req.roles.includes('student') || req.roles.includes('guardian');

router.get('/invoice/:id.pdf', asyncHandler(async (req, res) => {
  if (!has(req, 'invoices.view')) throw ApiError.forbidden();
  const inv = await db.one(
    `SELECT i.*, u.full_name AS student_name, s.admission_no, p.name AS program_name, t.name AS term_name
       FROM invoices i JOIN students s ON s.id = i.student_id JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id LEFT JOIN terms t ON t.id = i.term_id
      WHERE i.id = ?`, [req.params.id],
  );
  if (!inv) throw ApiError.notFound('Invoice not found');
  if (isOwnerRole(req)) await resolveStudent(req, inv.student_id);

  inv.items = await db.query('SELECT * FROM invoice_items WHERE invoice_id = ?', [inv.id]);
  inv.payments = await db.query('SELECT * FROM payments WHERE invoice_id = ? ORDER BY paid_at', [inv.id]);
  await pdf.invoice(res, inv);
}));

router.get('/receipt/:id.pdf', asyncHandler(async (req, res) => {
  if (!has(req, 'payments.view')) throw ApiError.forbidden();
  const p = await db.one(
    `SELECT pay.*, u.full_name AS student_name, s.admission_no, pr.name AS program_name,
            i.invoice_no, i.balance AS invoice_balance, ru.full_name AS received_by_name
       FROM payments pay JOIN students s ON s.id = pay.student_id JOIN users u ON u.id = s.user_id
       LEFT JOIN programs pr ON pr.id = s.program_id
       LEFT JOIN invoices i ON i.id = pay.invoice_id
       LEFT JOIN users ru ON ru.id = pay.received_by
      WHERE pay.id = ?`, [req.params.id],
  );
  if (!p) throw ApiError.notFound('Payment not found');
  if (isOwnerRole(req)) await resolveStudent(req, p.student_id);
  await pdf.receipt(res, p);
}));

router.get('/transcript/:studentId.pdf', asyncHandler(async (req, res) => {
  if (!has(req, 'results.view')) throw ApiError.forbidden();
  const student = await resolveStudent(req, req.params.studentId);
  // Students and guardians get published results only; staff may print a
  // provisional copy that includes draft results, clearly marked as such.
  const publishedOnly = isOwnerRole(req);

  const profile = await db.one(
    `SELECT s.id, s.admission_no, s.registration_no, u.full_name, p.name AS program_name, b.name AS batch_name
       FROM students s JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id LEFT JOIN batches b ON b.id = s.batch_id
      WHERE s.id = ?`, [student.id],
  );
  const courses = await db.query(
    `SELECT r.*, c.code AS course_code, c.title AS course_title, t.name AS term_name
       FROM results r JOIN course_offerings co ON co.id = r.offering_id
       JOIN courses c ON c.id = co.course_id JOIN terms t ON t.id = r.term_id
      WHERE r.student_id = ?${publishedOnly ? " AND r.status = 'published'" : ''}
      ORDER BY t.start_date, c.code`, [student.id],
  );
  const terms = await db.query(
    `SELECT tr.*, t.name AS term_name FROM term_results tr JOIN terms t ON t.id = tr.term_id
      WHERE tr.student_id = ?${publishedOnly ? " AND tr.status = 'published'" : ''}
      ORDER BY t.start_date`, [student.id],
  );
  const official = courses.every((c) => c.status === 'published') && terms.every((t) => t.status === 'published');
  await pdf.transcript(res, {
    student: profile, courses, terms, cgpa: terms.length ? terms[terms.length - 1].cgpa : null,
  }, { official });
}));

router.get('/payslip/:id.pdf', asyncHandler(async (req, res) => {
  const p = await db.one(
    `SELECT ps.*, pp.name AS period_name, st.employee_id, st.designation, st.user_id,
            u.full_name, d.name AS department_name
       FROM payslips ps JOIN payroll_periods pp ON pp.id = ps.period_id
       JOIN staff st ON st.id = ps.staff_id JOIN users u ON u.id = st.user_id
       LEFT JOIN departments d ON d.id = st.department_id
      WHERE ps.id = ?`, [req.params.id],
  );
  if (!p) throw ApiError.notFound('Payslip not found');
  const own = p.user_id === req.user.id && p.status === 'paid';
  if (!own && !has(req, 'payroll.view')) throw ApiError.forbidden('You can only download your own payslips');
  await pdf.payslip(res, p);
}));

// Student ID card, ready for a card printer. A student (or their guardian) may
// print their own; staff need the card permission.
router.get('/idcard/:id.pdf', asyncHandler(async (req, res) => {
  const card = await cards.getById(req.params.id);
  if (!card) throw ApiError.notFound('Card not found');
  if (isOwnerRole(req)) await resolveStudent(req, card.student_id);
  else if (!has(req, 'idcards.view')) throw ApiError.forbidden();
  card.payload = cards.payloadFor(card.uid);
  await pdf.idCard(res, card, await template.load(settings));
}));

// A printable sheet of many cards, for issuing a whole section at once.
router.get('/idcards.pdf', asyncHandler(async (req, res) => {
  if (!has(req, 'idcards.manage')) throw ApiError.forbidden();
  const ids = String(req.query.ids || '').split(',').map((n) => Number(n)).filter(Boolean).slice(0, 200);
  const filters = [];
  const params = [];
  if (ids.length) { filters.push(`c.id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
  if (req.query.section_id) { filters.push('s.section_id = ?'); params.push(Number(req.query.section_id)); }
  if (req.query.program_id) { filters.push('s.program_id = ?'); params.push(Number(req.query.program_id)); }
  if (!filters.length) throw ApiError.badRequest('Choose the cards to print');

  const rows = await db.query(
    `${cards.CARD_SELECT} WHERE c.status = 'active' AND ${filters.join(' AND ')}
      ORDER BY full_name LIMIT 200`, params,
  );
  if (!rows.length) throw ApiError.notFound('No issued cards match that selection');
  for (const r of rows) r.payload = cards.payloadFor(r.uid);
  await pdf.idCardSheet(res, rows, await template.load(settings));
}));

module.exports = router;
