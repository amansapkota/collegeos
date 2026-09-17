'use strict';
// Idempotent seed: roles, the permission catalogue, grading scale, reference
// lists and the first super-admin. Safe to re-run; it only ever inserts what
// is missing. Pass --demo to also create a sample department/programme/class
// so a fresh install has something to look at.
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../config/db');

const WANT_DEMO = process.argv.includes('--demo');

// ---------------------------------------------------------------------------
// Permission catalogue
// ---------------------------------------------------------------------------
const MODULES = {
  dashboard: ['view'],
  users: ['view', 'manage'],
  roles: ['view', 'manage'],
  students: ['view', 'manage', 'delete'],
  staff: ['view', 'manage', 'delete'],
  guardians: ['view', 'manage'],
  academics: ['view', 'manage'],
  offerings: ['view', 'manage'],
  enrollment: ['view', 'manage'],
  timetable: ['view', 'manage'],
  attendance: ['view', 'manage', 'report'],
  materials: ['view', 'manage'],
  assignments: ['view', 'manage', 'grade'],
  questions: ['view', 'manage'],
  quizzes: ['view', 'manage', 'attempt'],
  exams: ['view', 'manage'],
  marks: ['view', 'manage'],
  results: ['view', 'manage', 'publish'],
  fees: ['view', 'manage'],
  invoices: ['view', 'manage'],
  payments: ['view', 'manage'],
  expenses: ['view', 'manage'],
  payroll: ['view', 'manage'],
  leave: ['view', 'manage', 'apply'],
  library: ['view', 'manage', 'issue'],
  notices: ['view', 'manage'],
  messages: ['view', 'send'],
  calendar: ['view', 'manage'],
  complaints: ['view', 'manage', 'submit'],
  documents: ['view', 'manage'],
  internships: ['view', 'manage'],
  reports: ['view'],
  settings: ['view', 'manage'],
  idcards: ['view', 'manage'],
  devices: ['view', 'manage'],
  audit: ['view'],
  ai: ['use'],
};

const ROLES = [
  { slug: 'super_admin', name: 'Super Administrator', desc: 'Unrestricted access to every module and setting.' },
  { slug: 'admin', name: 'Administrator', desc: 'Day-to-day running of the college: people, academics, notices.' },
  { slug: 'hod', name: 'Head of Department', desc: 'Department-level academic oversight.' },
  { slug: 'faculty', name: 'Faculty', desc: 'Teaching staff: classes, attendance, materials, marks.' },
  { slug: 'exam_officer', name: 'Examination Officer', desc: 'Exams, marks entry and result processing.' },
  { slug: 'accountant', name: 'Accountant', desc: 'Fees, invoices, payments and expenses.' },
  { slug: 'hr', name: 'HR Manager', desc: 'Staff records, leave and payroll.' },
  { slug: 'librarian', name: 'Librarian', desc: 'Catalogue, issues, returns and fines.' },
  { slug: 'student', name: 'Student', desc: 'Student portal.' },
  { slug: 'guardian', name: 'Parent / Guardian', desc: 'Guardian portal for a linked student.' },
];

// Only what each role needs. super_admin is handled by a bypass in rbac.js and
// is additionally granted everything here so the UI can reason about it.
const ROLE_PERMS = {
  super_admin: ['*'],
  admin: [
    'dashboard.view', 'users.view', 'users.manage',
    'students.*', 'staff.view', 'staff.manage', 'guardians.*',
    'academics.*', 'offerings.*', 'enrollment.*', 'timetable.*',
    'attendance.view', 'attendance.report', 'materials.view',
    'assignments.view', 'exams.*', 'marks.view', 'results.view', 'results.publish',
    'fees.view', 'invoices.*', 'payments.*',
    'leave.view', 'leave.manage', 'leave.apply',
    'library.view', 'notices.*', 'messages.*', 'calendar.*',
    'complaints.*', 'documents.*', 'internships.*', 'reports.view',
    'settings.view', 'audit.view', 'ai.use',
    'idcards.*', 'devices.*',
  ],
  hod: [
    'dashboard.view', 'students.view', 'staff.view',
    'academics.view', 'academics.manage', 'offerings.*', 'enrollment.view',
    'timetable.*', 'attendance.view', 'attendance.report',
    'materials.*', 'assignments.*', 'questions.*', 'quizzes.view', 'quizzes.manage',
    'exams.view', 'marks.view', 'marks.manage', 'results.view',
    'leave.view', 'leave.manage', 'leave.apply',
    'notices.view', 'notices.manage', 'messages.*', 'calendar.view',
    'complaints.view', 'internships.*', 'reports.view', 'ai.use',
  ],
  faculty: [
    'dashboard.view', 'students.view', 'academics.view', 'offerings.view', 'enrollment.view',
    'timetable.view', 'attendance.view', 'attendance.manage', 'attendance.report',
    'materials.*', 'assignments.*', 'questions.*', 'quizzes.view', 'quizzes.manage',
    'exams.view', 'marks.view', 'marks.manage', 'results.view',
    'leave.view', 'leave.apply', 'library.view',
    'notices.view', 'notices.manage', 'messages.*', 'calendar.view',
    'documents.view', 'internships.view', 'reports.view', 'ai.use',
  ],
  exam_officer: [
    'dashboard.view', 'students.view', 'offerings.view', 'academics.view',
    'exams.*', 'marks.*', 'results.*', 'questions.*', 'quizzes.view',
    'notices.view', 'notices.manage', 'calendar.view', 'calendar.manage',
    'documents.*', 'reports.view', 'messages.*', 'ai.use',
  ],
  accountant: [
    'dashboard.view', 'students.view', 'fees.*', 'invoices.*', 'payments.*',
    'expenses.*', 'reports.view', 'notices.view', 'messages.*', 'calendar.view',
  ],
  hr: [
    'dashboard.view', 'staff.*', 'users.view', 'leave.*', 'payroll.*',
    'attendance.view', 'documents.*', 'reports.view', 'notices.view',
    'messages.*', 'calendar.view',
  ],
  librarian: [
    'dashboard.view', 'students.view', 'staff.view', 'library.*',
    'notices.view', 'messages.*', 'calendar.view', 'reports.view',
  ],
  student: [
    'dashboard.view', 'offerings.view', 'timetable.view', 'attendance.view', 'materials.view',
    'assignments.view', 'quizzes.view', 'quizzes.attempt', 'exams.view',
    'results.view', 'invoices.view', 'payments.view', 'library.view',
    'notices.view', 'messages.view', 'messages.send', 'calendar.view',
    'complaints.submit', 'complaints.view', 'documents.view',
    'leave.apply', 'leave.view', 'internships.view', 'ai.use',
  ],
  guardian: [
    'dashboard.view', 'timetable.view', 'attendance.view', 'results.view', 'invoices.view',
    'payments.view', 'notices.view', 'messages.view', 'messages.send',
    'calendar.view', 'complaints.submit', 'complaints.view',
  ],
};

const GRADE_SCALE = [
  ['A+', 90, 100, 4.0, 'Outstanding', 1],
  ['A', 80, 89.99, 3.6, 'Excellent', 1],
  ['B+', 70, 79.99, 3.2, 'Very Good', 1],
  ['B', 60, 69.99, 2.8, 'Good', 1],
  ['C+', 50, 59.99, 2.4, 'Satisfactory', 1],
  ['C', 45, 49.99, 2.0, 'Acceptable', 1],
  ['D+', 40, 44.99, 1.6, 'Partially Acceptable', 1],
  ['F', 0, 39.99, 0.0, 'Fail', 0],
];

const EXAM_TYPES = [
  ['Internal Assessment', 'internal', 20, 'internal'],
  ['Unit Test', 'unit_test', 10, 'internal'],
  ['Mid Term', 'mid_term', 30, 'internal'],
  ['Pre Board', 'pre_board', 20, 'internal'],
  ['Final / Board', 'final', 100, 'external'],
  ['Practical', 'practical', 25, 'external'],
];

const LEAVE_TYPES = [
  ['Casual Leave', 12, 'staff', 1],
  ['Sick Leave', 15, 'staff', 1],
  ['Unpaid Leave', 0, 'staff', 0],
  ['Maternity Leave', 98, 'staff', 1],
  ['Student Leave', 0, 'student', 1],
];

const FEE_HEADS = [
  ['Admission Fee', 'ADM', 0], ['Tuition Fee', 'TUI', 1], ['Examination Fee', 'EXM', 1],
  ['Library Fee', 'LIB', 1], ['Laboratory Fee', 'LAB', 1], ['Sports Fee', 'SPT', 1],
  ['Identity Card', 'IDC', 0], ['Registration Fee', 'REG', 0], ['Transport Fee', 'TRP', 1],
  ['Hostel Fee', 'HST', 1], ['Late Fine', 'FIN', 0],
];

const EXPENSE_CATEGORIES = ['Salaries', 'Utilities', 'Maintenance', 'Stationery',
  'Equipment', 'Library Purchase', 'Events', 'Transport', 'Marketing', 'Miscellaneous'];

const BOOK_CATEGORIES = ['Computer Science', 'Management', 'Mathematics', 'Science',
  'Engineering', 'Literature', 'Reference', 'Journals', 'Nepali', 'General'];

// ---------------------------------------------------------------------------

async function upsertPermissions() {
  const rows = [];
  for (const [mod, actions] of Object.entries(MODULES)) {
    for (const action of actions) {
      rows.push([`${mod}.${action}`, mod, `${action} ${mod}`]);
    }
  }
  for (const [slug, mod, desc] of rows) {
    await db.exec(
      'INSERT INTO permissions (slug, module, description) VALUES (?,?,?) ON DUPLICATE KEY UPDATE module = VALUES(module)',
      [slug, mod, desc],
    );
  }
  return rows.length;
}

function expand(patterns, allSlugs) {
  const out = new Set();
  for (const p of patterns) {
    if (p === '*') { allSlugs.forEach((s) => out.add(s)); continue; }
    if (p.endsWith('.*')) {
      const prefix = `${p.slice(0, -1)}`;
      allSlugs.filter((s) => s.startsWith(prefix)).forEach((s) => out.add(s));
      continue;
    }
    if (allSlugs.includes(p)) out.add(p);
  }
  return [...out];
}

async function upsertRoles(allSlugs) {
  const permRows = await db.query('SELECT id, slug FROM permissions');
  const permId = Object.fromEntries(permRows.map((p) => [p.slug, p.id]));

  for (const r of ROLES) {
    await db.exec(
      'INSERT INTO roles (name, slug, description, is_system) VALUES (?,?,?,1) ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)',
      [r.name, r.slug, r.desc],
    );
    const role = await db.one('SELECT id FROM roles WHERE slug = ?', [r.slug]);
    const wanted = expand(ROLE_PERMS[r.slug] || [], allSlugs);
    for (const slug of wanted) {
      if (!permId[slug]) continue;
      await db.exec(
        'INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?,?)',
        [role.id, permId[slug]],
      );
    }
  }
}

async function seedReference() {
  for (const [grade, min, max, gp, remarks, pass] of GRADE_SCALE) {
    await db.exec(
      `INSERT INTO grade_scales (grade, min_percent, max_percent, grade_point, remarks, is_pass)
       VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE
       min_percent = VALUES(min_percent), max_percent = VALUES(max_percent),
       grade_point = VALUES(grade_point), remarks = VALUES(remarks), is_pass = VALUES(is_pass)`,
      [grade, min, max, gp, remarks, pass],
    );
  }
  for (const [name, slug, weight, counts] of EXAM_TYPES) {
    await db.exec(
      'INSERT IGNORE INTO exam_types (name, slug, weight, counts_toward) VALUES (?,?,?,?)',
      [name, slug, weight, counts],
    );
  }
  for (const [name, days, applies, paid] of LEAVE_TYPES) {
    await db.exec(
      'INSERT IGNORE INTO leave_types (name, days_per_year, applies_to, is_paid) VALUES (?,?,?,?)',
      [name, days, applies, paid],
    );
  }
  for (const [name, code, recurring] of FEE_HEADS) {
    await db.exec(
      'INSERT IGNORE INTO fee_heads (name, code, is_recurring) VALUES (?,?,?)',
      [name, code, recurring],
    );
  }
  for (const name of EXPENSE_CATEGORIES) {
    await db.exec('INSERT IGNORE INTO expense_categories (name) VALUES (?)', [name]);
  }
  for (const name of BOOK_CATEGORIES) {
    await db.exec('INSERT IGNORE INTO book_categories (name) VALUES (?)', [name]);
  }
}

async function seedSettings() {
  const defaults = {
    'institution.name': { group: 'institution', value: process.env.INSTITUTION_NAME || 'Astra College' },
    'institution.short_name': { group: 'institution', value: process.env.INSTITUTION_SHORT || 'ACO' },
    'institution.address': { group: 'institution', value: 'Kathmandu, Nepal' },
    'institution.phone': { group: 'institution', value: '' },
    'institution.email': { group: 'institution', value: 'mail@astracloud.host' },
    'institution.website': { group: 'institution', value: 'https://astracloud.com.np' },
    'institution.logo_url': { group: 'institution', value: 'https://drive.astracloud.host/astracloud-logo-ondark.png' },
    // Used on light backgrounds; the default logo is white-on-dark.
    'institution.logo_url_light': { group: 'institution', value: '' },
    'finance.currency': { group: 'finance', value: 'NPR' },
    'finance.invoice_prefix': { group: 'finance', value: 'INV' },
    'finance.receipt_prefix': { group: 'finance', value: 'RCP' },
    'finance.late_fine_per_day': { group: 'finance', value: 0 },
    'library.loan_days': { group: 'library', value: 14 },
    'library.max_books': { group: 'library', value: 3 },
    'library.fine_per_day': { group: 'library', value: 5 },
    'attendance.min_percent': { group: 'attendance', value: 75 },
    // 'subject' takes a register per class meeting; 'daily' takes one per
    // section per day, the way schools that mark once in the morning work.
    'attendance.mode': { group: 'attendance', value: 'subject' },
    'attendance.day_start': { group: 'attendance', value: '10:00' },
    // Card check-in windows, in minutes around a timetabled class.
    'attendance.checkin_early_minutes': { group: 'attendance', value: 15 },
    'attendance.checkin_late_minutes': { group: 'attendance', value: 10 },
    'attendance.checkin_after_minutes': { group: 'attendance', value: 15 },
    'academics.pass_percent': { group: 'academics', value: 40 },
  };
  for (const [key, cfg] of Object.entries(defaults)) {
    await db.exec(
      'INSERT IGNORE INTO settings (`key`, `group`, value) VALUES (?,?,?)',
      [key, cfg.group, JSON.stringify(cfg.value)],
    );
  }
}

async function seedAdmin() {
  const username = process.env.SEED_ADMIN_USER || 'admin';
  const email = process.env.SEED_ADMIN_EMAIL || 'mail@astracloud.host';
  const existing = await db.one('SELECT id FROM users WHERE username = ?', [username]);
  if (existing) return { username, created: false };

  const password = process.env.SEED_ADMIN_PASSWORD
    || `Astra${crypto.randomBytes(4).toString('hex')}!`;
  const hash = await bcrypt.hash(password, 11);

  const campus = await db.one('SELECT id FROM campuses WHERE is_main = 1');
  let campusId = campus ? campus.id : null;
  if (!campusId) {
    const res = await db.exec(
      'INSERT INTO campuses (name, code, city, is_main) VALUES (?,?,?,1)',
      [process.env.INSTITUTION_NAME || 'Main Campus', 'MAIN', 'Kathmandu'],
    );
    campusId = res.insertId;
  }

  const res = await db.exec(
    `INSERT INTO users (username, email, password_hash, full_name, campus_id, status, must_change_password)
     VALUES (?,?,?,?,?,'active',?)`,
    [username, email, hash, 'System Administrator', campusId,
      process.env.SEED_ADMIN_PASSWORD ? 0 : 1],
  );
  const role = await db.one("SELECT id FROM roles WHERE slug = 'super_admin'");
  await db.exec('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?,?)', [res.insertId, role.id]);

  return { username, password, created: true };
}

async function seedDemo() {
  const existing = await db.one('SELECT id FROM departments LIMIT 1');
  if (existing) return false;

  const campus = await db.one('SELECT id FROM campuses WHERE is_main = 1');
  const year = new Date().getFullYear();

  const ay = await db.exec(
    'INSERT INTO academic_years (name, start_date, end_date, is_current, status) VALUES (?,?,?,1,?)',
    [`${year}-${year + 1}`, `${year}-07-15`, `${year + 1}-06-30`, 'active'],
  );
  const t1 = await db.exec(
    'INSERT INTO terms (academic_year_id, name, number, start_date, end_date, is_current, status) VALUES (?,?,?,?,?,1,?)',
    [ay.insertId, 'Semester I', 1, `${year}-07-15`, `${year}-12-31`, 'active'],
  );

  const dept = await db.exec(
    'INSERT INTO departments (campus_id, name, code, description) VALUES (?,?,?,?)',
    [campus.id, 'Computer Science and Information Technology', 'CSIT',
      'Computing, software engineering and information systems.'],
  );
  const prog = await db.exec(
    `INSERT INTO programs (department_id, name, code, level, duration_years, total_terms, required_credits, affiliation)
     VALUES (?,?,?,?,?,?,?,?)`,
    [dept.insertId, 'BSc Computer Science and Information Technology', 'BSCCSIT',
      'bachelor', 4.0, 8, 126, 'Tribhuvan University'],
  );
  const batch = await db.exec(
    'INSERT INTO batches (program_id, name, intake_year, start_date, status) VALUES (?,?,?,?,?)',
    [prog.insertId, `${year} Intake`, year, `${year}-07-15`, 'running'],
  );
  const section = await db.exec(
    'INSERT INTO sections (batch_id, name, capacity) VALUES (?,?,?)',
    [batch.insertId, 'A', 48],
  );
  const room = await db.exec(
    'INSERT INTO rooms (campus_id, name, code, capacity, type) VALUES (?,?,?,?,?)',
    [campus.id, 'Block A - 101', 'A101', 48, 'lecture'],
  );

  const courseDefs = [
    ['CSC101', 'Introduction to Information Technology', 3],
    ['CSC102', 'C Programming', 3],
    ['MTH103', 'Mathematics I', 3],
    ['PHY104', 'Digital Logic', 3],
    ['ENG105', 'Technical Communication', 2],
  ];
  const courseIds = [];
  for (const [code, title, credit] of courseDefs) {
    const c = await db.exec(
      'INSERT INTO courses (program_id, code, title, credit_hours, term_number) VALUES (?,?,?,?,1)',
      [prog.insertId, code, title, credit],
    );
    courseIds.push(c.insertId);
  }

  // One faculty member, teaching everything in the demo term.
  const facultyPass = await bcrypt.hash('Faculty@123', 11);
  const facUser = await db.exec(
    `INSERT INTO users (username, email, password_hash, full_name, phone, campus_id, status)
     VALUES (?,?,?,?,?,?,'active')`,
    ['rsharma', 'rsharma@example.edu.np', facultyPass, 'Rajan Sharma', '+977-9800000001', campus.id],
  );
  const facRole = await db.one("SELECT id FROM roles WHERE slug = 'faculty'");
  await db.exec('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?,?)', [facUser.insertId, facRole.id]);
  await db.exec(
    `INSERT INTO staff (user_id, employee_id, department_id, designation, staff_type, join_date, qualification, basic_salary)
     VALUES (?,?,?,?,?,?,?,?)`,
    [facUser.insertId, 'EMP0001', dept.insertId, 'Assistant Professor', 'faculty',
      `${year}-01-10`, 'MSc Computer Science', 65000],
  );

  const offeringIds = [];
  for (const cid of courseIds) {
    const o = await db.exec(
      'INSERT INTO course_offerings (course_id, term_id, section_id, faculty_id, room_id) VALUES (?,?,?,?,?)',
      [cid, t1.insertId, section.insertId, facUser.insertId, room.insertId],
    );
    offeringIds.push(o.insertId);
  }

  // A small class of students, all enrolled in every offering.
  const names = [
    ['Aarati Thapa', 'female'], ['Bibek Gurung', 'male'], ['Chandani Rai', 'female'],
    ['Dipesh Karki', 'male'], ['Ekata Shrestha', 'female'], ['Gaurav Adhikari', 'male'],
    ['Hima Lama', 'female'], ['Ishan Bhattarai', 'male'],
  ];
  const stuRole = await db.one("SELECT id FROM roles WHERE slug = 'student'");
  const stuPass = await bcrypt.hash('Student@123', 11);

  for (let i = 0; i < names.length; i += 1) {
    const [full, gender] = names[i];
    const username = full.toLowerCase().split(' ')[0] + String(i + 1).padStart(2, '0');
    const u = await db.exec(
      `INSERT INTO users (username, email, password_hash, full_name, campus_id, status)
       VALUES (?,?,?,?,?,'active')`,
      [username, `${username}@example.edu.np`, stuPass, full, campus.id],
    );
    await db.exec('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?,?)', [u.insertId, stuRole.id]);
    const s = await db.exec(
      `INSERT INTO students (user_id, admission_no, roll_no, program_id, batch_id, section_id,
                             current_term, admission_date, gender, status)
       VALUES (?,?,?,?,?,?,1,?,?, 'active')`,
      [u.insertId, `${year}-${String(i + 1).padStart(4, '0')}`, String(i + 1),
        prog.insertId, batch.insertId, section.insertId, `${year}-07-15`, gender],
    );
    for (const oid of offeringIds) {
      await db.exec('INSERT IGNORE INTO enrollments (student_id, offering_id) VALUES (?,?)', [s.insertId, oid]);
    }
  }

  // A timetable for the week: each course gets one slot.
  const times = [['09:00:00', '09:55:00'], ['10:00:00', '10:55:00'], ['11:00:00', '11:55:00'],
    ['12:00:00', '12:55:00'], ['13:00:00', '13:55:00']];
  for (let d = 0; d < 5; d += 1) {
    for (let i = 0; i < offeringIds.length; i += 1) {
      const slot = times[(i + d) % times.length];
      await db.exec(
        'INSERT INTO timetable_slots (offering_id, day_of_week, start_time, end_time, room_id) VALUES (?,?,?,?,?)',
        [offeringIds[i], d, slot[0], slot[1], room.insertId],
      );
    }
  }

  await db.exec(
    `INSERT INTO notices (title, body, audience, priority, published_at, status, created_by)
     VALUES (?,?,?,?,NOW(),'published',1)`,
    ['Welcome to the new academic session',
      'Classes begin from the date shown in the academic calendar. Please check your timetable and complete your fee payment before the due date.',
      'all', 'important'],
  );

  return true;
}

// A parent with two children in the college, to exercise the guardian portal
// and its ward switcher. Idempotent: skipped once the login exists.
async function seedDemoGuardian() {
  if (await db.one("SELECT id FROM users WHERE username = 'sita.guardian'")) return false;
  const kids = await db.query(
    `SELECT s.id FROM students s JOIN users u ON u.id = s.user_id
      WHERE u.username IN ('aarati01','bibek02') ORDER BY u.username`,
  );
  if (kids.length < 2) return false;

  const hash = await bcrypt.hash('Guardian@123', 11);
  const u = await db.exec(
    `INSERT INTO users (username, email, password_hash, full_name, phone, status)
     VALUES ('sita.guardian','sita.guardian@example.com',?,'Sita Thapa','9800000099','active')`, [hash],
  );
  const role = await db.one("SELECT id FROM roles WHERE slug = 'guardian'");
  await db.exec('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?,?)', [u.insertId, role.id]);
  const g = await db.exec(
    "INSERT INTO guardians (user_id, full_name, relation, phone, email) VALUES (?, 'Sita Thapa', 'mother', '9800000099', 'sita.guardian@example.com')",
    [u.insertId],
  );
  for (let i = 0; i < kids.length; i += 1) {
    await db.exec('INSERT IGNORE INTO student_guardians (student_id, guardian_id, is_primary) VALUES (?,?,?)',
      [kids[i].id, g.insertId, i === 0 ? 1 : 0]);
  }
  return true;
}

async function main() {
  console.log('seed: writing permission catalogue...');
  const count = await upsertPermissions();
  const allSlugs = (await db.query('SELECT slug FROM permissions')).map((r) => r.slug);
  console.log(`seed: ${count} permissions across ${Object.keys(MODULES).length} modules`);

  console.log('seed: writing roles...');
  await upsertRoles(allSlugs);

  console.log('seed: writing reference data...');
  await seedReference();
  await seedSettings();

  const admin = await seedAdmin();
  if (admin.created) {
    console.log('');
    console.log('  ================ SUPER ADMIN CREATED ================');
    console.log(`   username: ${admin.username}`);
    console.log(`   password: ${admin.password}`);
    console.log('   (you will be asked to change it at first sign-in)');
    console.log('  ====================================================');
    console.log('');
  } else {
    console.log(`seed: super admin "${admin.username}" already exists, left untouched`);
  }

  if (WANT_DEMO) {
    const made = await seedDemo();
    const guardian = await seedDemoGuardian();
    if (guardian) console.log('seed: demo guardian "sita.guardian" linked to two students');
    console.log(made
      ? 'seed: demo department, programme, class, faculty and 8 students created'
      : 'seed: demo data skipped (departments already exist)');
  }

  console.log('seed: done');
  process.exit(0);
}

main().catch((err) => {
  console.error('seed failed:', err);
  process.exit(1);
});
