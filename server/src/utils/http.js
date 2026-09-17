'use strict';

// Anything thrown as ApiError reaches the client with its own status and
// message. Everything else becomes a generic 500 and is logged in full.
class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
    this.expose = true;
  }
  static badRequest(msg, details) { return new ApiError(400, msg || 'Bad request', details); }
  static unauthorized(msg) { return new ApiError(401, msg || 'Not signed in'); }
  static forbidden(msg) { return new ApiError(403, msg || 'You do not have permission to do that'); }
  static notFound(msg) { return new ApiError(404, msg || 'Not found'); }
  static conflict(msg) { return new ApiError(409, msg || 'Conflict'); }
  static unprocessable(msg, details) { return new ApiError(422, msg || 'Could not process that', details); }
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function paginate(req, defaultLimit = 25, maxLimit = 200) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(req.query.limit, 10) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

module.exports = { ApiError, asyncHandler, paginate };
