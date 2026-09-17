'use strict';
const mysql = require('mysql2/promise');
const env = require('./env');

// MySQL is told the same offset the process runs in, so NOW(), CURDATE() and
// every DATETIME round-trip mean the same wall clock as the app. A named zone
// would need MySQL's timezone tables loaded, which they usually are not.
function currentOffset(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
      .formatToParts(new Date());
    const name = (parts.find((p) => p.type === 'timeZoneName') || {}).value || '';
    const match = name.match(/GMT([+-]\d{2}:\d{2})/);
    return match ? match[1] : '+00:00';
  } catch (e) {
    return '+00:00';
  }
}

const OFFSET = currentOffset(env.tz);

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
  timezone: OFFSET,
  supportBigNumbers: true,
  decimalNumbers: true,
});

pool.on('connection', (conn) => {
  conn.query(`SET time_zone = '${OFFSET}'`, (err) => {
    if (err) console.error('[db] could not set the session timezone:', err.message);
  });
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

module.exports = {
  pool, query, one, exec, tx, tzOffset: OFFSET,
};
