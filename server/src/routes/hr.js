'use strict';
// Leave and payroll. Leave applies to students as well as staff, which is why
// it hangs off users rather than the staff table.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V } = require('../utils/validate');
const { crudRouter } = require('./_crud');
const { makeUploader, relPath, DOC_TYPES, IMAGE_TYPES } = require('../middleware/upload');
const notify = require('../services/notify');

const router = express.Router();
const leaveUpload = makeUploader('leave', { allow: [...DOC_TYPES, ...IMAGE_TYPES], maxMb: 8 });

const daysBetween = (from, to) => Math.max(1,
  Math.round((new Date(to) - new Date(from)) / 86400000) + 1);

// --- Leave types -----------------------------------------------------------

router.use('/leave-types', crudRouter({
  table: 'leave_types',
  entity: 'leave_type',
  viewPerm: 'leave.view',
  managePerm: 'leave.manage',
  orderBy: 'leave_types.name ASC',
  parse: (b, req, isUpdate) => ({
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 80 }),
    days_per_year: V.num(b.days_per_year, { field: 'Days per year', min: 0, max: 365 }),
    applies_to: V.enum_(b.applies_to, ['staff', 'student', 'both'], { field: 'Applies to', fallback: undefined }),
    is_paid: V.bool(b.is_paid, { field: 'Paid' }),
  }),
}));

// --- Leave applications ----------------------------------------------------

router.get('/leave', can('leave.view', 'leave.apply'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  // Without the manage permission you see only your own applications.
  const canReview = req.isSuper || req.permissions.includes('leave.manage');
  if (!canReview || req.query.mine === 'true') {
    where.push('la.user_id = ?'); params.push(req.user.id);
  }
  if (req.query.status) { where.push('la.status = ?'); params.push(req.query.status); }
  if (req.query.user_id && canReview) { where.push('la.user_id = ?'); params.push(req.query.user_id); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `FROM leave_applications la
    JOIN users u ON u.id = la.user_id
    JOIN leave_types lt ON lt.id = la.leave_type_id
    LEFT JOIN users r ON r.id = la.reviewed_by`;

  const rows = await db.query(
    `SELECT la.*, u.full_name AS applicant_name, u.email AS applicant_email,
            lt.name AS leave_type_name, lt.is_paid, r.full_name AS reviewed_by_name
       ${from}${whereSql} ORDER BY la.created_at DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/leave', can('leave.apply'), leaveUpload.single('file'), asyncHandler(async (req, res) => {
  const b = req.body;
  const from = V.date(b.from_date, { field: 'From date', required: true });
  const to = V.date(b.to_date, { field: 'To date', required: true });
  if (to < from) throw ApiError.unprocessable('The end date cannot be before the start date');

  const result = await db.exec(
    `INSERT INTO leave_applications
       (user_id, leave_type_id, from_date, to_date, days, reason, attachment_path, status)
     VALUES (?,?,?,?,?,?,?, 'pending')`,
    [req.user.id,
      V.int(b.leave_type_id, { field: 'Leave type', required: true }),
      from, to, daysBetween(from, to),
      V.str(b.reason, { field: 'Reason' }),
      req.file ? relPath(req.file) : null],
  );

  // Tell whoever can approve it, so it does not sit unseen.
  const reviewers = await db.query(
    `SELECT DISTINCT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE r.slug IN ('hr','admin','super_admin')`,
  );
  notify.push(reviewers.map((r) => r.user_id), {
    kind: 'leave',
    title: 'Leave request awaiting review',
    body: `${req.user.full_name} requested leave from ${from} to ${to}.`,
    link: '/hr/leave',
  }).catch(() => {});

  await audit(req, 'leave.apply', 'leave_application', result.insertId, { from, to });
  res.status(201).json(await db.one('SELECT * FROM leave_applications WHERE id = ?', [result.insertId]));
}));

router.put('/leave/:id/review', can('leave.manage'), asyncHandler(async (req, res) => {
  const application = await db.one('SELECT * FROM leave_applications WHERE id = ?', [req.params.id]);
  if (!application) throw ApiError.notFound('Leave application not found');
  if (application.status !== 'pending') throw ApiError.conflict('This application has already been decided');

  const status = V.enum_(req.body.status, ['approved', 'rejected'], { field: 'Decision', required: true });
  await db.exec(
    'UPDATE leave_applications SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_remarks = ? WHERE id = ?',
    [status, req.user.id, V.str(req.body.remarks, { field: 'Remarks', max: 255 }), application.id],
  );

  notify.push([application.user_id], {
    kind: 'leave',
    title: `Leave ${status}`,
    body: `Your leave from ${application.from_date} to ${application.to_date} was ${status}.`,
    link: '/hr/leave',
  }).catch(() => {});

  await audit(req, `leave.${status}`, 'leave_application', application.id);
  res.json(await db.one('SELECT * FROM leave_applications WHERE id = ?', [application.id]));
}));

router.delete('/leave/:id', can('leave.apply'), asyncHandler(async (req, res) => {
  const application = await db.one('SELECT * FROM leave_applications WHERE id = ?', [req.params.id]);
  if (!application) throw ApiError.notFound('Leave application not found');
  const canReview = req.isSuper || req.permissions.includes('leave.manage');
  if (application.user_id !== req.user.id && !canReview) {
    throw ApiError.forbidden('You can only withdraw your own application');
  }
  if (application.status === 'approved' && !canReview) {
    throw ApiError.conflict('An approved leave can only be cancelled by HR');
  }
  await db.exec("UPDATE leave_applications SET status = 'cancelled' WHERE id = ?", [application.id]);
  res.json({ ok: true });
}));

// How much of each entitlement a person has used this year.
router.get('/leave/balance', can('leave.view', 'leave.apply'), asyncHandler(async (req, res) => {
  const userId = (req.query.user_id && (req.isSuper || req.permissions.includes('leave.manage')))
    ? Number(req.query.user_id) : req.user.id;
  const year = Number(req.query.year) || new Date().getFullYear();

  const rows = await db.query(
    `SELECT lt.id, lt.name, lt.days_per_year, lt.is_paid,
            COALESCE(SUM(CASE WHEN la.status = 'approved' THEN la.days END), 0) AS used,
            COALESCE(SUM(CASE WHEN la.status = 'pending' THEN la.days END), 0) AS pending
       FROM leave_types lt
       LEFT JOIN leave_applications la
         ON la.leave_type_id = lt.id AND la.user_id = ? AND YEAR(la.from_date) = ?
      WHERE lt.applies_to IN ('staff','both')
      GROUP BY lt.id, lt.name, lt.days_per_year, lt.is_paid
      ORDER BY lt.name`,
    [userId, year],
  );
  res.json(rows.map((r) => ({
    ...r,
    remaining: Math.max(0, Number(r.days_per_year) - Number(r.used)),
  })));
}));

// --- Payroll ---------------------------------------------------------------

router.get('/payroll/periods', can('payroll.view'), asyncHandler(async (req, res) => {
  res.json(await db.query(
    `SELECT pp.*, (SELECT COUNT(*) FROM payslips ps WHERE ps.period_id = pp.id) AS payslip_count,
            (SELECT COALESCE(SUM(ps.net),0) FROM payslips ps WHERE ps.period_id = pp.id) AS total_net
       FROM payroll_periods pp ORDER BY pp.year DESC, pp.month DESC`,
  ));
}));

router.post('/payroll/periods', can('payroll.manage'), asyncHandler(async (req, res) => {
  const year = V.int(req.body.year, { field: 'Year', required: true, min: 2000, max: 2200 });
  const month = V.int(req.body.month, { field: 'Month', required: true, min: 1, max: 12 });
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const end = new Date(year, month, 0).toISOString().slice(0, 10);

  const result = await db.exec(
    'INSERT INTO payroll_periods (name, year, month, start_date, end_date) VALUES (?,?,?,?,?)',
    [V.str(req.body.name, { field: 'Name', max: 80 }) || `${year}-${String(month).padStart(2, '0')}`,
      year, month, start, end],
  );
  await audit(req, 'payroll.period_create', 'payroll_period', result.insertId);
  res.status(201).json(await db.one('SELECT * FROM payroll_periods WHERE id = ?', [result.insertId]));
}));

// Generates a draft payslip for every active member of staff from their basic
// salary. Allowances and deductions are edited afterwards, per person.
router.post('/payroll/periods/:id/generate', can('payroll.manage'), asyncHandler(async (req, res) => {
  const period = await db.one('SELECT * FROM payroll_periods WHERE id = ?', [req.params.id]);
  if (!period) throw ApiError.notFound('Payroll period not found');
  if (period.status === 'paid') throw ApiError.conflict('This period has already been paid out');

  const staff = await db.query("SELECT id, basic_salary FROM staff WHERE status IN ('active','on_leave')");
  if (!staff.length) throw ApiError.unprocessable('There are no active staff to pay');

  let created = 0;
  for (const s of staff) {
    const basic = Number(s.basic_salary || 0);
    const present = await db.one(
      `SELECT COUNT(*) AS n FROM staff_attendance
        WHERE staff_id = ? AND work_date BETWEEN ? AND ? AND status IN ('present','late','half_day')`,
      [s.id, period.start_date, period.end_date],
    );
    const r = await db.exec(
      `INSERT INTO payslips (period_id, staff_id, basic, allowances, deductions, gross, total_deductions, net, days_present)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE basic = VALUES(basic), days_present = VALUES(days_present)`,
      [period.id, s.id, basic, JSON.stringify({}), JSON.stringify({}), basic, 0, basic, Number(present.n)],
    );
    if (r.affectedRows) created += 1;
  }

  await db.exec("UPDATE payroll_periods SET status = 'processing' WHERE id = ?", [period.id]);
  await audit(req, 'payroll.generate', 'payroll_period', period.id, { created });
  res.json({ ok: true, payslips: created });
}));

router.get('/payroll/periods/:id/payslips', can('payroll.view'), asyncHandler(async (req, res) => {
  res.json(await db.query(
    `SELECT ps.*, st.employee_id, st.designation, u.full_name, d.name AS department_name
       FROM payslips ps
       JOIN staff st ON st.id = ps.staff_id
       JOIN users u ON u.id = st.user_id
       LEFT JOIN departments d ON d.id = st.department_id
      WHERE ps.period_id = ? ORDER BY u.full_name`, [req.params.id],
  ));
}));

router.put('/payroll/payslips/:id', can('payroll.manage'), asyncHandler(async (req, res) => {
  const payslip = await db.one('SELECT * FROM payslips WHERE id = ?', [req.params.id]);
  if (!payslip) throw ApiError.notFound('Payslip not found');
  if (payslip.status === 'paid') throw ApiError.conflict('A paid payslip can no longer be edited');

  const basic = V.num(req.body.basic, { field: 'Basic', min: 0 }) ?? Number(payslip.basic);
  const allowances = req.body.allowances && typeof req.body.allowances === 'object' ? req.body.allowances : {};
  const deductions = req.body.deductions && typeof req.body.deductions === 'object' ? req.body.deductions : {};

  const sumOf = (obj) => Object.values(obj).reduce((a, v) => a + (Number(v) || 0), 0);
  const gross = basic + sumOf(allowances);
  const totalDeductions = sumOf(deductions);
  const net = Math.round((gross - totalDeductions) * 100) / 100;
  if (net < 0) throw ApiError.unprocessable('Deductions cannot be more than the gross pay');

  await db.exec(
    `UPDATE payslips SET basic = ?, allowances = ?, deductions = ?, gross = ?,
       total_deductions = ?, net = ?, status = ? WHERE id = ?`,
    [basic, JSON.stringify(allowances), JSON.stringify(deductions), gross, totalDeductions, net,
      V.enum_(req.body.status, ['draft', 'approved'], { field: 'Status', fallback: payslip.status }), payslip.id],
  );
  await audit(req, 'payroll.payslip_update', 'payslip', payslip.id, { net });
  res.json(await db.one('SELECT * FROM payslips WHERE id = ?', [payslip.id]));
}));

router.post('/payroll/periods/:id/close', can('payroll.manage'), asyncHandler(async (req, res) => {
  const period = await db.one('SELECT * FROM payroll_periods WHERE id = ?', [req.params.id]);
  if (!period) throw ApiError.notFound('Payroll period not found');

  const draft = await db.one("SELECT COUNT(*) AS n FROM payslips WHERE period_id = ? AND status = 'draft'", [period.id]);
  if (Number(draft.n) > 0) {
    throw ApiError.unprocessable(`${draft.n} payslip(s) are still in draft. Approve them before closing the period.`);
  }

  await db.exec("UPDATE payslips SET status = 'paid', paid_at = NOW() WHERE period_id = ?", [period.id]);
  await db.exec("UPDATE payroll_periods SET status = 'paid' WHERE id = ?", [period.id]);

  const recipients = await db.query(
    'SELECT st.user_id FROM payslips ps JOIN staff st ON st.id = ps.staff_id WHERE ps.period_id = ?', [period.id],
  );
  notify.push(recipients.map((r) => r.user_id), {
    kind: 'payroll',
    title: 'Payslip available',
    body: `Your payslip for ${period.name} has been issued.`,
    link: '/hr/payslips',
  }).catch(() => {});

  await audit(req, 'payroll.close', 'payroll_period', period.id);
  res.json({ ok: true });
}));

// A member of staff looking at their own payslips.
router.get('/payroll/mine', asyncHandler(async (req, res) => {
  const staff = await db.one('SELECT id FROM staff WHERE user_id = ?', [req.user.id]);
  if (!staff) throw ApiError.forbidden('No staff record is linked to your account');
  res.json(await db.query(
    `SELECT ps.*, pp.name AS period_name, pp.year, pp.month
       FROM payslips ps JOIN payroll_periods pp ON pp.id = ps.period_id
      WHERE ps.staff_id = ? AND ps.status = 'paid' ORDER BY pp.year DESC, pp.month DESC`,
    [staff.id],
  ));
}));

module.exports = router;
