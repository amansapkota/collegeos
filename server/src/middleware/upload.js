'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const env = require('../config/env');
const { ApiError } = require('../utils/http');

// Files are written under storage/uploads/<bucket>/<yyyy-mm>/ with a random
// name. The original name is kept in the database column, never on disk, so a
// hostile filename cannot escape the directory or shadow a real file.
function makeUploader(bucket, { allow = null, maxMb = env.uploads.maxMb } = {}) {
  const storage = multer.diskStorage({
    destination(req, file, cb) {
      const month = new Date().toISOString().slice(0, 7);
      const dir = path.join(env.uploads.dir, bucket, month);
      fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
    },
    filename(req, file, cb) {
      const ext = path.extname(file.originalname || '').slice(0, 12).replace(/[^A-Za-z0-9.]/g, '');
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxMb * 1024 * 1024, files: 10 },
    fileFilter(req, file, cb) {
      if (!allow) return cb(null, true);
      const ok = allow.some((pattern) => (pattern.endsWith('/*')
        ? file.mimetype.startsWith(pattern.slice(0, -1))
        : file.mimetype === pattern));
      if (!ok) return cb(ApiError.unprocessable(`Files of type ${file.mimetype} are not accepted here`));
      cb(null, true);
    },
  });
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const DOC_TYPES = [
  'application/pdf', 'application/msword', 'text/plain', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip', 'application/x-zip-compressed',
];

// Relative path stored in the database, so the storage root can move without
// rewriting every row.
function relPath(file) {
  return path.relative(env.uploads.dir, file.path).split(path.sep).join('/');
}

function absPath(rel) {
  const full = path.resolve(env.uploads.dir, rel);
  const root = path.resolve(env.uploads.dir);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw ApiError.badRequest('Invalid file path');
  }
  return full;
}

function removeFile(rel) {
  if (!rel) return;
  try { fs.unlinkSync(absPath(rel)); } catch (_) { /* already gone is fine */ }
}

module.exports = { makeUploader, relPath, absPath, removeFile, IMAGE_TYPES, DOC_TYPES };
