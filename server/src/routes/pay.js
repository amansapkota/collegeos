'use strict';
// Online fee payment. Two routers: `publicRouter` receives the gateways'
// browser redirects (no session header can ride along on those), `router`
// is the signed-in API for starting and reconciling attempts.
const express = require('express');
const db = require('../config/db');
const gateways = require('../services/gateways');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V } = require('../utils/validate');
const { resolveStudent } = require('../utils/scope');

const router = express.Router();
const publicRouter = express.Router();

const back = (invoiceId, outcome) => `/finance/invoices/${invoiceId}?payment=${outcome}`;

// --- Signed-in API ---------------------------------------------------------

router.get('/config', asyncHandler(async (req, res) => {
  res.json(await gateways.publicConfig());
}));

router.post('/initiate', can('invoices.view'), asyncHandler(async (req, res) => {
  const invoiceId = V.int(req.body.invoice_id, { field: 'Invoice', required: true });
  const gateway = V.enum_(req.body.gateway, ['esewa', 'khalti'], { field: 'Gateway', required: true });

  const invoice = await db.one('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  if (!invoice) throw ApiError.notFound('Invoice not found');

  // Students and guardians may only pay their own (or their child's) bills;
  // staff with invoice access can start a payment on anyone's behalf.
  const isOwnerRole = req.roles.includes('student') || req.roles.includes('guardian');
  const student = isOwnerRole
    ? await resolveStudent(req, invoice.student_id)
    : await db.one('SELECT * FROM students WHERE id = ?', [invoice.student_id]);

  if (['paid', 'cancelled', 'draft'].includes(invoice.status)) {
    throw ApiError.unprocessable(`This invoice is ${invoice.status} and cannot be paid`);
  }
  const balance = Number(invoice.balance);
  const amount = V.num(req.body.amount, { field: 'Amount', min: 1 }) ?? balance;
  if (amount > balance + 0.009) {
    throw ApiError.unprocessable(`You can pay at most the outstanding balance of NPR ${balance}`);
  }
  if (amount < 10) throw ApiError.unprocessable('The minimum online payment is NPR 10');

  const started = await gateways.initiate({ req, invoice, student, gateway, amount });
  await audit(req, 'payment.online_initiated', 'invoice', invoice.id, { gateway, amount, intentId: started.intentId });
  res.status(201).json(started);
}));

router.get('/intents', can('payments.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  if (req.query.status) { where.push('pi.status = ?'); params.push(req.query.status); }
  if (req.query.gateway) { where.push('pi.gateway = ?'); params.push(req.query.gateway); }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `FROM payment_intents pi
    JOIN invoices i ON i.id = pi.invoice_id
    JOIN students s ON s.id = pi.student_id
    JOIN users u ON u.id = s.user_id
    LEFT JOIN payments p ON p.id = pi.payment_id`;
  const rows = await db.query(
    `SELECT pi.id, pi.transaction_uuid, pi.gateway, pi.amount, pi.status, pi.gateway_ref, pi.created_at,
            pi.completed_at, pi.invoice_id, i.invoice_no, u.full_name AS student_name, p.receipt_no
       ${from}${whereSql} ORDER BY pi.id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

// Reconciles an attempt whose redirect never came back (closed tab, dropped
// connection) by asking the gateway directly.
router.post('/intents/:id/verify', can('payments.manage', 'invoices.view'), asyncHandler(async (req, res) => {
  const intent = await db.one('SELECT * FROM payment_intents WHERE id = ?', [req.params.id]);
  if (!intent) throw ApiError.notFound('Payment attempt not found');
  if (!req.isSuper && !req.permissions.includes('payments.manage')) {
    await resolveStudent(req, intent.student_id);
  }
  const result = await gateways.verify(intent);
  await audit(req, 'payment.online_verified', 'payment_intent', intent.id, { status: result.status });
  res.json({ status: result.status, receipt_no: result.receiptNo || null, already: !!result.already });
}));

// --- Gateway redirects (public) ---------------------------------------------

publicRouter.get('/esewa/return', asyncHandler(async (req, res) => {
  const decoded = await gateways.decodeEsewaReturn(req.query.data);
  if (!decoded.ok) {
    console.warn('[pay] rejected eSewa return:', decoded.reason);
    return res.redirect('/finance/invoices?payment=invalid');
  }
  const intent = await db.one('SELECT * FROM payment_intents WHERE transaction_uuid = ? AND gateway = ?',
    [decoded.data.transaction_uuid, 'esewa']);
  if (!intent) return res.redirect('/finance/invoices?payment=invalid');

  const result = await gateways.verify(intent).catch((err) => {
    console.error('[pay] eSewa verification failed', err.message);
    return { status: 'pending' };
  });
  return res.redirect(back(intent.invoice_id, result.status === 'completed' ? 'success' : 'pending'));
}));

publicRouter.get('/esewa/failure', asyncHandler(async (req, res) => {
  const uuid = String(req.query.uuid || '');
  const intent = uuid ? await db.one('SELECT * FROM payment_intents WHERE transaction_uuid = ?', [uuid]) : null;
  if (!intent) return res.redirect('/finance/invoices?payment=cancelled');
  // Still ask eSewa: a user can land on the failure URL after actually paying.
  const result = await gateways.verify(intent).catch(() => ({ status: 'unknown' }));
  if (result.status !== 'completed') {
    await db.exec("UPDATE payment_intents SET status = 'cancelled' WHERE id = ? AND status = 'initiated'", [intent.id]);
  }
  return res.redirect(back(intent.invoice_id, result.status === 'completed' ? 'success' : 'cancelled'));
}));

publicRouter.get('/khalti/return', asyncHandler(async (req, res) => {
  const pidx = String(req.query.pidx || '');
  const orderId = String(req.query.purchase_order_id || '');
  const intent = await db.one(
    "SELECT * FROM payment_intents WHERE gateway = 'khalti' AND gateway_ref = ? AND transaction_uuid = ?",
    [pidx, orderId],
  );
  if (!intent) return res.redirect('/finance/invoices?payment=invalid');
  const result = await gateways.verify(intent).catch((err) => {
    console.error('[pay] Khalti verification failed', err.message);
    return { status: 'pending' };
  });
  const outcome = result.status === 'completed' ? 'success'
    : ['user canceled', 'expired'].includes(result.status) ? 'cancelled' : 'pending';
  return res.redirect(back(intent.invoice_id, outcome));
}));

module.exports = { router, publicRouter };
