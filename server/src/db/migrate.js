'use strict';
// Applies schema.sql. Every statement is CREATE TABLE IF NOT EXISTS, so this
// is safe to run against a live database on every deploy.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/env');

// --- Changes to tables that already exist ----------------------------------
//
// schema.sql only ever creates, so it cannot alter a database that is already
// live. These helpers check information_schema first, which makes each step
// safe to run on every deploy: a fresh database gets the final shape from
// schema.sql and skips them all, an older one is brought up to the same shape.

async function hasColumn(conn, table, column) {
  const [rows] = await conn.query(
    'SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?',
    [env.db.database, table, column],
  );
  return rows.length > 0;
}

async function hasIndex(conn, table, index) {
  const [rows] = await conn.query(
    'SELECT 1 FROM information_schema.statistics WHERE table_schema = ? AND table_name = ? AND index_name = ?',
    [env.db.database, table, index],
  );
  return rows.length > 0;
}

async function tableExists(conn, table) {
  const [rows] = await conn.query(
    'SELECT 1 FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
    [env.db.database, table],
  );
  return rows.length > 0;
}

async function columnIsNullable(conn, table, column) {
  const [rows] = await conn.query(
    'SELECT is_nullable FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?',
    [env.db.database, table, column],
  );
  return rows.length > 0 && rows[0].is_nullable === 'YES';
}

async function applyChanges(conn) {
  const done = [];

  // v4.1: ID cards are issued to staff as well as students.
  if (await tableExists(conn, 'id_cards')) {
    if (!await hasColumn(conn, 'id_cards', 'staff_id')) {
      await conn.query('ALTER TABLE id_cards ADD COLUMN staff_id INT NULL AFTER student_id');
      await conn.query('ALTER TABLE id_cards ADD CONSTRAINT fk_card_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE');
      done.push('id_cards.staff_id');
    }
    if (!await columnIsNullable(conn, 'id_cards', 'student_id')) {
      // A staff card has no student, so the column has to allow NULL. The
      // foreign key is dropped and restored around the change.
      await conn.query('ALTER TABLE id_cards DROP FOREIGN KEY fk_card_student').catch(() => {});
      await conn.query('ALTER TABLE id_cards MODIFY COLUMN student_id INT NULL');
      await conn.query('ALTER TABLE id_cards ADD CONSTRAINT fk_card_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE');
      done.push('id_cards.student_id nullable');
    }
    if (!await hasIndex(conn, 'id_cards', 'idx_card_staff')) {
      await conn.query('ALTER TABLE id_cards ADD INDEX idx_card_staff (staff_id, status)');
      done.push('id_cards idx_card_staff');
    }
  }

  // v7.1: day-wise registers alongside subject-wise ones.
  if (await tableExists(conn, 'attendance_sessions')) {
    if (!await hasColumn(conn, 'attendance_sessions', 'section_id')) {
      await conn.query('ALTER TABLE attendance_sessions ADD COLUMN section_id INT NULL AFTER offering_id');
      await conn.query("ALTER TABLE attendance_sessions ADD COLUMN kind ENUM('subject','daily') NOT NULL DEFAULT 'subject' AFTER section_id");
      await conn.query('ALTER TABLE attendance_sessions ADD CONSTRAINT fk_as_section FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE');
      done.push('attendance_sessions.section_id');
    }
    if (!await columnIsNullable(conn, 'attendance_sessions', 'offering_id')) {
      await conn.query('ALTER TABLE attendance_sessions DROP FOREIGN KEY fk_as_off').catch(() => {});
      await conn.query('ALTER TABLE attendance_sessions MODIFY COLUMN offering_id INT NULL');
      await conn.query('ALTER TABLE attendance_sessions ADD CONSTRAINT fk_as_off FOREIGN KEY (offering_id) REFERENCES course_offerings(id) ON DELETE CASCADE');
      done.push('attendance_sessions.offering_id nullable');
    }
    if (!await hasIndex(conn, 'attendance_sessions', 'uq_daily_session')) {
      await conn.query('ALTER TABLE attendance_sessions ADD UNIQUE KEY uq_daily_session (section_id, session_date, kind)');
      done.push('attendance_sessions uq_daily_session');
    }
  }

  if (await tableExists(conn, 'attendance_checkins')) {
    if (!await hasColumn(conn, 'attendance_checkins', 'staff_id')) {
      await conn.query('ALTER TABLE attendance_checkins ADD COLUMN staff_id INT NULL AFTER student_id');
      done.push('attendance_checkins.staff_id');
    }
    const [col] = await conn.query(
      'SELECT column_type FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?',
      [env.db.database, 'attendance_checkins', 'result'],
    );
    if (col.length && !String(col[0].column_type).includes('checked_out')) {
      await conn.query(
        `ALTER TABLE attendance_checkins MODIFY COLUMN result
           ENUM('present','late','duplicate','no_session','not_enrolled','unknown_card',
                'inactive_card','device_disabled','checked_in','checked_out') NOT NULL`,
      );
      done.push('attendance_checkins.result staff outcomes');
    }
  }

  return done;
}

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

  const changed = await applyChanges(conn);
  if (changed.length) console.log(`migrate: applied ${changed.length} change(s): ${changed.join(', ')}`);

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
