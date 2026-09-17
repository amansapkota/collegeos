'use strict';
// Invoice arithmetic shared by manual payments and gateway payments, so the
// two paths cannot compute a balance differently.
const settings = require('./settings');

// Document numbers are generated inside the caller's transaction and rely on
// the UNIQUE index to reject a collision, so two clerks pressing Save at the
// same instant cannot produce the same receipt number.
async function nextNumber(t, table, column, prefix) {
  const year = new Date().getFullYear();
  const row = await t.one(
    `SELECT ${column} AS n FROM ${table} WHERE ${column} LIKE ? ORDER BY id DESC LIMIT 1`,
    [`${prefix}-${year}-%`],
  );
  const last = row ? parseInt(String(row.n).split('-').pop(), 10) : 0;
  return `${prefix}-${year}-${String(last + 1).padStart(5, '0')}`;
}

// Recalculates paid/balance/status from the payment rows that actually exist.
async function refreshInvoice(t, invoiceId) {
  const inv = await t.one('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  if (!inv) return null;

  const items = await t.one(
    'SELECT COALESCE(SUM(amount * quantity),0) AS subtotal FROM invoice_items WHERE invoice_id = ?', [invoiceId],
  );
  const paidRow = await t.one(
    "SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE invoice_id = ? AND status = 'confirmed'", [invoiceId],
  );

  const subtotal = Number(items.subtotal);
  const discount = Number(inv.discount || 0);
  const total = Math.max(0, subtotal - discount);
  const paid = Number(paidRow.paid);
  const balance = Math.round((total - paid) * 100) / 100;

  let status = inv.status;
  if (status !== 'cancelled' && status !== 'draft') {
    if (balance <= 0) status = 'paid';
    else if (paid > 0) status = 'partial';
    else if (inv.due_date && new Date(inv.due_date) < new Date()) status = 'overdue';
    else status = 'unpaid';
  }

  await t.exec(
    'UPDATE invoices SET subtotal = ?, total = ?, paid = ?, balance = ?, status = ? WHERE id = ?',
    [subtotal, total, paid, balance, status, invoiceId],
  );
  return { subtotal, total, paid, balance, status };
}

async function receiptPrefix() {
  return settings.get('finance.receipt_prefix', 'RCP');
}

async function invoicePrefix() {
  return settings.get('finance.invoice_prefix', 'INV');
}

module.exports = { nextNumber, refreshInvoice, receiptPrefix, invoicePrefix };
