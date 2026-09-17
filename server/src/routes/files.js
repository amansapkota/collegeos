'use strict';
// Uploaded files are never exposed through static middleware; they are served
// here, and only to someone signed in.
//
// Browsers cannot attach an Authorization header to an <img> or a download
// link, so this route accepts a dedicated httpOnly cookie that is set beside
// the bearer token at sign-in. The cookie is scoped to this path, carries no
// privileges beyond reading a file, and the route is a pure GET, so it is not
// a CSRF target.
const express = require('express');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const env = require('../config/env');
const { ApiError, asyncHandler } = require('../utils/http');
const { absPath } = require('../middleware/upload');

const router = express.Router();

const COOKIE_NAME = 'aco_file';
const COOKIE_PATH = '/api/files';

function issueFileCookie(res, userId) {
  const token = jwt.sign({ sub: userId, k: 'file' }, env.jwt.secret,
    { expiresIn: `${env.jwt.refreshDays}d` });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.appUrl.startsWith('https://'),
    path: COOKIE_PATH,
    maxAge: env.jwt.refreshDays * 86400000,
  });
}

function clearFileCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: COOKIE_PATH });
}

// Accepts either the file cookie or a normal bearer token, so programmatic
// callers (the public API, a script) do not need the cookie at all.
function requireViewer(req, res, next) {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : null;
  const token = bearer || (req.cookies && req.cookies[COOKIE_NAME]);
  if (!token) return next(ApiError.unauthorized('Sign in to view this file'));
  try {
    req.viewerId = jwt.verify(token, env.jwt.secret).sub;
    return next();
  } catch (err) {
    return next(ApiError.unauthorized('Your session has expired'));
  }
}

router.get('/*', requireViewer, asyncHandler(async (req, res) => {
  const rel = req.params[0];
  if (!rel) throw ApiError.badRequest('No file given');

  const full = absPath(rel);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw ApiError.notFound('That file is no longer available');
  }

  // The original filename lives in the database, not on disk, so a download
  // gets its real name back without ever trusting the URL for it.
  const known = await db.one(
    `SELECT file_name FROM (
        SELECT file_path, file_name FROM course_materials
        UNION ALL SELECT attachment_path, attachment_name FROM assignments
        UNION ALL SELECT file_path, file_name FROM assignment_submissions
        UNION ALL SELECT attachment_path, attachment_name FROM notices
        UNION ALL SELECT file_path, file_name FROM documents
        UNION ALL SELECT attachment_path, attachment_name FROM messages
     ) f WHERE f.file_path = ? LIMIT 1`,
    [rel],
  ).catch(() => null);

  if (req.query.download === '1') {
    return res.download(full, (known && known.file_name) || path.basename(full));
  }
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(full);
}));

module.exports = router;
module.exports.issueFileCookie = issueFileCookie;
module.exports.clearFileCookie = clearFileCookie;
module.exports.requireViewer = requireViewer;
