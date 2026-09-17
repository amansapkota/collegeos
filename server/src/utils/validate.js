'use strict';
const { ApiError } = require('./http');

// A deliberately small validator. Each rule returns the coerced value or
// throws. Keeping it here avoids a schema library on a 1-core box.
//
// Absent and empty are different on purpose: a key the client never sent
// comes back `undefined`, so an INSERT leaves the column to its database
// default and a partial UPDATE leaves it untouched; a key sent as "" or null
// comes back `null`, which clears the column. Collapsing the two made every
// partial PUT try to NULL the fields it did not mention.
const V = {
  str(value, { field, required = false, min = 0, max = 65535, trim = true } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    let s = String(value);
    if (trim) s = s.trim();
    if (s.length < min) throw ApiError.unprocessable(`${field} must be at least ${min} characters`);
    if (s.length > max) throw ApiError.unprocessable(`${field} must be at most ${max} characters`);
    return s;
  },
  int(value, { field, required = false, min = -2147483648, max = 2147483647 } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    const n = Number(value);
    if (!Number.isInteger(n)) throw ApiError.unprocessable(`${field} must be a whole number`);
    if (n < min || n > max) throw ApiError.unprocessable(`${field} must be between ${min} and ${max}`);
    return n;
  },
  num(value, { field, required = false, min = -1e12, max = 1e12 } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    const n = Number(value);
    if (!Number.isFinite(n)) throw ApiError.unprocessable(`${field} must be a number`);
    if (n < min || n > max) throw ApiError.unprocessable(`${field} must be between ${min} and ${max}`);
    return n;
  },
  bool(value, { field, required = false } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    if (typeof value === 'boolean') return value ? 1 : 0;
    const s = String(value).toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(s)) return 1;
    if (['0', 'false', 'no', 'off'].includes(s)) return 0;
    throw ApiError.unprocessable(`${field} must be true or false`);
  },
  enum_(value, allowed, { field, required = false, fallback = null } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      if (fallback !== null) return fallback;
      return value === undefined ? undefined : null;
    }
    const s = String(value);
    if (!allowed.includes(s)) {
      throw ApiError.unprocessable(`${field} must be one of: ${allowed.join(', ')}`);
    }
    return s;
  },
  date(value, { field, required = false } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    const s = String(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw ApiError.unprocessable(`${field} must be a date (YYYY-MM-DD)`);
    return s;
  },
  datetime(value, { field, required = false } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) throw ApiError.unprocessable(`${field} must be a valid date and time`);
    return d.toISOString().slice(0, 19).replace('T', ' ');
  },
  time(value, { field, required = false } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    const s = String(value);
    if (!/^\d{2}:\d{2}(:\d{2})?$/.test(s)) throw ApiError.unprocessable(`${field} must be a time (HH:MM)`);
    return s.length === 5 ? `${s}:00` : s;
  },
  email(value, { field = 'email', required = false } = {}) {
    const s = V.str(value, { field, required, max: 190 });
    if (s === null || s === undefined) return s;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw ApiError.unprocessable(`${field} must be a valid email address`);
    return s.toLowerCase();
  },
  json(value, { field, required = false } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw ApiError.unprocessable(`${field} is required`);
      return value === undefined ? undefined : null;
    }
    if (typeof value === 'object') return JSON.stringify(value);
    try { JSON.parse(value); return value; } catch (e) {
      throw ApiError.unprocessable(`${field} must be valid JSON`);
    }
  },
};

// Builds a sparse UPDATE. Returns null when the caller sent nothing to change,
// which the routes turn into a 422 rather than an empty query.
function buildUpdate(table, fields, where) {
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  if (!keys.length) return null;
  const set = keys.map((k) => `\`${k}\` = ?`).join(', ');
  const whereKeys = Object.keys(where);
  const cond = whereKeys.map((k) => `\`${k}\` = ?`).join(' AND ');
  return {
    sql: `UPDATE \`${table}\` SET ${set} WHERE ${cond}`,
    params: [...keys.map((k) => fields[k]), ...whereKeys.map((k) => where[k])],
  };
}

module.exports = { V, buildUpdate };
