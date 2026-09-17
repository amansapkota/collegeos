'use strict';
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const env = require('../config/env');
const db = require('../config/db');
const { ApiError, asyncHandler } = require('../utils/http');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function signAccessToken(user, roles, permissions) {
  return jwt.sign(
    { sub: user.id, u: user.username, r: roles, p: permissions },
    env.jwt.secret,
    { expiresIn: env.jwt.accessTtl },
  );
}

function newRefreshToken() {
  const raw = crypto.randomBytes(48).toString('base64url');
  return { raw, hash: sha256(raw) };
}

async function loadAccess(userId) {
  const roles = await db.query(
    `SELECT r.slug FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`,
    [userId],
  );
  const perms = await db.query(
    `SELECT DISTINCT p.slug
       FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = ?`,
    [userId],
  );
  return { roles: roles.map((r) => r.slug), permissions: perms.map((p) => p.slug) };
}

// Populates req.user from the bearer token. The token carries roles and
// permissions so the hot path does no database work; a role change therefore
// takes effect on the next access-token refresh (max 30 minutes), which is the
// trade we accept for one query per request instead of three.
const authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw ApiError.unauthorized();

  let payload;
  try {
    payload = jwt.verify(token, env.jwt.secret);
  } catch (err) {
    throw ApiError.unauthorized(err.name === 'TokenExpiredError' ? 'Session expired' : 'Invalid session');
  }

  const user = await db.one(
    `SELECT id, username, email, full_name, phone, status, campus_id, avatar_path, must_change_password
       FROM users WHERE id = ?`,
    [payload.sub],
  );
  if (!user) throw ApiError.unauthorized('Account no longer exists');
  if (user.status !== 'active') throw ApiError.forbidden('This account is not active');

  req.user = user;
  req.roles = payload.r || [];
  req.permissions = payload.p || [];
  req.isSuper = req.roles.includes('super_admin');
  next();
});

// Attaches the caller's student/staff row when they have one, so route
// handlers can scope queries without repeating the lookup.
const withProfile = asyncHandler(async (req, res, next) => {
  if (req.roles.includes('student')) {
    req.student = await db.one('SELECT * FROM students WHERE user_id = ?', [req.user.id]);
  }
  if (req.roles.some((r) => ['faculty', 'hod', 'admin', 'super_admin', 'accountant', 'librarian', 'hr'].includes(r))) {
    req.staff = await db.one('SELECT * FROM staff WHERE user_id = ?', [req.user.id]);
  }
  if (req.roles.includes('guardian')) {
    req.guardian = await db.one('SELECT * FROM guardians WHERE user_id = ?', [req.user.id]);
  }
  next();
});

module.exports = { authenticate, withProfile, signAccessToken, newRefreshToken, loadAccess, sha256 };
