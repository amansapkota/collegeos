'use strict';
// Notices, personal notifications, internal messaging, the academic calendar,
// complaints, documents and internships.
const express = require('express');
const db = require('../config/db');
const env = require('../config/env');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V, buildUpdate } = require('../utils/validate');
const { crudRouter } = require('./_crud');
const { makeUploader, relPath, removeFile, DOC_TYPES, IMAGE_TYPES } = require('../middleware/upload');
const notify = require('../services/notify');
const mail = require('../services/mail');
const sms = require('../services/sms');
const settings = require('../services/settings');

const router = express.Router();
const attachUpload = makeUploader('attachments', { allow: [...DOC_TYPES, ...IMAGE_TYPES] });

// =========================================================================
// Notices
// =========================================================================

// What the caller is entitled to see: their own scope, plus anything global.
function visibilityClause(req) {
  if (req.isSuper || req.permissions.includes('notices.manage')) {
    return { sql: '', params: [] };
  }
  const parts = ["n.status = 'published'",
    '(n.published_at IS NULL OR n.published_at <= NOW())',
    '(n.expires_at IS NULL OR n.expires_at >= NOW())'];
  const params = [];

  if (req.roles.includes('student')) {
    parts.push(`(n.audience IN ('all','students','custom'))`);
    parts.push(`(n.program_id IS NULL OR n.program_id = (SELECT program_id FROM students WHERE user_id = ?))`);
    parts.push(`(n.batch_id IS NULL OR n.batch_id = (SELECT batch_id FROM students WHERE user_id = ?))`);
    parts.push(`(n.section_id IS NULL OR n.section_id = (SELECT section_id FROM students WHERE user_id = ?))`);
    parts.push(`(n.offering_id IS NULL OR n.offering_id IN (
      SELECT e.offering_id FROM enrollments e JOIN students s ON s.id = e.student_id
       WHERE s.user_id = ? AND e.status = 'enrolled'))`);
    params.push(req.user.id, req.user.id, req.user.id, req.user.id);
  } else if (req.roles.includes('guardian')) {
    parts.push(`n.audience IN ('all','guardians')`);
  } else {
    parts.push(`n.audience IN ('all','staff','faculty','custom')`);
    parts.push(`(n.department_id IS NULL OR n.department_id = (SELECT department_id FROM staff WHERE user_id = ?))`);
    params.push(req.user.id);
  }
  return { sql: parts.join(' AND '), params };
}

router.get('/notices', can('notices.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  const vis = visibilityClause(req);
  if (vis.sql) { where.push(`(${vis.sql})`); params.push(...vis.params); }
  if (req.query.q) { where.push('(n.title LIKE ? OR n.body LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (req.query.priority) { where.push('n.priority = ?'); params.push(req.query.priority); }
  if (req.query.offering_id) { where.push('n.offering_id = ?'); params.push(req.query.offering_id); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `FROM notices n LEFT JOIN users u ON u.id = n.created_by`;
  const rows = await db.query(
    `SELECT n.*, u.full_name AS created_by_name ${from}${whereSql}
     ORDER BY n.is_pinned DESC, COALESCE(n.published_at, n.created_at) DESC
     LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.get('/notices/:id', can('notices.view'), asyncHandler(async (req, res) => {
  const notice = await db.one(
    'SELECT n.*, u.full_name AS created_by_name FROM notices n LEFT JOIN users u ON u.id = n.created_by WHERE n.id = ?',
    [req.params.id],
  );
  if (!notice) throw ApiError.notFound('Notice not found');
  res.json(notice);
}));

router.post('/notices', can('notices.manage'), attachUpload.single('file'), asyncHandler(async (req, res) => {
  const b = req.body;
  const status = V.enum_(b.status, ['draft', 'published'], { field: 'Status', fallback: 'published' });

  const result = await db.exec(
    `INSERT INTO notices
      (title, body, audience, campus_id, department_id, program_id, batch_id, section_id, offering_id,
       priority, attachment_path, attachment_name, is_pinned, published_at, expires_at, send_email, status, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [V.str(b.title, { field: 'Title', required: true, max: 190 }),
      V.str(b.body, { field: 'Message', required: true }),
      V.enum_(b.audience, ['all', 'students', 'staff', 'faculty', 'guardians', 'custom'],
        { field: 'Audience', fallback: 'all' }),
      V.int(b.campus_id, { field: 'Campus' }),
      V.int(b.department_id, { field: 'Department' }),
      V.int(b.program_id, { field: 'Programme' }),
      V.int(b.batch_id, { field: 'Batch' }),
      V.int(b.section_id, { field: 'Section' }),
      V.int(b.offering_id, { field: 'Class' }),
      V.enum_(b.priority, ['normal', 'important', 'urgent'], { field: 'Priority', fallback: 'normal' }),
      req.file ? relPath(req.file) : null,
      req.file ? req.file.originalname.slice(0, 255) : null,
      V.bool(b.is_pinned, { field: 'Pinned' }) ?? 0,
      status === 'published' ? (V.datetime(b.published_at, { field: 'Publish at' })
        || new Date().toISOString().slice(0, 19).replace('T', ' ')) : null,
      V.datetime(b.expires_at, { field: 'Expires at' }),
      V.bool(b.send_email, { field: 'Send email' }) ?? 0,
      status, req.user.id],
  );

  const notice = await db.one('SELECT * FROM notices WHERE id = ?', [result.insertId]);
  await audit(req, 'notice.create', 'notice', notice.id, { audience: notice.audience });

  if (notice.status === 'published') {
    const userIds = await notify.audienceUserIds(notice);
    await notify.push(userIds, {
      kind: 'notice',
      title: notice.title,
      body: String(notice.body).slice(0, 400),
      link: `/notices/${notice.id}`,
    });

    // SMS goes to the phone number on each recipient's account (guardians
    // are recipients when the audience includes them). Background, like email.
    if (req.body.send_sms === true || req.body.send_sms === 'true') {
      const phones = userIds.length ? (await db.query(
        `SELECT phone FROM users WHERE id IN (${userIds.map(() => '?').join(',')}) AND phone IS NOT NULL`, userIds,
      )).map((r) => r.phone) : [];
      const institution = await settings.get('institution.short_name', 'College');
      const text = `${institution}: ${notice.title}. ${String(notice.body).slice(0, 280)}`;
      sms.sendMany(phones, text, { template: 'notice' }).catch(() => {});
    }

    if (notice.send_email && userIds.length) {
      // Deliberately fire-and-forget and rate-limited by the pooled SMTP
      // transport; a notice must not wait on hundreds of mail round trips.
      const recipients = await db.query(
        `SELECT email, full_name FROM users WHERE id IN (${userIds.map(() => '?').join(',')}) AND status = 'active'`,
        userIds,
      );
      (async () => {
        for (const r of recipients) {
          await mail.templates.notice({
            to: r.email,
            title: notice.title,
            body: notice.body,
            link: `${env.appUrl}/notices/${notice.id}`,
          }).catch(() => {});
        }
      })();
    }
  }

  res.status(201).json(notice);
}));

router.put('/notices/:id', can('notices.manage'), asyncHandler(async (req, res) => {
  const upd = buildUpdate('notices', {
    title: V.str(req.body.title, { field: 'Title', max: 190 }),
    body: V.str(req.body.body, { field: 'Message' }),
    priority: V.enum_(req.body.priority, ['normal', 'important', 'urgent'], { field: 'Priority' }),
    is_pinned: V.bool(req.body.is_pinned, { field: 'Pinned' }),
    expires_at: V.datetime(req.body.expires_at, { field: 'Expires at' }),
    status: V.enum_(req.body.status, ['draft', 'published', 'archived'], { field: 'Status' }),
  }, { id: req.params.id });
  if (!upd) throw ApiError.unprocessable('Nothing to update');
  const result = await db.exec(upd.sql, upd.params);
  if (!result.affectedRows) throw ApiError.notFound('Notice not found');
  res.json(await db.one('SELECT * FROM notices WHERE id = ?', [req.params.id]));
}));

router.delete('/notices/:id', can('notices.manage'), asyncHandler(async (req, res) => {
  const notice = await db.one('SELECT * FROM notices WHERE id = ?', [req.params.id]);
  if (!notice) throw ApiError.notFound('Notice not found');
  await db.exec('DELETE FROM notices WHERE id = ?', [notice.id]);
  removeFile(notice.attachment_path);
  await audit(req, 'notice.delete', 'notice', notice.id);
  res.json({ ok: true });
}));

// =========================================================================
// Personal notifications
// =========================================================================

router.get('/notifications', asyncHandler(async (req, res) => {
  const { limit, offset } = paginate(req, 20);
  const rows = await db.query(
    `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    [req.user.id],
  );
  const unread = await db.one(
    'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [req.user.id],
  );
  res.json({ data: rows, unread: Number(unread.n) });
}));

router.post('/notifications/read', asyncHandler(async (req, res) => {
  if (req.body.all) {
    await db.exec('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.user.id]);
    return res.json({ ok: true });
  }
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  if (!ids.length) throw ApiError.unprocessable('Send ids, or all: true');
  await db.exec(
    `UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`,
    [req.user.id, ...ids],
  );
  return res.json({ ok: true });
}));

// =========================================================================
// Internal messaging
// =========================================================================

// Who the caller may start a conversation with. Names and roles only, never
// contact details. Students and guardians can reach staff, not each other, so
// the messaging feature cannot become a way to contact other people's children.
router.get('/recipients', can('messages.send'), asyncHandler(async (req, res) => {
  const where = ["u.status = 'active'", 'u.id <> ?'];
  const params = [req.user.id];
  if (req.query.q) { where.push('u.full_name LIKE ?'); params.push(`%${req.query.q}%`); }
  if (req.roles.includes('student') || req.roles.includes('guardian')) {
    where.push('EXISTS (SELECT 1 FROM staff st WHERE st.user_id = u.id)');
  }
  const rows = await db.query(
    `SELECT u.id, u.full_name,
            (SELECT GROUP_CONCAT(r.slug) FROM user_roles ur JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = u.id) AS role_slugs
       FROM users u WHERE ${where.join(' AND ')} ORDER BY u.full_name LIMIT 40`,
    params,
  );
  res.json(rows);
}));

router.get('/threads', can('messages.view'), asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT mt.*, tp.last_read_at,
            (SELECT COUNT(*) FROM messages m WHERE m.thread_id = mt.id
              AND (tp.last_read_at IS NULL OR m.created_at > tp.last_read_at)
              AND m.sender_id <> ?) AS unread,
            (SELECT m.body FROM messages m WHERE m.thread_id = mt.id ORDER BY m.id DESC LIMIT 1) AS last_message,
            (SELECT GROUP_CONCAT(u.full_name SEPARATOR ', ') FROM thread_participants p
              JOIN users u ON u.id = p.user_id WHERE p.thread_id = mt.id AND p.user_id <> ?) AS participants
       FROM message_threads mt
       JOIN thread_participants tp ON tp.thread_id = mt.id AND tp.user_id = ?
      ORDER BY mt.last_message_at DESC, mt.id DESC LIMIT 100`,
    [req.user.id, req.user.id, req.user.id],
  );
  res.json(rows);
}));

router.post('/threads', can('messages.send'), asyncHandler(async (req, res) => {
  const subject = V.str(req.body.subject, { field: 'Subject', required: true, max: 190 });
  const body = V.str(req.body.body, { field: 'Message', required: true });
  const participants = Array.isArray(req.body.participant_ids)
    ? [...new Set(req.body.participant_ids.map(Number).filter(Boolean))] : [];
  if (!participants.length) throw ApiError.unprocessable('Choose at least one person to message');

  if (req.roles.includes('student') || req.roles.includes('guardian')) {
    const staffRows = await db.query(
      `SELECT user_id FROM staff WHERE user_id IN (${participants.map(() => '?').join(',')})`, participants,
    );
    if (staffRows.length !== participants.length) {
      throw ApiError.forbidden('You can only message members of staff');
    }
  }

  const threadId = await db.tx(async (t) => {
    const r = await t.exec(
      'INSERT INTO message_threads (subject, created_by, last_message_at) VALUES (?,?,NOW())',
      [subject, req.user.id],
    );
    for (const uid of [...new Set([...participants, req.user.id])]) {
      await t.exec('INSERT IGNORE INTO thread_participants (thread_id, user_id) VALUES (?,?)', [r.insertId, uid]);
    }
    await t.exec('INSERT INTO messages (thread_id, sender_id, body) VALUES (?,?,?)', [r.insertId, req.user.id, body]);
    await t.exec('UPDATE thread_participants SET last_read_at = NOW() WHERE thread_id = ? AND user_id = ?',
      [r.insertId, req.user.id]);
    return r.insertId;
  });

  notify.push(participants, {
    kind: 'message',
    title: `New message from ${req.user.full_name}`,
    body: subject,
    link: `/messages/${threadId}`,
  }).catch(() => {});

  res.status(201).json(await db.one('SELECT * FROM message_threads WHERE id = ?', [threadId]));
}));

router.get('/threads/:id', can('messages.view'), asyncHandler(async (req, res) => {
  const member = await db.one(
    'SELECT * FROM thread_participants WHERE thread_id = ? AND user_id = ?', [req.params.id, req.user.id],
  );
  if (!member) throw ApiError.forbidden('This conversation is not yours');

  const [thread, messages, participants] = await Promise.all([
    db.one('SELECT * FROM message_threads WHERE id = ?', [req.params.id]),
    db.query(
      `SELECT m.*, u.full_name AS sender_name, u.avatar_path FROM messages m
        LEFT JOIN users u ON u.id = m.sender_id WHERE m.thread_id = ? ORDER BY m.created_at`, [req.params.id],
    ),
    db.query(
      `SELECT u.id, u.full_name, u.avatar_path FROM thread_participants p
        JOIN users u ON u.id = p.user_id WHERE p.thread_id = ?`, [req.params.id],
    ),
  ]);

  await db.exec('UPDATE thread_participants SET last_read_at = NOW() WHERE thread_id = ? AND user_id = ?',
    [req.params.id, req.user.id]);

  res.json({ ...thread, messages, participants });
}));

router.post('/threads/:id/reply', can('messages.send'), attachUpload.single('file'), asyncHandler(async (req, res) => {
  const member = await db.one(
    'SELECT * FROM thread_participants WHERE thread_id = ? AND user_id = ?', [req.params.id, req.user.id],
  );
  if (!member) throw ApiError.forbidden('This conversation is not yours');

  const body = V.str(req.body.body, { field: 'Message', required: true });
  await db.tx(async (t) => {
    await t.exec(
      'INSERT INTO messages (thread_id, sender_id, body, attachment_path, attachment_name) VALUES (?,?,?,?,?)',
      [req.params.id, req.user.id, body,
        req.file ? relPath(req.file) : null,
        req.file ? req.file.originalname.slice(0, 255) : null],
    );
    await t.exec('UPDATE message_threads SET last_message_at = NOW() WHERE id = ?', [req.params.id]);
    await t.exec('UPDATE thread_participants SET last_read_at = NOW() WHERE thread_id = ? AND user_id = ?',
      [req.params.id, req.user.id]);
  });

  const others = await db.query(
    'SELECT user_id FROM thread_participants WHERE thread_id = ? AND user_id <> ?', [req.params.id, req.user.id],
  );
  notify.push(others.map((o) => o.user_id), {
    kind: 'message',
    title: `Reply from ${req.user.full_name}`,
    body: body.slice(0, 200),
    link: `/messages/${req.params.id}`,
  }).catch(() => {});

  res.status(201).json({ ok: true });
}));

// =========================================================================
// Academic calendar
// =========================================================================

router.use('/calendar', crudRouter({
  table: 'calendar_events',
  entity: 'calendar_event',
  viewPerm: 'calendar.view',
  managePerm: 'calendar.manage',
  columns: 'calendar_events.*, c.name AS campus_name, u.full_name AS created_by_name',
  fromSql: `FROM calendar_events
            LEFT JOIN campuses c ON c.id = calendar_events.campus_id
            LEFT JOIN users u ON u.id = calendar_events.created_by`,
  searchable: ['calendar_events.title', 'calendar_events.description'],
  filters: { kind: 'calendar_events.kind', campus_id: 'calendar_events.campus_id' },
  orderBy: 'calendar_events.start_date ASC',
  parse: (b, req, isUpdate) => ({
    title: V.str(b.title, { field: 'Title', required: !isUpdate, max: 190 }),
    description: V.str(b.description, { field: 'Description' }),
    kind: V.enum_(b.kind, ['holiday', 'exam', 'event', 'deadline', 'class', 'meeting'],
      { field: 'Kind', fallback: undefined }),
    start_date: V.date(b.start_date, { field: 'Start date', required: !isUpdate }),
    end_date: V.date(b.end_date, { field: 'End date' }),
    start_time: V.time(b.start_time, { field: 'Start time' }),
    end_time: V.time(b.end_time, { field: 'End time' }),
    campus_id: V.int(b.campus_id, { field: 'Campus' }),
    location: V.str(b.location, { field: 'Location', max: 190 }),
    is_public: V.bool(b.is_public, { field: 'Public' }),
    created_by: isUpdate ? undefined : req.user.id,
  }),
}));

// =========================================================================
// Complaints and feedback
// =========================================================================

router.get('/complaints', can('complaints.view', 'complaints.submit'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  const canHandle = req.isSuper || req.permissions.includes('complaints.manage');
  if (!canHandle) { where.push('c.user_id = ?'); params.push(req.user.id); }
  if (req.query.status) { where.push('c.status = ?'); params.push(req.query.status); }
  if (req.query.category) { where.push('c.category = ?'); params.push(req.query.category); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const rows = await db.query(
    `SELECT c.*, CASE WHEN c.is_anonymous = 1 AND ? = 0 THEN NULL ELSE u.full_name END AS submitted_by,
            h.full_name AS handled_by_name
       FROM complaints c
       LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN users h ON h.id = c.handled_by
       ${whereSql} ORDER BY c.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    [canHandle ? 1 : 0, ...params],
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM complaints c${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/complaints', can('complaints.submit'), attachUpload.single('file'), asyncHandler(async (req, res) => {
  const result = await db.exec(
    `INSERT INTO complaints (user_id, category, subject, body, is_anonymous, attachment_path, priority)
     VALUES (?,?,?,?,?,?,?)`,
    [req.user.id,
      V.str(req.body.category, { field: 'Category', max: 80 }) || 'general',
      V.str(req.body.subject, { field: 'Subject', required: true, max: 190 }),
      V.str(req.body.body, { field: 'Details', required: true }),
      V.bool(req.body.is_anonymous, { field: 'Anonymous' }) ?? 0,
      req.file ? relPath(req.file) : null,
      V.enum_(req.body.priority, ['low', 'normal', 'high'], { field: 'Priority', fallback: 'normal' })],
  );

  const handlers = await db.query(
    `SELECT DISTINCT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE r.slug IN ('admin','super_admin')`,
  );
  notify.push(handlers.map((h) => h.user_id), {
    kind: 'complaint',
    title: 'New complaint submitted',
    body: req.body.subject,
    link: '/complaints',
  }).catch(() => {});

  res.status(201).json(await db.one('SELECT * FROM complaints WHERE id = ?', [result.insertId]));
}));

router.put('/complaints/:id', can('complaints.manage'), asyncHandler(async (req, res) => {
  const complaint = await db.one('SELECT * FROM complaints WHERE id = ?', [req.params.id]);
  if (!complaint) throw ApiError.notFound('Complaint not found');

  const status = V.enum_(req.body.status, ['open', 'in_progress', 'resolved', 'closed', 'rejected'], { field: 'Status' });
  await db.exec(
    'UPDATE complaints SET status = COALESCE(?, status), response = COALESCE(?, response), handled_by = ?, handled_at = NOW() WHERE id = ?',
    [status, V.str(req.body.response, { field: 'Response' }), req.user.id, complaint.id],
  );

  if (complaint.user_id) {
    notify.push([complaint.user_id], {
      kind: 'complaint',
      title: `Your complaint was updated`,
      body: `"${complaint.subject}" is now ${status || complaint.status}.`,
      link: '/complaints',
    }).catch(() => {});
  }

  await audit(req, 'complaint.update', 'complaint', complaint.id, { status });
  res.json(await db.one('SELECT * FROM complaints WHERE id = ?', [complaint.id]));
}));

// =========================================================================
// Documents and certificates
// =========================================================================

router.get('/documents', can('documents.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req);
  const where = [];
  const params = [];

  const canManage = req.isSuper || req.permissions.includes('documents.manage');
  if (!canManage) { where.push('(d.owner_user_id = ? OR s.user_id = ?)'); params.push(req.user.id, req.user.id); }
  if (req.query.student_id && canManage) { where.push('d.student_id = ?'); params.push(req.query.student_id); }
  if (req.query.kind) { where.push('d.kind = ?'); params.push(req.query.kind); }

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `FROM documents d
    LEFT JOIN students s ON s.id = d.student_id
    LEFT JOIN users su ON su.id = s.user_id
    LEFT JOIN users iu ON iu.id = d.issued_by`;
  const rows = await db.query(
    `SELECT d.*, su.full_name AS student_name, iu.full_name AS issued_by_name
       ${from}${whereSql} ORDER BY d.created_at DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

router.post('/documents', can('documents.manage'), attachUpload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.badRequest('Choose a file to upload');
  const result = await db.exec(
    `INSERT INTO documents
      (owner_user_id, student_id, staff_id, kind, title, serial_no, file_path, file_name,
       mime_type, file_size, issued_at, issued_by, is_verified, notes)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [V.int(req.body.owner_user_id, { field: 'Owner' }),
      V.int(req.body.student_id, { field: 'Student' }),
      V.int(req.body.staff_id, { field: 'Staff' }),
      V.str(req.body.kind, { field: 'Kind', max: 80 }) || 'other',
      V.str(req.body.title, { field: 'Title', required: true, max: 190 }),
      V.str(req.body.serial_no, { field: 'Serial number', max: 80 }),
      relPath(req.file), req.file.originalname.slice(0, 255),
      req.file.mimetype, req.file.size,
      V.date(req.body.issued_at, { field: 'Issued at' }),
      req.user.id,
      V.bool(req.body.is_verified, { field: 'Verified' }) ?? 0,
      V.str(req.body.notes, { field: 'Notes', max: 255 })],
  );
  await audit(req, 'document.create', 'document', result.insertId);
  res.status(201).json(await db.one('SELECT * FROM documents WHERE id = ?', [result.insertId]));
}));

router.delete('/documents/:id', can('documents.manage'), asyncHandler(async (req, res) => {
  const doc = await db.one('SELECT * FROM documents WHERE id = ?', [req.params.id]);
  if (!doc) throw ApiError.notFound('Document not found');
  await db.exec('DELETE FROM documents WHERE id = ?', [doc.id]);
  removeFile(doc.file_path);
  res.json({ ok: true });
}));

// =========================================================================
// Internships and projects
// =========================================================================

router.use('/internships', crudRouter({
  table: 'internships',
  entity: 'internship',
  viewPerm: 'internships.view',
  managePerm: 'internships.manage',
  columns: 'internships.*, u.full_name AS student_name, s.admission_no, sup.full_name AS supervisor_name',
  fromSql: `FROM internships
            JOIN students s ON s.id = internships.student_id
            JOIN users u ON u.id = s.user_id
            LEFT JOIN users sup ON sup.id = internships.supervisor_id`,
  searchable: ['internships.title', 'internships.organization', 'u.full_name'],
  filters: { student_id: 'internships.student_id', status: 'internships.status', kind: 'internships.kind' },
  orderBy: 'internships.id DESC',
  scope: (req) => (req.roles.includes('student')
    ? { sql: 's.user_id = ?', params: [req.user.id] }
    : null),
  parse: (b, req, isUpdate) => ({
    student_id: V.int(b.student_id, { field: 'Student', required: !isUpdate }),
    title: V.str(b.title, { field: 'Title', required: !isUpdate, max: 190 }),
    kind: V.enum_(b.kind, ['internship', 'project', 'research', 'thesis'], { field: 'Kind', fallback: undefined }),
    organization: V.str(b.organization, { field: 'Organisation', max: 190 }),
    supervisor_id: V.int(b.supervisor_id, { field: 'Supervisor' }),
    external_supervisor: V.str(b.external_supervisor, { field: 'External supervisor', max: 150 }),
    start_date: V.date(b.start_date, { field: 'Start date' }),
    end_date: V.date(b.end_date, { field: 'End date' }),
    description: V.str(b.description, { field: 'Description' }),
    marks: V.num(b.marks, { field: 'Marks', min: 0, max: 1000 }),
    status: V.enum_(b.status, ['proposed', 'approved', 'ongoing', 'submitted', 'evaluated', 'rejected'],
      { field: 'Status', fallback: undefined }),
  }),
}));

module.exports = router;
