'use strict';
const nodemailer = require('nodemailer');
const env = require('../config/env');
const db = require('../config/db');

let transport = null;
function getTransport() {
  if (!env.mail.enabled || !env.mail.host) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: env.mail.host,
      port: env.mail.port,
      secure: env.mail.secure,
      auth: env.mail.user ? { user: env.mail.user, pass: env.mail.pass } : undefined,
      tls: { rejectUnauthorized: false },
      pool: true,
      maxConnections: 1,
      maxMessages: 50,
    });
  }
  return transport;
}

const BRAND = env.institution;

function layout(title, bodyHtml) {
  return `<!doctype html><html><body style="margin:0;padding:0;background:#0f1115;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f1115;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#171a21;border:1px solid #262b36;border-radius:14px;overflow:hidden;">
        <tr><td style="padding:24px 28px;border-bottom:1px solid #262b36;">
          <img src="${BRAND.logoUrl}" alt="${escapeHtml(BRAND.name)}" height="32" style="height:32px;display:block;border:0;">
        </td></tr>
        <tr><td style="padding:28px;color:#dfe3ea;font-size:15px;line-height:1.6;">
          <h1 style="margin:0 0 16px;font-size:19px;color:#ffffff;font-weight:600;">${escapeHtml(title)}</h1>
          ${bodyHtml}
        </td></tr>
        <tr><td style="padding:18px 28px;border-top:1px solid #262b36;color:#7b8394;font-size:12px;">
          ${escapeHtml(BRAND.name)} &middot; sent by ${escapeHtml(env.appName)}<br>
          <a href="${env.appUrl}" style="color:#6aa3ff;text-decoration:none;">${escapeHtml(env.appUrl)}</a>
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function button(label, href) {
  return `<p style="margin:24px 0;"><a href="${href}" style="display:inline-block;background:#3b82f6;color:#fff;text-decoration:none;padding:11px 22px;border-radius:8px;font-weight:600;font-size:14px;">${escapeHtml(label)}</a></p>`;
}

// Sending is best-effort and always logged. A dead SMTP box must never stop an
// admission from being saved, so callers do not await the delivery result.
async function send({ to, subject, title, html, template }) {
  const logId = await db.exec(
    'INSERT INTO email_log (to_email, subject, template, status) VALUES (?, ?, ?, ?)',
    [to, subject, template || null, 'queued'],
  ).then((r) => r.insertId).catch(() => null);

  const tx = getTransport();
  if (!tx) {
    if (logId) {
      await db.exec('UPDATE email_log SET status = ?, error = ? WHERE id = ?',
        ['failed', 'Mail is not configured on this server', logId]).catch(() => {});
    }
    return { ok: false, reason: 'mail_disabled' };
  }

  try {
    await tx.sendMail({ from: env.mail.from, to, subject, html: layout(title || subject, html) });
    if (logId) {
      await db.exec('UPDATE email_log SET status = ?, sent_at = NOW() WHERE id = ?', ['sent', logId]).catch(() => {});
    }
    return { ok: true };
  } catch (err) {
    console.error('[mail] send failed to', to, err.message);
    if (logId) {
      await db.exec('UPDATE email_log SET status = ?, error = ? WHERE id = ?',
        ['failed', String(err.message).slice(0, 500), logId]).catch(() => {});
    }
    return { ok: false, reason: err.message };
  }
}

const templates = {
  welcome({ to, name, username, password, portal }) {
    return send({
      to,
      template: 'welcome',
      subject: `Your ${BRAND.name} account is ready`,
      title: `Welcome, ${name}`,
      html: `<p>An account has been created for you on the ${escapeHtml(BRAND.name)} portal.</p>
        <table cellpadding="0" cellspacing="0" style="margin:18px 0;border-collapse:collapse;font-size:14px;">
          <tr><td style="padding:6px 16px 6px 0;color:#7b8394;">Portal</td><td style="padding:6px 0;color:#fff;">${escapeHtml(portal || 'Student')}</td></tr>
          <tr><td style="padding:6px 16px 6px 0;color:#7b8394;">Username</td><td style="padding:6px 0;color:#fff;font-family:monospace;">${escapeHtml(username)}</td></tr>
          <tr><td style="padding:6px 16px 6px 0;color:#7b8394;">Temporary password</td><td style="padding:6px 0;color:#fff;font-family:monospace;">${escapeHtml(password)}</td></tr>
        </table>
        ${button('Sign in', env.appUrl)}
        <p style="color:#9aa3b2;font-size:13px;">You will be asked to choose your own password the first time you sign in.</p>`,
    });
  },
  passwordReset({ to, name, link }) {
    return send({
      to,
      template: 'password_reset',
      subject: 'Reset your password',
      title: `Password reset for ${name}`,
      html: `<p>We received a request to reset your password. This link is valid for one hour.</p>
        ${button('Choose a new password', link)}
        <p style="color:#9aa3b2;font-size:13px;">If you did not ask for this, you can ignore this email and nothing will change.</p>`,
    });
  },
  notice({ to, title, body, link }) {
    return send({
      to,
      template: 'notice',
      subject: title,
      title,
      html: `<div style="white-space:pre-wrap;">${escapeHtml(body)}</div>${link ? button('Open in portal', link) : ''}`,
    });
  },
  invoice({ to, name, invoiceNo, total, dueDate, currency }) {
    return send({
      to,
      template: 'invoice',
      subject: `Invoice ${invoiceNo}`,
      title: `Invoice ${invoiceNo}`,
      html: `<p>Hello ${escapeHtml(name)}, a new invoice has been issued to your account.</p>
        <table cellpadding="0" cellspacing="0" style="margin:18px 0;font-size:14px;">
          <tr><td style="padding:6px 16px 6px 0;color:#7b8394;">Amount</td><td style="padding:6px 0;color:#fff;">${escapeHtml(currency)} ${escapeHtml(total)}</td></tr>
          <tr><td style="padding:6px 16px 6px 0;color:#7b8394;">Due</td><td style="padding:6px 0;color:#fff;">${escapeHtml(dueDate || 'on receipt')}</td></tr>
        </table>
        ${button('View invoice', `${env.appUrl}/finance/invoices`)}`,
    });
  },
  resultPublished({ to, name, termName }) {
    return send({
      to,
      template: 'result',
      subject: `Results published for ${termName}`,
      title: 'Your results are available',
      html: `<p>Hello ${escapeHtml(name)}, your results for <strong>${escapeHtml(termName)}</strong> have been published.</p>
        ${button('View results', `${env.appUrl}/results`)}`,
    });
  },
};

async function verify() {
  const tx = getTransport();
  if (!tx) return { ok: false, reason: 'Mail is not configured' };
  try { await tx.verify(); return { ok: true }; } catch (e) { return { ok: false, reason: e.message }; }
}

module.exports = { send, templates, verify, escapeHtml };
