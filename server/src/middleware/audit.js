'use strict';
const db = require('../config/db');

// Audit writes must never break the action they describe, so failures are
// logged and swallowed.
async function audit(req, action, entity, entityId, meta) {
  try {
    await db.exec(
      `INSERT INTO audit_logs (user_id, actor_name, action, entity, entity_id, meta, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user ? req.user.id : null,
        req.user ? req.user.full_name : null,
        action,
        entity || null,
        entityId != null ? String(entityId) : null,
        meta ? JSON.stringify(meta) : null,
        (req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 64),
        (req.headers['user-agent'] || '').slice(0, 255),
      ],
    );
  } catch (err) {
    console.error('[audit] failed to record', action, err.message);
  }
}

module.exports = { audit };
