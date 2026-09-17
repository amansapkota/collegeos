'use strict';
const env = require('../config/env');

function notFound(req, res) {
  res.status(404).json({ error: 'Not found', path: req.originalUrl });
}

// Anything with an explicit status keeps its message; a bare Error does not,
// because its text is usually a stack-trace detail or a driver string that
// tells the caller nothing useful and may leak schema.
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;

  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ error: 'That record already exists', detail: friendlyDuplicate(err) });
  }
  if (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_NO_REFERENCED_ROW') {
    return res.status(422).json({ error: 'A linked record you selected does not exist' });
  }
  if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED') {
    return res.status(409).json({ error: 'This record is still in use elsewhere and cannot be deleted' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: `File is too large (max ${env.uploads.maxMb} MB)` });
  }

  // A deliberate ApiError is written for the user even when it is a 5xx
  // ("could not reach the AI service"); only unplanned exceptions are masked.
  if (status >= 500 && err.expose) {
    console.error('[error]', req.method, req.originalUrl, err.message);
    return res.status(status).json({ error: err.message });
  }

  if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
    return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  }

  const body = { error: err.message || 'Request failed' };
  if (err.details) body.details = err.details;
  res.status(status).json(body);
}

function friendlyDuplicate(err) {
  const m = /Duplicate entry '(.+)' for key '(.+)'/.exec(err.sqlMessage || '');
  if (!m) return undefined;
  return `"${m[1]}" is already taken`;
}

module.exports = { notFound, errorHandler };
