'use strict';
// Catalogue, issues, returns, fines and reservations. Availability is derived
// from the issue rows on every change rather than trusted as a stored counter,
// so the shelf count cannot drift away from reality.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V } = require('../utils/validate');
const { crudRouter } = require('./_crud');
const { makeUploader, relPath, IMAGE_TYPES, DOC_TYPES } = require('../middleware/upload');
const notify = require('../services/notify');

const router = express.Router();
const bookUpload = makeUploader('library', { allow: [...IMAGE_TYPES, ...DOC_TYPES], maxMb: 40 });

async function setting(key, fallback) {
  const row = await db.one('SELECT value FROM settings WHERE `key` = ?', [key]);
  if (!row || row.value == null) return fallback;
  try { return typeof row.value === 'string' ? JSON.parse(row.value) : row.value; } catch (e) { return fallback; }
}

async function syncAvailability(t, bookId) {
  const book = await t.one('SELECT total_copies FROM books WHERE id = ?', [bookId]);
  if (!book) return;
  const out = await t.one(
    "SELECT COUNT(*) AS n FROM book_issues WHERE book_id = ? AND status IN ('issued','overdue')", [bookId],
  );
  const available = Math.max(0, Number(book.total_copies) - Number(out.n));
  await t.exec('UPDATE books SET available_copies = ? WHERE id = ?', [available, bookId]);
}

router.use('/categories', crudRouter({
  table: 'book_categories',
  entity: 'book_category',
  viewPerm: 'library.view',
  managePerm: 'library.manage',
  orderBy: 'book_categories.name ASC',
  parse: (b, req, isUpdate) => ({
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 120 }),
  }),
}));

// --- Catalogue -------------------------------------------------------------

router.get('/books', can('library.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];
  if (req.query.q) {
    where.push('(b.title LIKE ? OR b.author LIKE ? OR b.isbn LIKE ? OR b.accession_no LIKE ?)');
    for (let i = 0; i < 4; i += 1) params.push(`%${req.query.q}%`);
  }
  if (req.query.category_id) { where.push('b.category_id = ?'); params.push(req.query.category_id); }
  if (req.query.available === 'true') where.push('b.available_copies > 0');

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT b.*, c.name AS category_name FROM books b
       LEFT JOIN book_categories c ON c.id = b.category_id
       ${whereSql} ORDER BY b.title LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM books b${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/books', can('library.manage'), bookUpload.fields([{ name: 'cover', maxCount: 1 }, { name: 'ebook', maxCount: 1 }]),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const total = V.int(b.total_copies, { field: 'Total copies', min: 1, max: 10000 }) ?? 1;
    const result = await db.exec(
      `INSERT INTO books
        (accession_no, isbn, title, author, publisher, edition, category_id, language, shelf,
         total_copies, available_copies, price, cover_path, ebook_path, description)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [V.str(b.accession_no, { field: 'Accession number', max: 60 }),
        V.str(b.isbn, { field: 'ISBN', max: 30 }),
        V.str(b.title, { field: 'Title', required: true, max: 255 }),
        V.str(b.author, { field: 'Author', max: 190 }),
        V.str(b.publisher, { field: 'Publisher', max: 190 }),
        V.str(b.edition, { field: 'Edition', max: 60 }),
        V.int(b.category_id, { field: 'Category' }),
        V.str(b.language, { field: 'Language', max: 60 }),
        V.str(b.shelf, { field: 'Shelf', max: 60 }),
        total, total,
        V.num(b.price, { field: 'Price', min: 0 }),
        req.files && req.files.cover ? relPath(req.files.cover[0]) : null,
        req.files && req.files.ebook ? relPath(req.files.ebook[0]) : null,
        V.str(b.description, { field: 'Description' })],
    );
    await audit(req, 'book.create', 'book', result.insertId);
    res.status(201).json(await db.one('SELECT * FROM books WHERE id = ?', [result.insertId]));
  }));

router.put('/books/:id', can('library.manage'), asyncHandler(async (req, res) => {
  const book = await db.one('SELECT * FROM books WHERE id = ?', [req.params.id]);
  if (!book) throw ApiError.notFound('Book not found');

  const total = V.int(req.body.total_copies, { field: 'Total copies', min: 0, max: 10000 });
  if (total !== null && total !== undefined) {
    const out = await db.one(
      "SELECT COUNT(*) AS n FROM book_issues WHERE book_id = ? AND status IN ('issued','overdue')", [book.id],
    );
    if (total < Number(out.n)) {
      throw ApiError.unprocessable(`${out.n} copies are currently on loan, so the total cannot be below that`);
    }
  }

  const fields = {
    accession_no: V.str(req.body.accession_no, { field: 'Accession number', max: 60 }),
    isbn: V.str(req.body.isbn, { field: 'ISBN', max: 30 }),
    title: V.str(req.body.title, { field: 'Title', max: 255 }),
    author: V.str(req.body.author, { field: 'Author', max: 190 }),
    publisher: V.str(req.body.publisher, { field: 'Publisher', max: 190 }),
    edition: V.str(req.body.edition, { field: 'Edition', max: 60 }),
    category_id: V.int(req.body.category_id, { field: 'Category' }),
    language: V.str(req.body.language, { field: 'Language', max: 60 }),
    shelf: V.str(req.body.shelf, { field: 'Shelf', max: 60 }),
    total_copies: total,
    price: V.num(req.body.price, { field: 'Price', min: 0 }),
    description: V.str(req.body.description, { field: 'Description' }),
  };
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  if (!keys.length) throw ApiError.unprocessable('Nothing to update');

  await db.tx(async (t) => {
    await t.exec(
      `UPDATE books SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map((k) => fields[k]), book.id],
    );
    await syncAvailability(t, book.id);
  });
  res.json(await db.one('SELECT * FROM books WHERE id = ?', [book.id]));
}));

router.delete('/books/:id', can('library.manage'), asyncHandler(async (req, res) => {
  const out = await db.one(
    "SELECT COUNT(*) AS n FROM book_issues WHERE book_id = ? AND status IN ('issued','overdue')", [req.params.id],
  );
  if (Number(out.n) > 0) throw ApiError.conflict('Copies of this book are still on loan');
  const result = await db.exec('DELETE FROM books WHERE id = ?', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('Book not found');
  await audit(req, 'book.delete', 'book', req.params.id);
  res.json({ ok: true });
}));

// --- Issue and return ------------------------------------------------------

router.get('/issues', can('library.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  // Borrowers see their own loans; library staff see everything.
  if (!req.isSuper && !req.permissions.includes('library.issue') && !req.permissions.includes('library.manage')) {
    where.push('bi.user_id = ?'); params.push(req.user.id);
  } else if (req.query.user_id) {
    where.push('bi.user_id = ?'); params.push(req.query.user_id);
  }
  if (req.query.status) { where.push('bi.status = ?'); params.push(req.query.status); }
  if (req.query.overdue === 'true') where.push("bi.returned_at IS NULL AND bi.due_at < CURDATE()");
  if (req.query.q) {
    where.push('(bk.title LIKE ? OR u.full_name LIKE ?)');
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `FROM book_issues bi JOIN books bk ON bk.id = bi.book_id JOIN users u ON u.id = bi.user_id`;
  const rows = await db.query(
    `SELECT bi.*, bk.title, bk.author, bk.accession_no, u.full_name AS borrower_name, u.email,
            DATEDIFF(CURDATE(), bi.due_at) AS days_overdue
       ${from}${whereSql} ORDER BY bi.issued_at DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/issues', can('library.issue'), asyncHandler(async (req, res) => {
  const bookId = V.int(req.body.book_id, { field: 'Book', required: true });
  const userId = V.int(req.body.user_id, { field: 'Borrower', required: true });

  const [book, borrower] = await Promise.all([
    db.one('SELECT * FROM books WHERE id = ?', [bookId]),
    db.one("SELECT id, full_name, status FROM users WHERE id = ?", [userId]),
  ]);
  if (!book) throw ApiError.notFound('Book not found');
  if (!borrower) throw ApiError.notFound('Borrower not found');
  if (borrower.status !== 'active') throw ApiError.unprocessable('That account is not active');
  if (Number(book.available_copies) < 1) throw ApiError.unprocessable('No copies of this book are on the shelf');

  const maxBooks = Number(await setting('library.max_books', 3));
  const held = await db.one(
    "SELECT COUNT(*) AS n FROM book_issues WHERE user_id = ? AND status IN ('issued','overdue')", [userId],
  );
  if (Number(held.n) >= maxBooks) {
    throw ApiError.unprocessable(`${borrower.full_name} already has ${held.n} books out (the limit is ${maxBooks})`);
  }

  const unpaid = await db.one(
    'SELECT COALESCE(SUM(fine),0) AS owed FROM book_issues WHERE user_id = ? AND fine > 0 AND fine_paid = 0', [userId],
  );
  if (Number(unpaid.owed) > 0 && !req.body.ignore_fines) {
    throw ApiError.unprocessable(`There is an unpaid fine of ${unpaid.owed} on this account`);
  }

  const loanDays = Number(await setting('library.loan_days', 14));
  const issuedAt = V.date(req.body.issued_at, { field: 'Issue date' }) || new Date().toISOString().slice(0, 10);
  const dueAt = V.date(req.body.due_at, { field: 'Due date' })
    || new Date(Date.now() + loanDays * 86400000).toISOString().slice(0, 10);

  const issueId = await db.tx(async (t) => {
    const r = await t.exec(
      "INSERT INTO book_issues (book_id, user_id, issued_at, due_at, status, issued_by) VALUES (?,?,?,?, 'issued', ?)",
      [bookId, userId, issuedAt, dueAt, req.user.id],
    );
    await syncAvailability(t, bookId);
    return r.insertId;
  });

  notify.push([userId], {
    kind: 'library',
    title: 'Book issued',
    body: `"${book.title}" is due back on ${dueAt}.`,
    link: '/library/my-books',
  }).catch(() => {});

  await audit(req, 'library.issue', 'book_issue', issueId, { bookId, userId });
  res.status(201).json(await db.one('SELECT * FROM book_issues WHERE id = ?', [issueId]));
}));

router.post('/issues/:id/return', can('library.issue'), asyncHandler(async (req, res) => {
  const issue = await db.one('SELECT * FROM book_issues WHERE id = ?', [req.params.id]);
  if (!issue) throw ApiError.notFound('Loan not found');
  if (issue.returned_at) throw ApiError.conflict('That book has already been returned');

  const returnedAt = V.date(req.body.returned_at, { field: 'Return date' }) || new Date().toISOString().slice(0, 10);
  const finePerDay = Number(await setting('library.fine_per_day', 5));
  const overdueDays = Math.max(0, Math.round((new Date(returnedAt) - new Date(issue.due_at)) / 86400000));
  const fine = req.body.fine !== undefined
    ? V.num(req.body.fine, { field: 'Fine', min: 0 })
    : overdueDays * finePerDay;

  await db.tx(async (t) => {
    await t.exec(
      `UPDATE book_issues SET returned_at = ?, fine = ?, fine_paid = ?, status = ?, received_by = ?, remarks = ?
        WHERE id = ?`,
      [returnedAt, fine, V.bool(req.body.fine_paid, { field: 'Fine paid' }) ?? (fine > 0 ? 0 : 1),
        V.enum_(req.body.status, ['returned', 'lost'], { field: 'Status', fallback: 'returned' }),
        req.user.id, V.str(req.body.remarks, { field: 'Remarks', max: 255 }), issue.id],
    );
    await syncAvailability(t, issue.book_id);
  });

  await audit(req, 'library.return', 'book_issue', issue.id, { fine, overdueDays });
  res.json({ ok: true, fine, overdueDays, returnedAt });
}));

router.post('/issues/:id/pay-fine', can('library.issue'), asyncHandler(async (req, res) => {
  const result = await db.exec('UPDATE book_issues SET fine_paid = 1 WHERE id = ? AND fine > 0', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('No outstanding fine on that loan');
  await audit(req, 'library.fine_paid', 'book_issue', req.params.id);
  res.json({ ok: true });
}));

// Marks everything past its due date as overdue. Called by the daily job and
// available on demand from the librarian screen.
router.post('/mark-overdue', can('library.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec(
    "UPDATE book_issues SET status = 'overdue' WHERE status = 'issued' AND due_at < CURDATE()",
  );
  const due = await db.query(
    `SELECT bi.user_id, bk.title, bi.due_at FROM book_issues bi JOIN books bk ON bk.id = bi.book_id
      WHERE bi.status = 'overdue' AND bi.returned_at IS NULL`,
  );
  for (const d of due) {
    notify.push([d.user_id], {
      kind: 'library',
      title: 'Library book overdue',
      body: `"${d.title}" was due on ${d.due_at}.`,
      link: '/library/my-books',
    }).catch(() => {});
  }
  res.json({ ok: true, marked: result.affectedRows });
}));

router.get('/my-books', can('library.view'), asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT bi.*, bk.title, bk.author, bk.cover_path, DATEDIFF(CURDATE(), bi.due_at) AS days_overdue
       FROM book_issues bi JOIN books bk ON bk.id = bi.book_id
      WHERE bi.user_id = ? ORDER BY bi.returned_at IS NOT NULL, bi.due_at`, [req.user.id],
  );
  res.json(rows);
}));

// --- Reservations ----------------------------------------------------------

router.post('/books/:id/reserve', can('library.view'), asyncHandler(async (req, res) => {
  const book = await db.one('SELECT * FROM books WHERE id = ?', [req.params.id]);
  if (!book) throw ApiError.notFound('Book not found');

  const existing = await db.one(
    "SELECT id FROM book_reservations WHERE book_id = ? AND user_id = ? AND status IN ('waiting','ready')",
    [book.id, req.user.id],
  );
  if (existing) throw ApiError.conflict('You already have a reservation for this book');

  const result = await db.exec(
    'INSERT INTO book_reservations (book_id, user_id, expires_at) VALUES (?,?, DATE_ADD(CURDATE(), INTERVAL 7 DAY))',
    [book.id, req.user.id],
  );
  res.status(201).json(await db.one('SELECT * FROM book_reservations WHERE id = ?', [result.insertId]));
}));

router.get('/reservations', can('library.view'), asyncHandler(async (req, res) => {
  const isStaff = req.isSuper || req.permissions.includes('library.issue');
  const rows = await db.query(
    `SELECT r.*, bk.title, bk.author, u.full_name FROM book_reservations r
       JOIN books bk ON bk.id = r.book_id JOIN users u ON u.id = r.user_id
      ${isStaff ? '' : 'WHERE r.user_id = ?'}
      ORDER BY r.reserved_at`, isStaff ? [] : [req.user.id],
  );
  res.json(rows);
}));

router.delete('/reservations/:id', can('library.view'), asyncHandler(async (req, res) => {
  const reservation = await db.one('SELECT * FROM book_reservations WHERE id = ?', [req.params.id]);
  if (!reservation) throw ApiError.notFound('Reservation not found');
  if (reservation.user_id !== req.user.id && !req.isSuper && !req.permissions.includes('library.issue')) {
    throw ApiError.forbidden('You can only cancel your own reservation');
  }
  await db.exec("UPDATE book_reservations SET status = 'cancelled' WHERE id = ?", [reservation.id]);
  res.json({ ok: true });
}));

module.exports = router;
