'use strict';
// A CRUD router for the reference tables (rooms, fee heads, categories and
// friends) whose handling is genuinely identical. Anything with real
// behaviour - enrolment, marks, invoices - is written out by hand instead.
const express = require('express');
const db = require('../config/db');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler, paginate } = require('../utils/http');
const { buildUpdate } = require('../utils/validate');

/**
 * @param {object} cfg
 * @param {string}   cfg.table       physical table, also the FROM when no fromSql
 * @param {string}   cfg.entity      label used in audit rows
 * @param {string}   cfg.viewPerm
 * @param {string}   cfg.managePerm
 * @param {Function} cfg.parse       (body, req, isUpdate) => column map
 * @param {string}  [cfg.columns]    SELECT list; defaults to the table's own columns
 * @param {string}  [cfg.fromSql]    "FROM t LEFT JOIN ..." for list/detail reads
 * @param {string[]}[cfg.searchable] columns matched by ?q=
 * @param {object}  [cfg.filters]    { queryParam: 'sql.column' }
 * @param {string}  [cfg.orderBy]
 * @param {Function}[cfg.scope]      (req) => { sql, params } extra WHERE
 */
function crudRouter(cfg) {
  const {
    table, entity, viewPerm, managePerm, parse,
    columns = `\`${cfg.table}\`.*`,
    fromSql = `FROM \`${cfg.table}\``,
    searchable = [`\`${cfg.table}\`.name`],
    filters = {},
    orderBy = `\`${cfg.table}\`.id DESC`,
    scope = null,
  } = cfg;

  const router = express.Router();

  // Shared WHERE builder so the page query and the count query can never
  // disagree about what is being listed.
  function buildWhere(req) {
    const where = [];
    const params = [];

    if (req.query.q && searchable.length) {
      where.push(`(${searchable.map((c) => `${c} LIKE ?`).join(' OR ')})`);
      searchable.forEach(() => params.push(`%${req.query.q}%`));
    }
    for (const [key, column] of Object.entries(filters)) {
      const v = req.query[key];
      if (v !== undefined && v !== '') {
        where.push(`${column} = ?`);
        params.push(v);
      }
    }
    if (scope) {
      const extra = scope(req);
      if (extra) { where.push(extra.sql); params.push(...extra.params); }
    }
    return { sql: where.length ? ` WHERE ${where.join(' AND ')}` : '', params };
  }

  router.get('/', can(viewPerm), asyncHandler(async (req, res) => {
    const { page, limit, offset } = paginate(req);
    const w = buildWhere(req);

    const rows = await db.query(
      `SELECT ${columns} ${fromSql}${w.sql} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`,
      w.params,
    );
    const countRow = await db.one(`SELECT COUNT(*) AS total ${fromSql}${w.sql}`, w.params);

    res.json({ data: rows, page, limit, total: countRow ? Number(countRow.total) : rows.length });
  }));

  router.get('/:id', can(viewPerm), asyncHandler(async (req, res) => {
    const row = await db.one(
      `SELECT ${columns} ${fromSql} WHERE \`${table}\`.id = ?`,
      [req.params.id],
    );
    if (!row) throw ApiError.notFound(`${entity} not found`);
    res.json(row);
  }));

  router.post('/', can(managePerm), asyncHandler(async (req, res) => {
    const fields = parse(req.body, req, false);
    const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
    if (!keys.length) throw ApiError.unprocessable('Nothing to save');

    const result = await db.exec(
      `INSERT INTO \`${table}\` (${keys.map((k) => `\`${k}\``).join(',')}) `
      + `VALUES (${keys.map(() => '?').join(',')})`,
      keys.map((k) => fields[k]),
    );
    await audit(req, `${entity}.create`, entity, result.insertId, fields);
    res.status(201).json(await db.one(`SELECT * FROM \`${table}\` WHERE id = ?`, [result.insertId]));
  }));

  router.put('/:id', can(managePerm), asyncHandler(async (req, res) => {
    const existing = await db.one(`SELECT id FROM \`${table}\` WHERE id = ?`, [req.params.id]);
    if (!existing) throw ApiError.notFound(`${entity} not found`);

    const upd = buildUpdate(table, parse(req.body, req, true), { id: req.params.id });
    if (!upd) throw ApiError.unprocessable('Nothing to update');
    await db.exec(upd.sql, upd.params);
    await audit(req, `${entity}.update`, entity, req.params.id);
    res.json(await db.one(`SELECT * FROM \`${table}\` WHERE id = ?`, [req.params.id]));
  }));

  router.delete('/:id', can(managePerm), asyncHandler(async (req, res) => {
    const result = await db.exec(`DELETE FROM \`${table}\` WHERE id = ?`, [req.params.id]);
    if (!result.affectedRows) throw ApiError.notFound(`${entity} not found`);
    await audit(req, `${entity}.delete`, entity, req.params.id);
    res.json({ ok: true });
  }));

  return router;
}

module.exports = { crudRouter };
