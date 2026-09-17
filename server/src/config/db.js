'use strict';
const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  waitForConnections: true,
  connectionLimit: env.db.connectionLimit,
  queueLimit: 0,
  charset: 'utf8mb4_unicode_ci',
  dateStrings: ['DATE'],
  timezone: 'local',
  supportBigNumbers: true,
  decimalNumbers: true,
});

// mysql2 rejects `undefined` bind values outright. Positional inserts pass
// validator output straight through, where an absent optional field is
// undefined, so it is bound as NULL here once rather than at every call site.
const bind = (params) => (params ?? []).map((p) => (p === undefined ? null : p));

async function query(sql, params) {
  const [rows] = await pool.execute(sql, bind(params));
  return rows;
}

async function one(sql, params) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function exec(sql, params) {
  const [result] = await pool.execute(sql, bind(params));
  return result;
}

// Runs fn inside a transaction on a dedicated connection and always puts the
// connection back, whether the callback threw or not.
async function tx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn({
      query: async (sql, params) => (await conn.execute(sql, bind(params)))[0],
      one: async (sql, params) => ((await conn.execute(sql, bind(params)))[0])[0] || null,
      exec: async (sql, params) => (await conn.execute(sql, bind(params)))[0],
    });
    await conn.commit();
    return out;
  } catch (err) {
    try { await conn.rollback(); } catch (_) { /* connection already gone */ }
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, query, one, exec, tx };
