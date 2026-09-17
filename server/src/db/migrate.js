'use strict';
// Applies schema.sql. Every statement is CREATE TABLE IF NOT EXISTS, so this
// is safe to run against a live database on every deploy.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/env');

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

  // Statements end with ";" on its own line-end. Comment lines are dropped
  // first so a ";" inside a comment cannot split a statement.
  const cleaned = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  const statements = cleaned.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);

  const conn = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
    multipleStatements: false,
  });

  const [before] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ?', [env.db.database],
  );
  for (const stmt of statements) {
    try {
      await conn.query(stmt);
    } catch (err) {
      console.error('\nFailed statement:\n', stmt.slice(0, 400));
      await conn.end();
      throw err;
    }
  }

  const [tables] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ?',
    [env.db.database],
  );
  // Counted from information_schema rather than inferred from warnings, which
  // MySQL raises for reasons other than "table already exists".
  console.log(`migrate: ${statements.length} statements applied, ${tables[0].n - before[0].n} new table(s)`);
  console.log(`migrate: database ${env.db.database} now has ${tables[0].n} tables`);
  await conn.end();
}

main().catch((err) => {
  console.error('migrate failed:', err.message);
  process.exit(1);
});
