'use strict';
const db = require('../config/db');

// Every in-app notification also goes to the person's devices as a browser
// push. Required lazily: push.js depends on settings, which must not create a
// require cycle with modules that load notify at startup.
function devicePush(ids, payload) {
  // eslint-disable-next-line global-require
  require('./push').sendToUsers(ids, payload).catch((err) => console.error('[notify] push failed', err.message));
}

async function push(userIds, { kind = 'general', title, body, link }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
  if (!ids.length) return 0;
  devicePush(ids, { title, body, link, tag: kind });

  // Chunked so a college-wide notice does not build one enormous statement.
  let total = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const slice = ids.slice(i, i + 200);
    const values = slice.map(() => '(?,?,?,?,?)').join(',');
    const params = [];
    for (const id of slice) params.push(id, kind, title, body || null, link || null);
    const res = await db.exec(
      `INSERT INTO notifications (user_id, kind, title, body, link) VALUES ${values}`,
      params,
    );
    total += res.affectedRows;
  }
  return total;
}

// Resolves a notice's scope columns into the set of user ids that should see
// it. Every filter is optional and ANDed; `audience` narrows by role.
async function audienceUserIds(scope) {
  const {
    audience, campus_id: campusId, department_id: departmentId,
    program_id: programId, batch_id: batchId, section_id: sectionId,
    offering_id: offeringId,
  } = scope;

  // A course-scoped notice goes to exactly that class, regardless of audience.
  if (offeringId) {
    const rows = await db.query(
      `SELECT DISTINCT s.user_id FROM enrollments e
         JOIN students s ON s.id = e.student_id
        WHERE e.offering_id = ? AND e.status = 'enrolled'`,
      [offeringId],
    );
    return rows.map((r) => r.user_id);
  }

  const staffIds = async (facultyOnly) => {
    const where = ["u.status = 'active'"];
    const params = [];
    if (facultyOnly) where.push("st.staff_type = 'faculty'");
    if (departmentId) { where.push('st.department_id = ?'); params.push(departmentId); }
    if (campusId) { where.push('u.campus_id = ?'); params.push(campusId); }
    const rows = await db.query(
      `SELECT u.id FROM staff st JOIN users u ON u.id = st.user_id WHERE ${where.join(' AND ')}`,
      params,
    );
    return rows.map((r) => r.id);
  };

  const studentIds = async () => {
    const where = ["u.status = 'active'", "s.status = 'active'"];
    const params = [];
    if (programId) { where.push('s.program_id = ?'); params.push(programId); }
    if (batchId) { where.push('s.batch_id = ?'); params.push(batchId); }
    if (sectionId) { where.push('s.section_id = ?'); params.push(sectionId); }
    if (campusId) { where.push('u.campus_id = ?'); params.push(campusId); }
    const rows = await db.query(
      `SELECT u.id FROM students s JOIN users u ON u.id = s.user_id WHERE ${where.join(' AND ')}`,
      params,
    );
    return rows.map((r) => r.id);
  };

  switch (audience) {
    case 'staff': return staffIds(false);
    case 'faculty': return staffIds(true);
    case 'guardians': {
      const rows = await db.query(
        `SELECT DISTINCT g.user_id FROM guardians g
           JOIN users u ON u.id = g.user_id
          WHERE g.user_id IS NOT NULL AND u.status = 'active'`,
      );
      return rows.map((r) => r.user_id);
    }
    case 'students':
    case 'custom':
      return studentIds();
    case 'all':
    default: {
      const [s, st] = await Promise.all([studentIds(), staffIds(false)]);
      return [...new Set([...s, ...st])];
    }
  }
}

module.exports = { push, audienceUserIds };
