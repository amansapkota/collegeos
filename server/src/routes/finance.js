'use strict';
// Fees, invoices, payments and expenses. Invoice totals are always recomputed
// from the item rows and the payment rows, never trusted from the client, so
// the ledger cannot be talked into disagreeing with itself.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V, buildUpdate } = require('../utils/validate');
const { crudRouter } = require('./_crud');
const { resolveStudent } = require('../utils/scope');
const mail = require('../services/mail');
const notify = require('../services/notify');
const sms = require('../services/sms');

const router = express.Router();

const settings = require('../services/settings');
const { nextNumber, refreshInvoice } = require('../services/ledger');

const setting = (key, fallback) => settings.get(key, fallback);

// --- Reference tables ------------------------------------------------------

router.use('/fee-heads', crudRouter({
  table: 'fee_heads',
  entity: 'fee_head',
  viewPerm: 'fees.view',
  managePerm: 'fees.manage',
  searchable: ['fee_heads.name', 'fee_heads.code'],
  filters: { status: 'fee_heads.status' },
  orderBy: 'fee_heads.name ASC',
  parse: (b, req, isUpdate) => ({
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 120 }),
    code: V.str(b.code, { field: 'Code', max: 40 }),
    description: V.str(b.description, { field: 'Description', max: 255 }),
    is_recurring: V.bool(b.is_recurring, { field: 'Recurring' }),
    status: V.enum_(b.status, ['active', 'inactive'], { field: 'Status', fallback: undefined }),
  }),
}));

router.use('/expense-categories', crudRouter({
  table: 'expense_categories',
  entity: 'expense_category',
  viewPerm: 'expenses.view',
  managePerm: 'expenses.manage',
  orderBy: 'expense_categories.name ASC',
  parse: (b, req, isUpdate) => ({
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 120 }),
  }),
}));

router.use('/expenses', crudRouter({
  table: 'expenses',
  entity: 'expense',
  viewPerm: 'expenses.view',
  managePerm: 'expenses.manage',
  columns: 'expenses.*, ec.name AS category_name, u.full_name AS recorded_by_name',
  fromSql: `FROM expenses
            LEFT JOIN expense_categories ec ON ec.id = expenses.category_id
            LEFT JOIN users u ON u.id = expenses.recorded_by`,
  searchable: ['expenses.title', 'expenses.paid_to', 'expenses.voucher_no'],
  filters: { category_id: 'expenses.category_id' },
  orderBy: 'expenses.spent_on DESC, expenses.id DESC',
  parse: (b, req, isUpdate) => ({
    category_id: V.int(b.category_id, { field: 'Category' }),
    title: V.str(b.title, { field: 'Title', required: !isUpdate, max: 190 }),
    description: V.str(b.description, { field: 'Description' }),
    amount: V.num(b.amount, { field: 'Amount', required: !isUpdate, min: 0 }),
    spent_on: V.date(b.spent_on, { field: 'Date', required: !isUpdate }),
    paid_to: V.str(b.paid_to, { field: 'Paid to', max: 150 }),
    voucher_no: V.str(b.voucher_no, { field: 'Voucher number', max: 60 }),
    recorded_by: isUpdate ? undefined : req.user.id,
  }),
}));

// --- Fee structures --------------------------------------------------------

router.get('/structures', can('fees.view'), asyncHandler(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.program_id) { where.push('fs.program_id = ?'); params.push(req.query.program_id); }
  if (req.query.batch_id) { where.push('fs.batch_id = ?'); params.push(req.query.batch_id); }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';

  const rows = await db.query(
    `SELECT fs.*, p.name AS program_name, b.name AS batch_name
       FROM fee_structures fs
       LEFT JOIN programs p ON p.id = fs.program_id
       LEFT JOIN batches b ON b.id = fs.batch_id
       ${whereSql} ORDER BY fs.id DESC`, params,
  );
  const items = rows.length
    ? await db.query(
      `SELECT fsi.*, fh.name AS fee_head_name FROM fee_structure_items fsi
        JOIN fee_heads fh ON fh.id = fsi.fee_head_id
       WHERE fsi.fee_structure_id IN (${rows.map(() => '?').join(',')})`,
      rows.map((r) => r.id),
    ) : [];

  const byStructure = {};
  for (const it of items) (byStructure[it.fee_structure_id] = byStructure[it.fee_structure_id] || []).push(it);
  res.json(rows.map((r) => ({ ...r, items: byStructure[r.id] || [] })));
}));

router.post('/structures', can('fees.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) throw ApiError.unprocessable('Add at least one fee line');

  const id = await db.tx(async (t) => {
    const r = await t.exec(
      'INSERT INTO fee_structures (name, program_id, batch_id, term_number, total) VALUES (?,?,?,?,0)',
      [V.str(b.name, { field: 'Name', required: true, max: 150 }),
        V.int(b.program_id, { field: 'Programme' }),
        V.int(b.batch_id, { field: 'Batch' }),
        V.int(b.term_number, { field: 'Term', min: 1, max: 24 })],
    );
    let total = 0;
    for (const item of items) {
      const amount = V.num(item.amount, { field: 'Amount', required: true, min: 0 });
      await t.exec(
        'INSERT INTO fee_structure_items (fee_structure_id, fee_head_id, amount) VALUES (?,?,?)',
        [r.insertId, V.int(item.fee_head_id, { field: 'Fee head', required: true }), amount],
      );
      total += amount;
    }
    await t.exec('UPDATE fee_structures SET total = ? WHERE id = ?', [total, r.insertId]);
    return r.insertId;
  });

  await audit(req, 'fee_structure.create', 'fee_structure', id);
  res.status(201).json(await db.one('SELECT * FROM fee_structures WHERE id = ?', [id]));
}));

router.delete('/structures/:id', can('fees.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec('DELETE FROM fee_structures WHERE id = ?', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('Fee structure not found');
  res.json({ ok: true });
}));

// --- Invoices --------------------------------------------------------------

router.get('/invoices', can('invoices.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  // A student or guardian only ever sees their own bills.
  if (req.roles.includes('student') || req.roles.includes('guardian')) {
    const student = await resolveStudent(req, req.query.student_id);
    where.push('i.student_id = ?'); params.push(student.id);
  } else if (req.query.student_id) {
    where.push('i.student_id = ?'); params.push(req.query.student_id);
  }
  if (req.query.status) { where.push('i.status = ?'); params.push(req.query.status); }
  if (req.query.term_id) { where.push('i.term_id = ?'); params.push(req.query.term_id); }
  if (req.query.q) {
    where.push('(i.invoice_no LIKE ? OR u.full_name LIKE ? OR s.admission_no LIKE ?)');
    for (let i = 0; i < 3; i += 1) params.push(`%${req.query.q}%`);
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `FROM invoices i
    JOIN students s ON s.id = i.student_id
    JOIN users u ON u.id = s.user_id
    LEFT JOIN terms t ON t.id = i.term_id`;

  const rows = await db.query(
    `SELECT i.*, u.full_name AS student_name, s.admission_no, s.roll_no, t.name AS term_name
       ${from}${whereSql} ORDER BY i.issue_date DESC, i.id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}${whereSql}`, params);
  const totals = await db.one(
    `SELECT COALESCE(SUM(i.total),0) AS billed, COALESCE(SUM(i.paid),0) AS collected,
            COALESCE(SUM(i.balance),0) AS outstanding ${from}${whereSql}`, params,
  );
  res.json({ data: rows, page, limit, total: Number(count.total), totals });
}));

router.get('/invoices/:id', can('invoices.view'), asyncHandler(async (req, res) => {
  const invoice = await db.one(
    `SELECT i.*, u.full_name AS student_name, u.email AS student_email, s.admission_no, s.roll_no,
            p.name AS program_name, t.name AS term_name
       FROM invoices i
       JOIN students s ON s.id = i.student_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN programs p ON p.id = s.program_id
       LEFT JOIN terms t ON t.id = i.term_id
      WHERE i.id = ?`, [req.params.id],
  );
  if (!invoice) throw ApiError.notFound('Invoice not found');
  if (req.roles.includes('student') || req.roles.includes('guardian')) {
    await resolveStudent(req, invoice.student_id);
  }

  const [items, payments] = await Promise.all([
    db.query(
      `SELECT ii.*, fh.name AS fee_head_name FROM invoice_items ii
        LEFT JOIN fee_heads fh ON fh.id = ii.fee_head_id WHERE ii.invoice_id = ?`, [req.params.id],
    ),
    db.query(
      `SELECT p.*, u.full_name AS received_by_name FROM payments p
        LEFT JOIN users u ON u.id = p.received_by
       WHERE p.invoice_id = ? ORDER BY p.paid_at DESC`, [req.params.id],
    ),
  ]);
  res.json({ ...invoice, items, payments });
}));

router.post('/invoices', can('invoices.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const studentId = V.int(b.student_id, { field: 'Student', required: true });
  const student = await db.one(
    'SELECT s.id, u.email, u.full_name FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?',
    [studentId],
  );
  if (!student) throw ApiError.notFound('Student not found');

  let items = Array.isArray(b.items) ? b.items : [];

  // Building from a fee structure is the common case at the start of a term.
  if (!items.length && b.fee_structure_id) {
    const structureItems = await db.query(
      `SELECT fsi.fee_head_id, fsi.amount, fh.name FROM fee_structure_items fsi
         JOIN fee_heads fh ON fh.id = fsi.fee_head_id WHERE fsi.fee_structure_id = ?`,
      [V.int(b.fee_structure_id, { field: 'Fee structure' })],
    );
    items = structureItems.map((i) => ({ fee_head_id: i.fee_head_id, description: i.name, amount: i.amount }));
  }
  if (!items.length) throw ApiError.unprocessable('Add at least one line, or choose a fee structure');

  const prefix = await setting('finance.invoice_prefix', 'INV');
  const discount = V.num(b.discount, { field: 'Discount', min: 0 }) ?? 0;

  const invoiceId = await db.tx(async (t) => {
    const invoiceNo = V.str(b.invoice_no, { field: 'Invoice number', max: 50 })
      || await nextNumber(t, 'invoices', 'invoice_no', prefix);

    const r = await t.exec(
      `INSERT INTO invoices
        (invoice_no, student_id, term_id, title, issue_date, due_date, discount, status, notes, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [invoiceNo, studentId,
        V.int(b.term_id, { field: 'Term' }),
        V.str(b.title, { field: 'Title', max: 190 }),
        V.date(b.issue_date, { field: 'Issue date' }) || new Date().toISOString().slice(0, 10),
        V.date(b.due_date, { field: 'Due date' }),
        discount,
        V.enum_(b.status, ['draft', 'unpaid'], { field: 'Status', fallback: 'unpaid' }),
        V.str(b.notes, { field: 'Notes' }),
        req.user.id],
    );

    for (const item of items) {
      await t.exec(
        'INSERT INTO invoice_items (invoice_id, fee_head_id, description, quantity, amount) VALUES (?,?,?,?,?)',
        [r.insertId, V.int(item.fee_head_id, { field: 'Fee head' }),
          V.str(item.description, { field: 'Description', required: true, max: 255 }),
          V.num(item.quantity, { field: 'Quantity', min: 0 }) ?? 1,
          V.num(item.amount, { field: 'Amount', required: true, min: 0 })],
      );
    }
    await refreshInvoice(t, r.insertId);
    return r.insertId;
  });

  const invoice = await db.one('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  await audit(req, 'invoice.create', 'invoice', invoiceId, { total: invoice.total });

  notify.push([await db.one('SELECT user_id FROM students WHERE id = ?', [studentId]).then((r) => r.user_id)], {
    kind: 'invoice',
    title: `Invoice ${invoice.invoice_no}`,
    body: `An invoice of ${invoice.total} has been issued to your account.`,
    link: '/finance/invoices',
  }).catch(() => {});

  if (b.send_email !== false && student.email) {
    mail.templates.invoice({
      to: student.email,
      name: student.full_name,
      invoiceNo: invoice.invoice_no,
      total: invoice.total,
      dueDate: invoice.due_date,
      currency: await setting('finance.currency', 'NPR'),
    }).catch(() => {});
  }

  res.status(201).json(invoice);
}));

// Issues the same fee structure to a whole batch or section in one action.
router.post('/invoices/bulk', can('invoices.manage'), asyncHandler(async (req, res) => {
  const structureId = V.int(req.body.fee_structure_id, { field: 'Fee structure', required: true });
  const structure = await db.one('SELECT * FROM fee_structures WHERE id = ?', [structureId]);
  if (!structure) throw ApiError.notFound('Fee structure not found');

  const where = ["s.status = 'active'"];
  const params = [];
  if (req.body.batch_id) { where.push('s.batch_id = ?'); params.push(req.body.batch_id); }
  else if (structure.batch_id) { where.push('s.batch_id = ?'); params.push(structure.batch_id); }
  if (req.body.section_id) { where.push('s.section_id = ?'); params.push(req.body.section_id); }
  if (req.body.program_id) { where.push('s.program_id = ?'); params.push(req.body.program_id); }
  else if (structure.program_id && !req.body.batch_id) { where.push('s.program_id = ?'); params.push(structure.program_id); }

  const students = await db.query(`SELECT s.id FROM students s WHERE ${where.join(' AND ')}`, params);
  if (!students.length) throw ApiError.unprocessable('No active students match that selection');

  const items = await db.query(
    `SELECT fsi.fee_head_id, fsi.amount, fh.name FROM fee_structure_items fsi
       JOIN fee_heads fh ON fh.id = fsi.fee_head_id WHERE fsi.fee_structure_id = ?`, [structureId],
  );
  if (!items.length) throw ApiError.unprocessable('That fee structure has no lines');

  const prefix = await setting('finance.invoice_prefix', 'INV');
  const issueDate = V.date(req.body.issue_date, { field: 'Issue date' }) || new Date().toISOString().slice(0, 10);
  const dueDate = V.date(req.body.due_date, { field: 'Due date' });
  const termId = V.int(req.body.term_id, { field: 'Term' });

  let created = 0;
  for (const s of students) {
    // Each invoice is its own transaction, so one bad row cannot roll back a
    // batch of three hundred that were otherwise fine.
    await db.tx(async (t) => {
      const invoiceNo = await nextNumber(t, 'invoices', 'invoice_no', prefix);
      const r = await t.exec(
        `INSERT INTO invoices (invoice_no, student_id, term_id, title, issue_date, due_date, status, created_by)
         VALUES (?,?,?,?,?,?, 'unpaid', ?)`,
        [invoiceNo, s.id, termId, structure.name, issueDate, dueDate, req.user.id],
      );
      for (const item of items) {
        await t.exec(
          'INSERT INTO invoice_items (invoice_id, fee_head_id, description, quantity, amount) VALUES (?,?,?,1,?)',
          [r.insertId, item.fee_head_id, item.name, item.amount],
        );
      }
      await refreshInvoice(t, r.insertId);
      created += 1;
    });
  }

  await audit(req, 'invoice.bulk', 'fee_structure', structureId, { created });
  res.json({ ok: true, created });
}));

router.put('/invoices/:id', can('invoices.manage'), asyncHandler(async (req, res) => {
  const invoice = await db.one('SELECT * FROM invoices WHERE id = ?', [req.params.id]);
  if (!invoice) throw ApiError.notFound('Invoice not found');

  const upd = buildUpdate('invoices', {
    title: V.str(req.body.title, { field: 'Title', max: 190 }),
    due_date: V.date(req.body.due_date, { field: 'Due date' }),
    discount: V.num(req.body.discount, { field: 'Discount', min: 0 }),
    notes: V.str(req.body.notes, { field: 'Notes' }),
    status: V.enum_(req.body.status, ['draft', 'unpaid', 'cancelled'], { field: 'Status' }),
  }, { id: invoice.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');

  await db.tx(async (t) => {
    await t.exec(upd.sql, upd.params);
    await refreshInvoice(t, invoice.id);
  });
  await audit(req, 'invoice.update', 'invoice', invoice.id);
  res.json(await db.one('SELECT * FROM invoices WHERE id = ?', [invoice.id]));
}));

router.delete('/invoices/:id', can('invoices.manage'), asyncHandler(async (req, res) => {
  const paid = await db.one(
    "SELECT COUNT(*) AS n FROM payments WHERE invoice_id = ? AND status = 'confirmed'", [req.params.id],
  );
  if (Number(paid.n) > 0) {
    throw ApiError.conflict('This invoice has payments against it. Cancel it instead of deleting it.');
  }
  const result = await db.exec('DELETE FROM invoices WHERE id = ?', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('Invoice not found');
  await audit(req, 'invoice.delete', 'invoice', req.params.id);
  res.json({ ok: true });
}));

// --- Payments --------------------------------------------------------------

router.get('/payments', can('payments.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  if (req.roles.includes('student') || req.roles.includes('guardian')) {
    const student = await resolveStudent(req, req.query.student_id);
    where.push('p.student_id = ?'); params.push(student.id);
  } else if (req.query.student_id) {
    where.push('p.student_id = ?'); params.push(req.query.student_id);
  }
  if (req.query.method) { where.push('p.method = ?'); params.push(req.query.method); }
  if (req.query.from) { where.push('p.paid_at >= ?'); params.push(`${V.date(req.query.from, { field: 'From' })} 00:00:00`); }
  if (req.query.to) { where.push('p.paid_at <= ?'); params.push(`${V.date(req.query.to, { field: 'To' })} 23:59:59`); }
  if (req.query.q) {
    where.push('(p.receipt_no LIKE ? OR u.full_name LIKE ? OR p.reference LIKE ?)');
    for (let i = 0; i < 3; i += 1) params.push(`%${req.query.q}%`);
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `FROM payments p
    JOIN students s ON s.id = p.student_id
    JOIN users u ON u.id = s.user_id
    LEFT JOIN invoices i ON i.id = p.invoice_id
    LEFT JOIN users ru ON ru.id = p.received_by`;

  const rows = await db.query(
    `SELECT p.*, u.full_name AS student_name, s.admission_no, i.invoice_no, ru.full_name AS received_by_name
       ${from}${whereSql} ORDER BY p.paid_at DESC, p.id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}${whereSql}`, params);
  const sum = await db.one(
    `SELECT COALESCE(SUM(p.amount),0) AS collected ${from}${whereSql}${whereSql ? ' AND' : ' WHERE'} p.status = 'confirmed'`,
    params,
  );
  res.json({ data: rows, page, limit, total: Number(count.total), collected: Number(sum.collected) });
}));

router.post('/payments', can('payments.manage'), asyncHandler(async (req, res) => {
  const b = req.body;
  const amount = V.num(b.amount, { field: 'Amount', required: true, min: 0.01 });
  const invoiceId = V.int(b.invoice_id, { field: 'Invoice' });

  let studentId = V.int(b.student_id, { field: 'Student' });
  if (invoiceId) {
    const invoice = await db.one('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
    if (!invoice) throw ApiError.notFound('Invoice not found');
    if (invoice.status === 'cancelled') throw ApiError.unprocessable('That invoice has been cancelled');
    studentId = invoice.student_id;

    const overpay = amount - Number(invoice.balance);
    if (overpay > 0.009 && !b.allow_overpayment) {
      throw ApiError.unprocessable(
        `That is more than the outstanding balance of ${invoice.balance}. Reduce the amount, or confirm an overpayment.`,
      );
    }
  }
  if (!studentId) throw ApiError.unprocessable('Choose an invoice or a student');

  const prefix = await setting('finance.receipt_prefix', 'RCP');

  const paymentId = await db.tx(async (t) => {
    const receiptNo = V.str(b.receipt_no, { field: 'Receipt number', max: 50 })
      || await nextNumber(t, 'payments', 'receipt_no', prefix);

    const r = await t.exec(
      `INSERT INTO payments
        (receipt_no, invoice_id, student_id, amount, method, reference, gateway_txn, paid_at, received_by, notes, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [receiptNo, invoiceId, studentId, amount,
        V.enum_(b.method, ['cash', 'bank', 'cheque', 'esewa', 'khalti', 'fonepay', 'card', 'online', 'other'],
          { field: 'Method', fallback: 'cash' }),
        V.str(b.reference, { field: 'Reference', max: 120 }),
        V.str(b.gateway_txn, { field: 'Transaction id', max: 190 }),
        V.datetime(b.paid_at, { field: 'Paid at' }) || new Date().toISOString().slice(0, 19).replace('T', ' '),
        req.user.id,
        V.str(b.notes, { field: 'Notes', max: 255 }),
        V.enum_(b.status, ['pending', 'confirmed'], { field: 'Status', fallback: 'confirmed' })],
    );
    if (invoiceId) await refreshInvoice(t, invoiceId);
    return r.insertId;
  });

  const payment = await db.one('SELECT * FROM payments WHERE id = ?', [paymentId]);
  await audit(req, 'payment.create', 'payment', paymentId, { amount, invoiceId });

  const student = await db.one('SELECT user_id FROM students WHERE id = ?', [studentId]);
  if (student) {
    notify.push([student.user_id], {
      kind: 'payment',
      title: 'Payment received',
      body: `Receipt ${payment.receipt_no} for ${payment.amount}.`,
      link: '/finance/payments',
    }).catch(() => {});
  }

  res.status(201).json(payment);
}));

router.post('/payments/:id/refund', can('payments.manage'), asyncHandler(async (req, res) => {
  const payment = await db.one('SELECT * FROM payments WHERE id = ?', [req.params.id]);
  if (!payment) throw ApiError.notFound('Payment not found');
  if (payment.status === 'refunded') throw ApiError.conflict('That payment has already been refunded');

  await db.tx(async (t) => {
    await t.exec("UPDATE payments SET status = 'refunded', notes = ? WHERE id = ?",
      [V.str(req.body.reason, { field: 'Reason', max: 255 }) || payment.notes, payment.id]);
    if (payment.invoice_id) await refreshInvoice(t, payment.invoice_id);
  });
  await audit(req, 'payment.refund', 'payment', payment.id, { amount: payment.amount });
  res.json({ ok: true });
}));

// --- Reminders ---------------------------------------------------------------

// Reminds students (and their guardians) about unpaid invoices by the chosen
// channels. Sending runs in the background; the response says how many
// students will be contacted.
router.post('/reminders', can('invoices.manage'), asyncHandler(async (req, res) => {
  const channels = Array.isArray(req.body.channels) && req.body.channels.length ? req.body.channels : ['app'];
  const ids = Array.isArray(req.body.invoice_ids) ? req.body.invoice_ids.map(Number).filter(Boolean) : [];
  const where = ["i.status IN ('unpaid','partial','overdue')", 'i.balance > 0'];
  const params = [];
  if (ids.length) { where.push(`i.id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
  else if (req.body.overdue_only !== false) where.push("i.status = 'overdue'");

  const rows = await db.query(
    `SELECT i.id, i.invoice_no, i.balance, i.due_date, s.id AS student_id, s.user_id, u.full_name, u.email
       FROM invoices i JOIN students s ON s.id = i.student_id JOIN users u ON u.id = s.user_id
      WHERE ${where.join(' AND ')} LIMIT 2000`, params,
  );
  if (!rows.length) throw ApiError.unprocessable('There are no unpaid invoices matching that selection');

  const institution = await setting('institution.name', 'College');
  const currency = await setting('finance.currency', 'NPR');

  (async () => {
    for (const r of rows) {
      const due = r.due_date ? ` due ${String(r.due_date).slice(0, 10)}` : '';
      const text = `${institution}: fee reminder for ${r.full_name}. Invoice ${r.invoice_no} has ${currency} ${Number(r.balance).toLocaleString('en-IN')} outstanding${due}. Pay online in the student portal.`;
      if (channels.includes('app')) {
        const guardians = await db.query(
          'SELECT g.user_id FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id WHERE sg.student_id = ? AND g.user_id IS NOT NULL',
          [r.student_id],
        );
        await notify.push([r.user_id, ...guardians.map((g) => g.user_id)], {
          kind: 'invoice', title: 'Fee reminder', body: `Invoice ${r.invoice_no}: ${currency} ${r.balance} outstanding${due}.`, link: `/finance/invoices/${r.id}`,
        }).catch(() => {});
      }
      if (channels.includes('sms')) {
        await sms.sendMany(await sms.studentContacts(r.student_id), text, { template: 'fee_reminder' }).catch(() => {});
      }
      if (channels.includes('email') && r.email) {
        await mail.templates.notice({ to: r.email, title: `Fee reminder: ${r.invoice_no}`, body: text }).catch(() => {});
      }
    }
  })();

  await audit(req, 'invoice.reminders_sent', 'invoice', null, { count: rows.length, channels });
  res.json({ ok: true, students: new Set(rows.map((r) => r.student_id)).size, invoices: rows.length });
}));

// --- Scholarships ----------------------------------------------------------

router.use('/scholarships', crudRouter({
  table: 'scholarships',
  entity: 'scholarship',
  viewPerm: 'fees.view',
  managePerm: 'fees.manage',
  columns: 'scholarships.*, u.full_name AS student_name, s.admission_no',
  fromSql: `FROM scholarships
            JOIN students s ON s.id = scholarships.student_id
            JOIN users u ON u.id = s.user_id`,
  searchable: ['scholarships.name', 'u.full_name'],
  filters: { student_id: 'scholarships.student_id', status: 'scholarships.status' },
  orderBy: 'scholarships.id DESC',
  parse: (b, req, isUpdate) => ({
    student_id: V.int(b.student_id, { field: 'Student', required: !isUpdate }),
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 150 }),
    kind: V.enum_(b.kind, ['percent', 'fixed'], { field: 'Type', fallback: undefined }),
    value: V.num(b.value, { field: 'Value', min: 0 }),
    reason: V.str(b.reason, { field: 'Reason', max: 255 }),
    valid_from: V.date(b.valid_from, { field: 'Valid from' }),
    valid_to: V.date(b.valid_to, { field: 'Valid to' }),
    status: V.enum_(b.status, ['pending', 'approved', 'rejected', 'expired'], { field: 'Status', fallback: undefined }),
    approved_by: isUpdate ? undefined : req.user.id,
  }),
}));

// --- A student's own fee position ------------------------------------------

router.get('/statement', can('invoices.view'), asyncHandler(async (req, res) => {
  const student = await resolveStudent(req, req.query.student_id);
  const [invoices, payments, totals] = await Promise.all([
    db.query(
      `SELECT i.*, t.name AS term_name FROM invoices i LEFT JOIN terms t ON t.id = i.term_id
        WHERE i.student_id = ? AND i.status <> 'draft' ORDER BY i.issue_date DESC`, [student.id],
    ),
    db.query(
      `SELECT p.*, i.invoice_no FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id
        WHERE p.student_id = ? ORDER BY p.paid_at DESC`, [student.id],
    ),
    db.one(
      `SELECT COALESCE(SUM(total),0) AS billed, COALESCE(SUM(paid),0) AS paid,
              COALESCE(SUM(balance),0) AS outstanding
         FROM invoices WHERE student_id = ? AND status NOT IN ('draft','cancelled')`, [student.id],
    ),
  ]);
  res.json({ student_id: student.id, invoices, payments, totals });
}));

module.exports = router;
