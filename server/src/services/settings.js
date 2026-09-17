'use strict';
// One place to read the `settings` table. Values are cached for a short time
// because gateway, SMS and AI code read several keys on every request.
//
// Keys starting with `secret.` hold credentials (gateway secret keys, SMS
// tokens, the AI API key). They are never returned by the settings API; the
// admin screen can only replace them.
const db = require('../config/db');

const TTL_MS = 30000;
let cache = null;
let loadedAt = 0;

async function all() {
  if (cache && Date.now() - loadedAt < TTL_MS) return cache;
  const rows = await db.query('SELECT `key`, value FROM settings');
  const map = {};
  for (const r of rows) {
    let v = r.value;
    if (typeof v === 'string') {
      try { v = JSON.parse(v); } catch (e) { /* keep raw */ }
    }
    map[r.key] = v;
  }
  cache = map;
  loadedAt = Date.now();
  return map;
}

function invalidate() { cache = null; }

async function get(key, fallback = null) {
  const map = await all();
  const v = map[key];
  return v === undefined || v === null || v === '' ? fallback : v;
}

async function getBool(key, fallback = false) {
  const v = await get(key, fallback);
  return v === true || v === 1 || v === 'true' || v === '1';
}

async function set(key, value) {
  const group = String(key).replace(/^secret\./, '').split('.')[0] || 'general';
  await db.exec(
    'INSERT INTO settings (`key`, `group`, value) VALUES (?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
    [key, group, JSON.stringify(value)],
  );
  invalidate();
}

const isSecret = (key) => String(key).startsWith('secret.');

module.exports = { all, get, getBool, set, invalidate, isSecret };
