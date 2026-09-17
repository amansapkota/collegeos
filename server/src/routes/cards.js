'use strict';
const express = require('express');
const crypto = require('crypto');
const db = require('../config/db');
const cards = require('../services/cards');
const qr = require('../services/qr');
const template = require('../services/cardTemplate');
const layout = require('../services/cardLayout');
const ai = require('../services/ai');
const fs = require('fs');
const { z } = require('zod');
const { makeUploader, relPath, IMAGE_TYPES } = require('../middleware/upload');
const settings = require('../services/settings');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { V } = require('../utils/validate');
const { resolveStudent } = require('../utils/scope');

const router = express.Router();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Everything the browser needs to draw the same card the PDF prints - never
// the uid itself, only the QR path generated from it.
function cardView(card, tpl) {
  const type = card.holder_type === 'staff' ? 'staff' : 'student';
  const { uid, ...safe } = card;
  return {
    ...safe,
    qr: tpl.show_qr ? qr.svgPath(cards.payloadFor(uid)) : null,
    front: template.linesFor(card, tpl.front_fields[type]),
    back: template.linesFor(card, tpl.back_fields[type]),
    editable: template.FIELDS[type]
      .filter((f) => f.editable)
      .map((f) => ({ ...f, value: template.valueFor(card, f.key), raw: rawValue(card, f) })),
  };
}

// The value as it sits in the database, for the edit form (the display value
// is formatted for reading and would not round-trip).
function rawValue(card, field) {
  if (field.table === 'users') return card[field.column] ?? '';
  if (field.table === 'students') {
    const map = { address_current: card.address_current, dob: card.dob };
    const v = field.column in map ? map[field.column] : card[field.column];
    return field.type === 'date' && v ? String(v).slice(0, 10) : (v ?? '');
  }
  if (field.table === 'staff') {
    const map = { dob: card.staff_dob, address: card.staff_address, join_date: card.join_date };
    const v = field.column in map ? map[field.column] : card[field.column];
    return field.type === 'date' && v ? String(v).slice(0, 10) : (v ?? '');
  }
  return '';
}

// A student (or a guardian, for the child they are viewing) sees their own
// card and can print it themselves. No card permission is involved: the scope
// helper decides whose record this is.
router.get('/mine', asyncHandler(async (req, res) => {
  const student = await resolveStudent(req, req.query.student_id);
  const card = await db.one(
    `SELECT c.id, c.serial, c.status, c.issue_no, c.valid_until, c.issued_at, c.last_used_at, c.uid
       FROM id_cards c WHERE c.student_id = ? AND c.status = 'active' ORDER BY c.id DESC LIMIT 1`,
    [student.id],
  );
  if (!card) return res.json({ card: null });
  const tpl = await template.load(settings);
  const full = await cards.getById(card.id);
  const view = cardView(full, tpl);
  return res.json({ card: { ...view, editable: undefined }, template: tpl });
}));

// --- Student ID cards ------------------------------------------------------

// The students list, each with their current card (or none) so the office can
// see at a glance who still has to be issued one.
router.get('/', can('idcards.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req, 50);
  const where = ["s.status = 'active'"];
  const params = [];
  if (req.query.q) {
    where.push('(u.full_name LIKE ? OR s.admission_no LIKE ? OR c.serial LIKE ?)');
    const like = `%${req.query.q}%`;
    params.push(like, like, like);
  }
  if (req.query.program_id) { where.push('s.program_id = ?'); params.push(req.query.program_id); }
  if (req.query.section_id) { where.push('s.section_id = ?'); params.push(req.query.section_id); }
  if (req.query.batch_id) { where.push('s.batch_id = ?'); params.push(req.query.batch_id); }
  if (req.query.state === 'issued') where.push('c.id IS NOT NULL');
  if (req.query.state === 'missing') where.push('c.id IS NULL');

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const from = `
      FROM students s
      JOIN users u ON u.id = s.user_id
      LEFT JOIN id_cards c ON c.student_id = s.id AND c.status = 'active'
      LEFT JOIN programs p ON p.id = s.program_id
      LEFT JOIN sections sec ON sec.id = s.section_id
      ${whereSql}`;

  const rows = await db.query(
    `SELECT s.id AS student_id, s.admission_no, s.roll_no, u.full_name, u.avatar_path,
            p.name AS program_name, sec.name AS section_name,
            c.id AS card_id, c.serial, c.status AS card_status, c.issue_no,
            c.nfc_uid, c.valid_until, c.issued_at, c.last_used_at
       ${from}
      ORDER BY u.full_name LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}`, params);
  const stats = await db.one(
    `SELECT COUNT(*) AS students,
            SUM(c.id IS NOT NULL) AS issued
       FROM students s LEFT JOIN id_cards c ON c.student_id = s.id AND c.status = 'active'
      WHERE s.status = 'active'`,
  );
  res.json({
    data: rows,
    page,
    limit,
    total: Number(count.total),
    summary: { students: Number(stats.students), issued: Number(stats.issued || 0) },
  });
}));

// Issue or reissue. Reissuing retires the old card, so a lost card stops
// opening anything the moment the replacement is printed.
router.post('/issue', can('idcards.manage'), asyncHandler(async (req, res) => {
  const holderType = V.enum_(req.body.holder_type, ['student', 'staff'], { field: 'Card holder', fallback: 'student' }) || 'student';
  const raw = Array.isArray(req.body.holder_ids) ? req.body.holder_ids
    : Array.isArray(req.body.student_ids) ? req.body.student_ids
      : [req.body.holder_id !== undefined ? req.body.holder_id : req.body.student_id];
  const holderIds = raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
  if (!holderIds.length) throw ApiError.unprocessable('Choose at least one person');
  if (holderIds.length > 500) throw ApiError.unprocessable('Issue at most 500 cards at a time');
  const validUntil = req.body.valid_until ? V.date(req.body.valid_until, { field: 'Valid until' }) : null;

  const issued = [];
  const failed = [];
  for (const id of holderIds) {
    // Sequential on purpose: the serial counter must not race itself.
    // eslint-disable-next-line no-await-in-loop
    const out = await cards.issue(id, { holderType, issuedBy: req.user.id, validUntil });
    if (out.error) failed.push({ holder_id: id, error: out.error });
    else issued.push({ holder_id: id, student_id: holderType === 'student' ? id : null, ...out });
  }
  await audit(req, 'idcard.issue', holderType, holderIds.join(','), { count: issued.length });
  res.status(201).json({ issued: issued.length, failed, cards: issued });
}));

// The staff list with their current card, mirroring the student view.
router.get('/staff', can('idcards.view'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req, 50);
  const where = ["t.status IN ('active','on_leave')"];
  const params = [];
  if (req.query.q) {
    where.push('(u.full_name LIKE ? OR t.employee_id LIKE ? OR c.serial LIKE ?)');
    const like = `%${req.query.q}%`;
    params.push(like, like, like);
  }
  if (req.query.state === 'issued') where.push('c.id IS NOT NULL');
  if (req.query.state === 'missing') where.push('c.id IS NULL');

  const from = `
      FROM staff t
      JOIN users u ON u.id = t.user_id
      LEFT JOIN id_cards c ON c.staff_id = t.id AND c.status = 'active'
      LEFT JOIN departments d ON d.id = t.department_id
      WHERE ${where.join(' AND ')}`;

  const rows = await db.query(
    `SELECT t.id AS staff_id, t.employee_id, t.designation, t.staff_type,
            u.full_name, u.avatar_path, d.name AS department_name,
            c.id AS card_id, c.serial, c.status AS card_status, c.issue_no,
            c.nfc_uid, c.valid_until, c.issued_at, c.last_used_at
       ${from}
      ORDER BY u.full_name LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total ${from}`, params);
  const stats = await db.one(
    `SELECT COUNT(*) AS people, SUM(c.id IS NOT NULL) AS issued
       FROM staff t LEFT JOIN id_cards c ON c.staff_id = t.id AND c.status = 'active'
      WHERE t.status IN ('active','on_leave')`,
  );
  res.json({
    data: rows,
    page,
    limit,
    total: Number(count.total),
    summary: { students: Number(stats.people), issued: Number(stats.issued || 0) },
  });
}));

// Live board: what the readers have seen today, newest first, plus a count of
// who is currently inside according to the staff clock.
router.get('/live', can('attendance.report'), asyncHandler(async (req, res) => {
  const since = req.query.since ? Number(req.query.since) : 0;
  const rows = await db.query(
    `SELECT ck.id, ck.result, ck.created_at, ck.source,
            COALESCE(su.full_name, tu.full_name) AS name,
            COALESCE(s.admission_no, t.employee_id) AS ref,
            CASE WHEN ck.staff_id IS NOT NULL THEN 'staff' ELSE 'student' END AS who,
            c.code AS course_code, r.name AS room_name, d.name AS device_name
       FROM attendance_checkins ck
       LEFT JOIN students s ON s.id = ck.student_id
       LEFT JOIN users su ON su.id = s.user_id
       LEFT JOIN staff t ON t.id = ck.staff_id
       LEFT JOIN users tu ON tu.id = t.user_id
       LEFT JOIN course_offerings o ON o.id = ck.offering_id
       LEFT JOIN courses c ON c.id = o.course_id
       LEFT JOIN attendance_devices d ON d.id = ck.device_id
       LEFT JOIN rooms r ON r.id = d.room_id
      WHERE ck.created_at >= CURDATE() AND ck.id > ?
      ORDER BY ck.id DESC LIMIT 40`, [since],
  );
  const totals = await db.one(
    `SELECT
       SUM(result IN ('present','late')) AS students_marked,
       SUM(result = 'checked_in') AS staff_in,
       SUM(result = 'checked_out') AS staff_out,
       SUM(result NOT IN ('present','late','checked_in','checked_out','duplicate')) AS refused
     FROM attendance_checkins WHERE created_at >= CURDATE()`,
  );
  const onSite = await db.one(
    'SELECT COUNT(*) AS n FROM staff_attendance WHERE work_date = CURDATE() AND check_in IS NOT NULL AND check_out IS NULL',
  );
  res.json({
    data: rows,
    lastId: rows.length ? rows[0].id : since,
    totals: {
      studentsMarked: Number(totals.students_marked || 0),
      staffIn: Number(totals.staff_in || 0),
      staffOut: Number(totals.staff_out || 0),
      refused: Number(totals.refused || 0),
      staffOnSite: Number(onSite.n || 0),
    },
  });
}));

router.patch('/:id', can('idcards.manage'), asyncHandler(async (req, res) => {
  const card = await cards.getById(req.params.id);
  if (!card) throw ApiError.notFound('Card not found');

  if (req.body.status !== undefined) {
    const status = V.enum_(req.body.status, ['active', 'lost', 'revoked'], { field: 'Status', required: true });
    await cards.setStatus(card.id, status, { revoke: status !== 'active' });
    await audit(req, 'idcard.status', 'id_card', card.id, { status });
  }
  if (req.body.nfc_uid !== undefined) {
    const out = await cards.setNfc(card.id, req.body.nfc_uid);
    if (out.error) throw ApiError.unprocessable(out.error);
    await audit(req, 'idcard.nfc', 'id_card', card.id, {});
  }
  const updated = await cards.getById(card.id);
  res.json({ ok: true, card: cardView(updated, await template.load(settings)) });
}));

// History for one student: every card ever issued to them.
router.get('/student/:id', can('idcards.view'), asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT c.*, u.full_name AS issued_by_name FROM id_cards c
       LEFT JOIN users u ON u.id = c.issued_by
      WHERE c.student_id = ? ORDER BY c.id DESC`, [req.params.id],
  );
  res.json({ data: rows });
}));

// One card's printable detail, including the QR exactly as it is printed.
router.get('/:id/preview', can('idcards.view'), asyncHandler(async (req, res) => {
  const card = await cards.getById(req.params.id);
  if (!card) throw ApiError.notFound('Card not found');
  const tpl = await template.load(settings);
  res.json({ ...cardView(card, tpl), template: tpl });
}));

// --- Card template ---------------------------------------------------------

// What can go on a card, and what this college has chosen. The editor, the
// preview and the PDF all read this, so none of them can drift.
router.get('/template', can('idcards.view'), asyncHandler(async (req, res) => {
  res.json({
    fields: template.FIELDS,
    defaults: template.DEFAULTS,
    sizes: Object.values(layout.SIZES),
    blockTypes: layout.BLOCK_TYPES,
    template: await template.load(settings),
  });
}));

router.put('/template', can('idcards.manage'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const known = (type) => new Set(template.FIELDS[type].map((f) => f.key));

  const keys = (value, type, where) => {
    if (!Array.isArray(value)) return undefined;
    const allowed = known(type);
    // Unknown keys are dropped rather than rejected: a field removed from the
    // catalogue later should not make a saved template unsaveable. But a list
    // that was asking for something and ends up empty would silently print a
    // card with no details on it, so that is refused instead.
    const kept = [...new Set(value.filter((k) => allowed.has(k)))].slice(0, 8);
    if (value.length && !kept.length) {
      throw ApiError.unprocessable(`None of those ${where} fields exist for a ${type} card`);
    }
    return kept;
  };

  const updates = {};
  if (body.two_sided !== undefined) updates['idcard.two_sided'] = !!body.two_sided;
  if (body.show_photo !== undefined) updates['idcard.show_photo'] = !!body.show_photo;
  if (body.show_qr !== undefined) updates['idcard.show_qr'] = !!body.show_qr;
  if (body.accent !== undefined) {
    const accent = V.str(body.accent, { field: 'Accent colour', max: 9 });
    if (accent && !/^#[0-9a-f]{6}$/i.test(accent)) throw ApiError.unprocessable('Accent colour must look like #0B58E0');
    updates['idcard.accent'] = accent || template.DEFAULTS.accent;
  }
  if (body.signatory !== undefined) updates['idcard.signatory'] = V.str(body.signatory, { field: 'Signatory', max: 60 }) || '';
  if (body.back_note !== undefined) updates['idcard.back_note'] = V.str(body.back_note, { field: 'Back note', max: 400 }) || '';

  for (const type of ['student', 'staff']) {
    const front = keys(body.front_fields && body.front_fields[type], type, 'front');
    const back = keys(body.back_fields && body.back_fields[type], type, 'back');
    if (front) updates[`idcard.front_fields_${type}`] = front;
    if (back) updates[`idcard.back_fields_${type}`] = back;
  }

  if (body.size !== undefined) {
    const key = String(body.size);
    if (key !== 'custom' && !layout.SIZES[key]) throw ApiError.unprocessable('That card size is not one we can print');
    updates['idcard.size'] = key;
    if (key === 'custom') {
      const w = Number(body.custom_size && body.custom_size.w);
      const h = Number(body.custom_size && body.custom_size.h);
      if (!(w >= 40 && w <= 150 && h >= 40 && h <= 150)) {
        throw ApiError.unprocessable('A custom card must be between 40 mm and 150 mm on each side');
      }
      updates['idcard.custom_size'] = { w, h };
    }
  }

  // The canvas sends whole layouts. They are filtered before they are stored,
  // so nothing that cannot be drawn can be saved.
  for (const side of ['front', 'back']) {
    for (const type of ['student', 'staff']) {
      const incoming = body.layout && body.layout[side] && body.layout[side][type];
      if (incoming === undefined) continue;
      const clean = layout.sanitise(incoming, type);
      if (!clean) throw ApiError.unprocessable('That layout could not be read');
      if (!clean.length) throw ApiError.unprocessable('A card needs at least one thing on it');
      updates[`idcard.layout_${side}_${type}`] = clean;
    }
  }

  if (!Object.keys(updates).length) throw ApiError.badRequest('Nothing to save');
  for (const [key, value] of Object.entries(updates)) {
    await settings.set(key, value);
  }
  await audit(req, 'idcard.template', 'settings', null, { keys: Object.keys(updates) });
  res.json({ ok: true, template: await template.load(settings) });
}));

// The details printed on one person's card. Editing here writes to the
// student or staff record itself, so the card and the record never disagree.
router.put('/:id/details', can('idcards.manage'), asyncHandler(async (req, res) => {
  const card = await cards.getById(req.params.id);
  if (!card) throw ApiError.notFound('Card not found');
  const type = card.holder_type === 'staff' ? 'staff' : 'student';
  const editable = template.FIELDS[type].filter((f) => f.editable);

  const byTable = { users: {}, students: {}, staff: {} };
  for (const field of editable) {
    if (req.body[field.key] === undefined) continue;
    const raw = req.body[field.key];
    let value;
    if (field.type === 'date') value = raw ? V.date(raw, { field: field.label }) : null;
    else if (field.key === 'email') value = V.email(raw, { field: field.label });
    else value = V.str(raw, { field: field.label, max: 255 });
    byTable[field.table][field.column] = value === undefined ? null : value;
  }

  const ids = {
    users: card.holder_type === 'staff' ? null : null,
    students: card.student_id,
    staff: card.staff_id,
  };
  // The user row is reached through whichever record this card belongs to.
  const owner = await db.one(
    card.holder_type === 'staff'
      ? 'SELECT user_id FROM staff WHERE id = ?'
      : 'SELECT user_id FROM students WHERE id = ?',
    [card.holder_type === 'staff' ? card.staff_id : card.student_id],
  );
  ids.users = owner ? owner.user_id : null;

  const changed = [];
  for (const [table, columns] of Object.entries(byTable)) {
    const entries = Object.entries(columns);
    if (!entries.length || !ids[table]) continue;
    const sql = `UPDATE ${table} SET ${entries.map(([c]) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`;
    await db.exec(sql, [...entries.map(([, v]) => v), ids[table]]);
    changed.push(...entries.map(([c]) => `${table}.${c}`));
  }
  if (!changed.length) throw ApiError.badRequest('Nothing to update');

  await audit(req, 'idcard.details', 'id_card', card.id, { fields: changed });
  const updated = await cards.getById(card.id);
  const tpl = await template.load(settings);
  res.json({ ok: true, card: cardView(updated, tpl) });
}));

// Artwork for the back of a card, or the front. Colleges that already have a
// designed card can put the design itself here and position the details over
// it, which is closer to how a card is really made than rebuilding it block
// by block.
const cardBgUpload = makeUploader('cardbg', { allow: IMAGE_TYPES, maxMb: 6 });

router.post('/template/background', can('idcards.manage'), cardBgUpload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw ApiError.unprocessable('Choose an image');
  const side = V.enum_(req.body.side, ['front', 'back'], { field: 'Side', fallback: 'front' }) || 'front';
  const rel = relPath(req.file);
  await settings.set(`idcard.bg_${side}`, rel);
  await audit(req, 'idcard.background', 'settings', null, { side });
  res.json({ ok: true, side, path: rel, template: await template.load(settings) });
}));

router.delete('/template/background/:side', can('idcards.manage'), asyncHandler(async (req, res) => {
  const side = V.enum_(req.params.side, ['front', 'back'], { field: 'Side', required: true });
  await settings.set(`idcard.bg_${side}`, null);
  await audit(req, 'idcard.background_removed', 'settings', null, { side });
  res.json({ ok: true, template: await template.load(settings) });
}));

// Read a college's existing card and propose a matching design.
//
// Colleges already have a card their students recognise. Rather than make
// them rebuild it by hand, the picture is read and turned into the same
// template the designer edits - which they then review and save, or discard.
// Nothing is applied automatically.
const cardImageUpload = makeUploader('cardrefs', { allow: IMAGE_TYPES, maxMb: 6 });

const CardDesignSchema = z.object({
  accent: z.string().describe('The dominant colour of the card header or border, as #rrggbb'),
  two_sided: z.boolean().describe('True only if the picture clearly shows a back side as well as a front'),
  show_photo: z.boolean().describe('Whether a photograph of the holder appears on the card'),
  show_qr: z.boolean().describe('Whether a QR code or barcode appears on the card'),
  signatory: z.string().describe('The title under any signature line, such as Principal. Empty string if there is none'),
  back_note: z.string().describe('Any terms or instructions printed in small type. Empty string if there are none'),
  front_fields: z.array(z.string()).describe('Field keys visible on the front, from the allowed list, in the order shown'),
  back_fields: z.array(z.string()).describe('Field keys visible on the back, from the allowed list'),
  notes: z.string().describe('One short sentence on anything in the design that this system cannot reproduce'),
});

router.post(
  '/template/from-image',
  can('idcards.manage'),
  cardImageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.unprocessable('Choose a picture of the card');
    const holderType = V.enum_(req.body.holder_type, ['student', 'staff'], { field: 'Card holder', fallback: 'student' }) || 'student';
    const allowed = template.FIELDS[holderType].map((f) => `${f.key} (${f.label})`).join(', ');

    let buffer;
    try {
      buffer = fs.readFileSync(req.file.path);
    } finally {
      // The picture is only needed for this one call.
      fs.unlink(req.file.path, () => {});
    }

    const proposal = await ai.structured(req, 'idcard_design', {
      system: 'You read a photograph or scan of an identity card and describe its design so it can be '
        + 'recreated. Report only what is visible. Where the card shows a detail this system has no '
        + 'field for, leave it out and mention it in notes rather than inventing a field.',
      content: [
        {
          type: 'image',
          source: { type: 'base64', media_type: req.file.mimetype, data: buffer.toString('base64') },
        },
        {
          type: 'text',
          text: `Describe this ${holderType} ID card as a design.\n\n`
            + `Field keys you may use: ${allowed}.\n\n`
            + 'Use at most 3 front fields and 6 back fields. If only one side is shown, set two_sided '
            + 'to false and leave back_fields empty. Give accent as the strongest colour of the header '
            + 'band, or of the border if there is no band.',
        },
      ],
      schema: CardDesignSchema,
      maxTokens: 2000,
    });

    // The model is told which keys exist, but the template is still filtered
    // here: a proposal must not be able to introduce a field the card cannot
    // render.
    const known = new Set(template.FIELDS[holderType].map((f) => f.key));
    const clean = (list, limit) => [...new Set((list || []).filter((k) => known.has(k)))].slice(0, limit);
    const accent = /^#[0-9a-f]{6}$/i.test(String(proposal.accent || '')) ? proposal.accent : template.DEFAULTS.accent;

    const current = await template.load(settings);
    await audit(req, 'idcard.design_from_image', 'settings', null, { holderType });

    res.json({
      proposal: {
        ...current,
        accent,
        two_sided: !!proposal.two_sided,
        show_photo: !!proposal.show_photo,
        show_qr: !!proposal.show_qr,
        signatory: String(proposal.signatory || '').slice(0, 60),
        back_note: String(proposal.back_note || '').slice(0, 400),
        front_fields: {
          ...current.front_fields,
          [holderType]: clean(proposal.front_fields, 3).length ? clean(proposal.front_fields, 3) : current.front_fields[holderType],
        },
        back_fields: {
          ...current.back_fields,
          [holderType]: clean(proposal.back_fields, 6),
        },
      },
      notes: String(proposal.notes || ''),
      dropped: (proposal.front_fields || []).concat(proposal.back_fields || []).filter((k) => !known.has(k)),
    });
  }),
);

// --- Check-in devices ------------------------------------------------------

router.get('/devices/list', can('devices.view'), asyncHandler(async (req, res) => {
  const rows = await db.query(
    `SELECT d.*, r.name AS room_name, c.name AS campus_name,
            (SELECT COUNT(*) FROM attendance_checkins ck
              WHERE ck.device_id = d.id AND ck.created_at >= CURDATE()) AS taps_today
       FROM attendance_devices d
       LEFT JOIN rooms r ON r.id = d.room_id
       LEFT JOIN campuses c ON c.id = d.campus_id
      ORDER BY d.name`,
  );
  res.json({ data: rows });
}));

// The token is shown once, here, and stored only as a hash: losing it means
// rotating it, never reading it back.
router.post('/devices', can('devices.manage'), asyncHandler(async (req, res) => {
  const name = V.str(req.body.name, { field: 'Device name', required: true, max: 120 });
  const roomId = V.int(req.body.room_id, { field: 'Room' }) || null;
  const campusId = V.int(req.body.campus_id, { field: 'Campus' }) || null;
  const token = `acd_${crypto.randomBytes(24).toString('base64url')}`;
  const result = await db.exec(
    'INSERT INTO attendance_devices (name, token_hash, room_id, campus_id, created_by) VALUES (?,?,?,?,?)',
    [name, sha256(token), roomId, campusId, req.user.id],
  );
  await audit(req, 'device.create', 'attendance_device', result.insertId, { name });
  res.status(201).json({ id: result.insertId, name, token });
}));

router.post('/devices/:id/rotate', can('devices.manage'), asyncHandler(async (req, res) => {
  const device = await db.one('SELECT * FROM attendance_devices WHERE id = ?', [req.params.id]);
  if (!device) throw ApiError.notFound('Device not found');
  const token = `acd_${crypto.randomBytes(24).toString('base64url')}`;
  await db.exec('UPDATE attendance_devices SET token_hash = ? WHERE id = ?', [sha256(token), device.id]);
  await audit(req, 'device.rotate', 'attendance_device', device.id, {});
  res.json({ id: device.id, name: device.name, token });
}));

router.patch('/devices/:id', can('devices.manage'), asyncHandler(async (req, res) => {
  const device = await db.one('SELECT * FROM attendance_devices WHERE id = ?', [req.params.id]);
  if (!device) throw ApiError.notFound('Device not found');
  const fields = [];
  const params = [];
  if (req.body.name !== undefined) { fields.push('name = ?'); params.push(V.str(req.body.name, { field: 'Name', required: true, max: 120 })); }
  if (req.body.room_id !== undefined) { fields.push('room_id = ?'); params.push(V.int(req.body.room_id, { field: 'Room' })); }
  if (req.body.status !== undefined) { fields.push('status = ?'); params.push(V.enum_(req.body.status, ['active', 'disabled'], { field: 'Status', required: true })); }
  if (!fields.length) throw ApiError.badRequest('Nothing to update');
  params.push(device.id);
  await db.exec(`UPDATE attendance_devices SET ${fields.join(', ')} WHERE id = ?`, params);
  await audit(req, 'device.update', 'attendance_device', device.id, {});
  res.json({ ok: true });
}));

router.delete('/devices/:id', can('devices.manage'), asyncHandler(async (req, res) => {
  const result = await db.exec('DELETE FROM attendance_devices WHERE id = ?', [req.params.id]);
  if (!result.affectedRows) throw ApiError.notFound('Device not found');
  await audit(req, 'device.delete', 'attendance_device', req.params.id, {});
  res.json({ ok: true });
}));

// --- Check-in log ----------------------------------------------------------

router.get('/checkins', can('attendance.report'), asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req, 50);
  const where = [];
  const params = [];
  if (req.query.result) { where.push('ck.result = ?'); params.push(req.query.result); }
  if (req.query.device_id) { where.push('ck.device_id = ?'); params.push(req.query.device_id); }
  if (req.query.date) { where.push('DATE(ck.created_at) = ?'); params.push(V.date(req.query.date, { field: 'Date' })); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const rows = await db.query(
    `SELECT ck.*, u.full_name AS student_name, s.admission_no, d.name AS device_name,
            c.code AS course_code, su.full_name AS scanned_by_name
       FROM attendance_checkins ck
       LEFT JOIN students s ON s.id = ck.student_id
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN attendance_devices d ON d.id = ck.device_id
       LEFT JOIN course_offerings o ON o.id = ck.offering_id
       LEFT JOIN courses c ON c.id = o.course_id
       LEFT JOIN users su ON su.id = ck.scanned_by
       ${whereSql}
      ORDER BY ck.id DESC LIMIT ${limit} OFFSET ${offset}`, params,
  );
  const count = await db.one(`SELECT COUNT(*) AS total FROM attendance_checkins ck ${whereSql}`, params);
  res.json({ data: rows, page, limit, total: Number(count.total) });
}));

module.exports = router;
