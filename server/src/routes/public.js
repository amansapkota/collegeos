'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../config/db');
const { asyncHandler } = require('../utils/http');
const { V } = require('../utils/validate');
const mail = require('../services/mail');
const notify = require('../services/notify');

// Endpoints the public product page calls with no session.
const router = express.Router();

// A real person asks for a demo once; this only has to stop a script.
const demoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests from this network. Please try again in an hour or email us directly.' },
});

const LEADS_EMAIL = process.env.LEADS_EMAIL || 'mail@astracloud.host';

router.post('/demo-request', demoLimiter, asyncHandler(async (req, res) => {
  const b = req.body || {};

  // Honeypot: the field is hidden from people, so anything in it is a bot.
  // Answer as if it worked so the bot learns nothing.
  if (b.website) return res.status(201).json({ ok: true });

  const lead = {
    full_name: V.str(b.full_name, { field: 'Your name', required: true, max: 150 }),
    email: V.email(b.email, { field: 'Email', required: true }),
    phone: V.str(b.phone, { field: 'Phone', max: 40 }),
    institution: V.str(b.institution, { field: 'Institution', required: true, max: 200 }),
    role_title: V.str(b.role_title, { field: 'Your role', max: 120 }),
    student_count: V.str(b.student_count, { field: 'Number of students', max: 40 }),
    message: V.str(b.message, { field: 'Message', max: 2000 }),
  };

  const { insertId } = await db.exec(
    `INSERT INTO demo_requests
       (full_name, email, phone, institution, role_title, student_count, message, ip, user_agent)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [lead.full_name, lead.email, lead.phone, lead.institution, lead.role_title,
      lead.student_count, lead.message, req.ip, String(req.get('user-agent') || '').slice(0, 255)],
  );

  // The request is saved before anyone is told, so a dead mail server or
  // push service can never lose a lead.
  const esc = mail.escapeHtml;
  const rows = [
    ['Name', lead.full_name], ['Email', lead.email], ['Phone', lead.phone],
    ['Institution', lead.institution], ['Role', lead.role_title],
    ['Students', lead.student_count], ['Message', lead.message],
  ].filter(([, v]) => v);
  mail.send({
    to: LEADS_EMAIL,
    subject: `Demo request: ${lead.institution}`,
    title: 'New demo request',
    template: 'demo_request',
    html: `<table cellpadding="6" style="border-collapse:collapse">${rows
      .map(([k, v]) => `<tr><td style="color:#66718a;vertical-align:top">${k}</td><td>${esc(v).replace(/\n/g, '<br>')}</td></tr>`)
      .join('')}</table>`,
  }).catch(() => {});

  db.query(
    "SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.slug = 'super_admin'",
  ).then((admins) => notify.push(admins.map((a) => a.user_id), {
    kind: 'demo_request',
    title: `Demo request from ${lead.institution}`,
    body: `${lead.full_name} · ${lead.email}`,
    link: '/settings/demo-requests',
  })).catch((err) => console.error('[public] demo notify failed', err.message));

  res.status(201).json({ ok: true, id: insertId });
}));

module.exports = router;
