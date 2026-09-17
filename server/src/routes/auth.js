'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const db = require('../config/db');
const env = require('../config/env');
const mail = require('../services/mail');
const { audit } = require('../middleware/audit');
const { issueFileCookie, clearFileCookie } = require('./files');
const { ApiError, asyncHandler } = require('../utils/http');
const { V } = require('../utils/validate');
const {
  authenticate, signAccessToken, newRefreshToken, loadAccess, sha256,
} = require('../middleware/auth');

const router = express.Router();

const MAX_FAILED = 8;
const LOCK_MINUTES = 15;

const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
});

async function issueSession(req, res, user) {
  const { roles, permissions } = await loadAccess(user.id);
  const access = signAccessToken(user, roles, permissions);
  const refresh = newRefreshToken();
  const expires = new Date(Date.now() + env.jwt.refreshDays * 86400000);

  await db.exec(
    `INSERT INTO user_tokens (user_id, token_hash, kind, expires_at, user_agent, ip)
     VALUES (?,?,'refresh',?,?,?)`,
    [user.id, refresh.hash, expires,
      (req.headers['user-agent'] || '').slice(0, 255),
      (req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 64)],
  );

  await db.exec(
    'UPDATE users SET last_login_at = NOW(), last_login_ip = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?',
    [(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 64), user.id],
  );

  // Lets <img> tags and download links reach /api/files without a header.
  issueFileCookie(res, user.id);

  return {
    token: access,
    refreshToken: refresh.raw,
    expiresIn: env.jwt.accessTtl,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      avatar: user.avatar_path,
      campusId: user.campus_id,
      mustChangePassword: !!user.must_change_password,
      roles,
      permissions,
    },
  };
}

// POST /api/auth/login
router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const identifier = V.str(req.body.username, { field: 'Username', required: true, max: 190 });
  const password = V.str(req.body.password, { field: 'Password', required: true, max: 200 });

  const user = await db.one(
    `SELECT id, username, email, full_name, password_hash, status, campus_id, avatar_path,
            must_change_password, failed_attempts, locked_until
       FROM users WHERE username = ? OR email = ?`,
    [identifier, identifier.toLowerCase()],
  );

  // The same message for "no such user" and "wrong password" so the endpoint
  // cannot be used to enumerate who has an account here.
  const reject = () => { throw ApiError.unauthorized('Username or password is incorrect'); };
  if (!user) reject();

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw ApiError.forbidden('This account is temporarily locked after too many failed attempts. Try again shortly.');
  }
  if (user.status !== 'active') {
    throw ApiError.forbidden('This account is not active. Please contact the college office.');
  }

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    const attempts = (user.failed_attempts || 0) + 1;
    const lock = attempts >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60000) : null;
    await db.exec('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?',
      [attempts, lock, user.id]);
    // Attribute the failure to the account that was targeted, not to a signed-in
    // caller - there isn't one on a failed login.
    req.user = { id: user.id, full_name: user.full_name };
    await audit(req, 'auth.login_failed', 'user', user.id, { attempts, locked: !!lock });
    req.user = undefined;
    reject();
  }

  const session = await issueSession(req, res, user);
  req.user = user;
  await audit(req, 'auth.login', 'user', user.id);
  res.json(session);
}));

// POST /api/auth/refresh
router.post('/refresh', asyncHandler(async (req, res) => {
  const raw = V.str(req.body.refreshToken, { field: 'Refresh token', required: true, max: 200 });
  const row = await db.one(
    `SELECT t.id, t.user_id, t.expires_at, t.revoked_at
       FROM user_tokens t WHERE t.token_hash = ? AND t.kind = 'refresh'`,
    [sha256(raw)],
  );
  if (!row || row.revoked_at || new Date(row.expires_at) < new Date()) {
    throw ApiError.unauthorized('Your session has expired. Please sign in again.');
  }

  const user = await db.one(
    `SELECT id, username, email, full_name, status, campus_id, avatar_path, must_change_password
       FROM users WHERE id = ?`,
    [row.user_id],
  );
  if (!user || user.status !== 'active') throw ApiError.unauthorized('This account is no longer active');

  // Rotate: the presented token dies with the response that replaces it, so a
  // stolen refresh token is usable at most once.
  await db.exec('UPDATE user_tokens SET revoked_at = NOW() WHERE id = ?', [row.id]);
  res.json(await issueSession(req, res, user));
}));

// POST /api/auth/logout
router.post('/logout', asyncHandler(async (req, res) => {
  if (req.body.refreshToken) {
    await db.exec('UPDATE user_tokens SET revoked_at = NOW() WHERE token_hash = ?',
      [sha256(String(req.body.refreshToken))]);
  }
  clearFileCookie(res);
  res.json({ ok: true });
}));

// GET /api/auth/me
router.get('/me', authenticate, asyncHandler(async (req, res) => {
  const { roles, permissions } = await loadAccess(req.user.id);
  const student = roles.includes('student')
    ? await db.one(
      `SELECT s.*, p.name AS program_name, b.name AS batch_name, sec.name AS section_name
         FROM students s
         LEFT JOIN programs p ON p.id = s.program_id
         LEFT JOIN batches b ON b.id = s.batch_id
         LEFT JOIN sections sec ON sec.id = s.section_id
        WHERE s.user_id = ?`, [req.user.id],
    ) : null;
  const staff = await db.one(
    `SELECT st.*, d.name AS department_name
       FROM staff st LEFT JOIN departments d ON d.id = st.department_id
      WHERE st.user_id = ?`, [req.user.id],
  );

  res.json({
    id: req.user.id,
    username: req.user.username,
    email: req.user.email,
    fullName: req.user.full_name,
    avatar: req.user.avatar_path,
    campusId: req.user.campus_id,
    mustChangePassword: !!req.user.must_change_password,
    roles,
    permissions,
    student,
    staff,
  });
}));

// POST /api/auth/change-password
router.post('/change-password', authenticate, asyncHandler(async (req, res) => {
  const current = V.str(req.body.currentPassword, { field: 'Current password', required: true, max: 200 });
  const next = V.str(req.body.newPassword, { field: 'New password', required: true, min: 8, max: 200 });

  const row = await db.one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!await bcrypt.compare(current, row.password_hash)) {
    throw ApiError.badRequest('Your current password is not correct');
  }
  if (current === next) throw ApiError.badRequest('The new password must be different from the current one');

  await db.exec(
    'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
    [await bcrypt.hash(next, 11), req.user.id],
  );
  // Every other session is invalidated, which is the point of changing it.
  await db.exec(
    "UPDATE user_tokens SET revoked_at = NOW() WHERE user_id = ? AND kind = 'refresh' AND revoked_at IS NULL",
    [req.user.id],
  );
  await audit(req, 'auth.password_changed', 'user', req.user.id);
  res.json({ ok: true, message: 'Password updated. Please sign in again on your other devices.' });
}));

// POST /api/auth/forgot-password
router.post('/forgot-password', loginLimiter, asyncHandler(async (req, res) => {
  const email = V.email(req.body.email, { field: 'Email', required: true });
  const user = await db.one("SELECT id, full_name, email FROM users WHERE email = ? AND status = 'active'", [email]);

  // Always the same answer, so this cannot confirm whether an address is registered.
  const answer = { ok: true, message: 'If that address belongs to an account, a reset link is on its way.' };
  if (!user) return res.json(answer);

  const raw = crypto.randomBytes(32).toString('base64url');
  await db.exec(
    `INSERT INTO user_tokens (user_id, token_hash, kind, expires_at)
     VALUES (?,?,'reset', DATE_ADD(NOW(), INTERVAL 1 HOUR))`,
    [user.id, sha256(raw)],
  );

  mail.templates.passwordReset({
    to: user.email,
    name: user.full_name,
    link: `${env.appUrl}/reset-password?token=${raw}`,
  }).catch(() => {});

  return res.json(answer);
}));

// POST /api/auth/reset-password
router.post('/reset-password', asyncHandler(async (req, res) => {
  const token = V.str(req.body.token, { field: 'Token', required: true, max: 200 });
  const password = V.str(req.body.password, { field: 'Password', required: true, min: 8, max: 200 });

  const row = await db.one(
    "SELECT id, user_id, expires_at, revoked_at FROM user_tokens WHERE token_hash = ? AND kind = 'reset'",
    [sha256(token)],
  );
  if (!row || row.revoked_at || new Date(row.expires_at) < new Date()) {
    throw ApiError.badRequest('This reset link has expired. Please request a new one.');
  }

  await db.exec('UPDATE users SET password_hash = ?, must_change_password = 0, failed_attempts = 0, locked_until = NULL WHERE id = ?',
    [await bcrypt.hash(password, 11), row.user_id]);
  await db.exec('UPDATE user_tokens SET revoked_at = NOW() WHERE id = ?', [row.id]);
  await db.exec(
    "UPDATE user_tokens SET revoked_at = NOW() WHERE user_id = ? AND kind = 'refresh' AND revoked_at IS NULL",
    [row.user_id],
  );
  res.json({ ok: true, message: 'Password reset. You can sign in now.' });
}));

module.exports = router;
