'use strict';
const { ApiError } = require('../utils/http');

// super_admin bypasses every check. That is deliberate: it is the account that
// has to be able to fix a broken permission table.
function can(...required) {
  return (req, res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (req.isSuper) return next();
    const ok = required.some((perm) => req.permissions.includes(perm));
    if (!ok) {
      return next(ApiError.forbidden(`Missing permission: ${required.join(' or ')}`));
    }
    next();
  };
}

function hasRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (req.isSuper) return next();
    if (!roles.some((r) => req.roles.includes(r))) {
      return next(ApiError.forbidden('This area is not available for your role'));
    }
    next();
  };
}

module.exports = { can, hasRole };
