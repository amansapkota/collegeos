'use strict';
// Campus -> academic year -> term, and department -> programme -> batch ->
// section, plus rooms and the course catalogue. Structure only; who is in it
// lives in people.js and offerings.js.
const express = require('express');
const db = require('../config/db');
const { crudRouter } = require('./_crud');
const { can } = require('../middleware/rbac');
const { audit } = require('../middleware/audit');
const { ApiError, asyncHandler } = require('../utils/http');
const { V } = require('../utils/validate');

const router = express.Router();
const VIEW = 'academics.view';
const MANAGE = 'academics.manage';

// --- Campuses --------------------------------------------------------------
router.use('/campuses', crudRouter({
  table: 'campuses',
  entity: 'campus',
  viewPerm: VIEW,
  managePerm: MANAGE,
  searchable: ['campuses.name', 'campuses.code', 'campuses.city'],
  filters: { status: 'campuses.status' },
  orderBy: 'campuses.is_main DESC, campuses.name ASC',
  parse: (b, req, isUpdate) => ({
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 150 }),
    code: V.str(b.code, { field: 'Code', required: !isUpdate, max: 30 }),
    address: V.str(b.address, { field: 'Address', max: 255 }),
    city: V.str(b.city, { field: 'City', max: 100 }),
    phone: V.str(b.phone, { field: 'Phone', max: 40 }),
    email: V.email(b.email, { field: 'Email' }),
    is_main: V.bool(b.is_main, { field: 'Main campus' }),
    status: V.enum_(b.status, ['active', 'inactive'], { field: 'Status', fallback: undefined }),
  }),
}));

// --- Academic years --------------------------------------------------------
router.use('/years', crudRouter({
  table: 'academic_years',
  entity: 'academic_year',
  viewPerm: VIEW,
  managePerm: MANAGE,
  searchable: ['academic_years.name'],
  orderBy: 'academic_years.start_date DESC',
  parse: (b, req, isUpdate) => ({
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 60 }),
    start_date: V.date(b.start_date, { field: 'Start date', required: !isUpdate }),
    end_date: V.date(b.end_date, { field: 'End date', required: !isUpdate }),
    is_current: V.bool(b.is_current, { field: 'Current' }),
    status: V.enum_(b.status, ['planned', 'active', 'closed'], { field: 'Status', fallback: undefined }),
  }),
}));

// Exactly one year and one term may be current, so setting one clears the rest.
router.post('/years/:id/set-current', can(MANAGE), asyncHandler(async (req, res) => {
  const year = await db.one('SELECT id FROM academic_years WHERE id = ?', [req.params.id]);
  if (!year) throw ApiError.notFound('Academic year not found');
  await db.tx(async (t) => {
    await t.exec('UPDATE academic_years SET is_current = 0');
    await t.exec("UPDATE academic_years SET is_current = 1, status = 'active' WHERE id = ?", [year.id]);
  });
  await audit(req, 'academic_year.set_current', 'academic_year', year.id);
  res.json({ ok: true });
}));

// --- Terms -----------------------------------------------------------------
router.use('/terms', crudRouter({
  table: 'terms',
  entity: 'term',
  viewPerm: VIEW,
  managePerm: MANAGE,
  columns: 'terms.*, ay.name AS academic_year_name',
  fromSql: 'FROM terms LEFT JOIN academic_years ay ON ay.id = terms.academic_year_id',
  searchable: ['terms.name'],
  filters: { academic_year_id: 'terms.academic_year_id', status: 'terms.status' },
  orderBy: 'terms.start_date DESC',
  parse: (b, req, isUpdate) => ({
    academic_year_id: V.int(b.academic_year_id, { field: 'Academic year', required: !isUpdate }),
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 60 }),
    number: V.int(b.number, { field: 'Term number', min: 1, max: 20 }),
    start_date: V.date(b.start_date, { field: 'Start date', required: !isUpdate }),
    end_date: V.date(b.end_date, { field: 'End date', required: !isUpdate }),
    is_current: V.bool(b.is_current, { field: 'Current' }),
    status: V.enum_(b.status, ['planned', 'active', 'closed'], { field: 'Status', fallback: undefined }),
  }),
}));

router.post('/terms/:id/set-current', can(MANAGE), asyncHandler(async (req, res) => {
  const term = await db.one('SELECT id FROM terms WHERE id = ?', [req.params.id]);
  if (!term) throw ApiError.notFound('Term not found');
  await db.tx(async (t) => {
    await t.exec('UPDATE terms SET is_current = 0');
    await t.exec("UPDATE terms SET is_current = 1, status = 'active' WHERE id = ?", [term.id]);
  });
  await audit(req, 'term.set_current', 'term', term.id);
  res.json({ ok: true });
}));

// --- Departments -----------------------------------------------------------
router.use('/departments', crudRouter({
  table: 'departments',
  entity: 'department',
  viewPerm: VIEW,
  managePerm: MANAGE,
  columns: `departments.*, c.name AS campus_name, u.full_name AS head_name,
            (SELECT COUNT(*) FROM programs p WHERE p.department_id = departments.id) AS program_count,
            (SELECT COUNT(*) FROM staff s WHERE s.department_id = departments.id) AS staff_count`,
  fromSql: `FROM departments
            LEFT JOIN campuses c ON c.id = departments.campus_id
            LEFT JOIN users u ON u.id = departments.head_user_id`,
  searchable: ['departments.name', 'departments.code'],
  filters: { campus_id: 'departments.campus_id', status: 'departments.status' },
  orderBy: 'departments.name ASC',
  parse: (b, req, isUpdate) => ({
    campus_id: V.int(b.campus_id, { field: 'Campus' }),
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 150 }),
    code: V.str(b.code, { field: 'Code', required: !isUpdate, max: 30 }),
    head_user_id: V.int(b.head_user_id, { field: 'Head of department' }),
    description: V.str(b.description, { field: 'Description' }),
    status: V.enum_(b.status, ['active', 'inactive'], { field: 'Status', fallback: undefined }),
  }),
}));

// --- Programmes ------------------------------------------------------------
router.use('/programs', crudRouter({
  table: 'programs',
  entity: 'program',
  viewPerm: VIEW,
  managePerm: MANAGE,
  columns: `programs.*, d.name AS department_name, d.code AS department_code,
            (SELECT COUNT(*) FROM courses c WHERE c.program_id = programs.id) AS course_count,
            (SELECT COUNT(*) FROM students s WHERE s.program_id = programs.id AND s.status = 'active') AS student_count`,
  fromSql: 'FROM programs LEFT JOIN departments d ON d.id = programs.department_id',
  searchable: ['programs.name', 'programs.code'],
  filters: { department_id: 'programs.department_id', level: 'programs.level', status: 'programs.status' },
  orderBy: 'programs.name ASC',
  parse: (b, req, isUpdate) => ({
    department_id: V.int(b.department_id, { field: 'Department', required: !isUpdate }),
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 150 }),
    code: V.str(b.code, { field: 'Code', required: !isUpdate, max: 30 }),
    level: V.enum_(b.level, ['certificate', 'diploma', 'bachelor', 'master', 'phd'], { field: 'Level', fallback: undefined }),
    duration_years: V.num(b.duration_years, { field: 'Duration', min: 0.5, max: 12 }),
    total_terms: V.int(b.total_terms, { field: 'Total terms', min: 1, max: 24 }),
    required_credits: V.num(b.required_credits, { field: 'Required credits', min: 0, max: 1000 }),
    affiliation: V.str(b.affiliation, { field: 'Affiliation', max: 150 }),
    description: V.str(b.description, { field: 'Description' }),
    status: V.enum_(b.status, ['active', 'inactive'], { field: 'Status', fallback: undefined }),
  }),
}));

// --- Batches ---------------------------------------------------------------
router.use('/batches', crudRouter({
  table: 'batches',
  entity: 'batch',
  viewPerm: VIEW,
  managePerm: MANAGE,
  columns: `batches.*, p.name AS program_name, p.code AS program_code,
            (SELECT COUNT(*) FROM sections s WHERE s.batch_id = batches.id) AS section_count,
            (SELECT COUNT(*) FROM students st WHERE st.batch_id = batches.id AND st.status = 'active') AS student_count`,
  fromSql: 'FROM batches LEFT JOIN programs p ON p.id = batches.program_id',
  searchable: ['batches.name'],
  filters: { program_id: 'batches.program_id', status: 'batches.status', intake_year: 'batches.intake_year' },
  orderBy: 'batches.intake_year DESC, batches.name ASC',
  parse: (b, req, isUpdate) => ({
    program_id: V.int(b.program_id, { field: 'Programme', required: !isUpdate }),
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 80 }),
    intake_year: V.int(b.intake_year, { field: 'Intake year', required: !isUpdate, min: 1980, max: 2200 }),
    start_date: V.date(b.start_date, { field: 'Start date' }),
    end_date: V.date(b.end_date, { field: 'End date' }),
    status: V.enum_(b.status, ['upcoming', 'running', 'graduated', 'archived'], { field: 'Status', fallback: undefined }),
  }),
}));

// --- Sections --------------------------------------------------------------
router.use('/sections', crudRouter({
  table: 'sections',
  entity: 'section',
  viewPerm: VIEW,
  managePerm: MANAGE,
  columns: `sections.*, b.name AS batch_name, p.name AS program_name,
            (SELECT COUNT(*) FROM students st WHERE st.section_id = sections.id AND st.status = 'active') AS student_count`,
  fromSql: `FROM sections
            LEFT JOIN batches b ON b.id = sections.batch_id
            LEFT JOIN programs p ON p.id = b.program_id`,
  searchable: ['sections.name'],
  filters: { batch_id: 'sections.batch_id' },
  orderBy: 'sections.name ASC',
  parse: (b, req, isUpdate) => ({
    batch_id: V.int(b.batch_id, { field: 'Batch', required: !isUpdate }),
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 40 }),
    capacity: V.int(b.capacity, { field: 'Capacity', min: 1, max: 2000 }),
  }),
}));

// --- Rooms -----------------------------------------------------------------
router.use('/rooms', crudRouter({
  table: 'rooms',
  entity: 'room',
  viewPerm: VIEW,
  managePerm: MANAGE,
  columns: 'rooms.*, c.name AS campus_name',
  fromSql: 'FROM rooms LEFT JOIN campuses c ON c.id = rooms.campus_id',
  searchable: ['rooms.name', 'rooms.code'],
  filters: { campus_id: 'rooms.campus_id', type: 'rooms.type' },
  orderBy: 'rooms.name ASC',
  parse: (b, req, isUpdate) => ({
    campus_id: V.int(b.campus_id, { field: 'Campus' }),
    name: V.str(b.name, { field: 'Name', required: !isUpdate, max: 80 }),
    code: V.str(b.code, { field: 'Code', max: 30 }),
    capacity: V.int(b.capacity, { field: 'Capacity', min: 1, max: 5000 }),
    type: V.enum_(b.type, ['lecture', 'lab', 'seminar', 'hall', 'other'], { field: 'Type', fallback: undefined }),
  }),
}));

// --- Courses ---------------------------------------------------------------
router.use('/courses', crudRouter({
  table: 'courses',
  entity: 'course',
  viewPerm: VIEW,
  managePerm: MANAGE,
  columns: `courses.*, p.name AS program_name, p.code AS program_code, d.name AS department_name`,
  fromSql: `FROM courses
            LEFT JOIN programs p ON p.id = courses.program_id
            LEFT JOIN departments d ON d.id = p.department_id`,
  searchable: ['courses.code', 'courses.title'],
  filters: {
    program_id: 'courses.program_id',
    term_number: 'courses.term_number',
    type: 'courses.type',
    status: 'courses.status',
  },
  orderBy: 'courses.term_number ASC, courses.code ASC',
  parse: (b, req, isUpdate) => ({
    program_id: V.int(b.program_id, { field: 'Programme', required: !isUpdate }),
    code: V.str(b.code, { field: 'Code', required: !isUpdate, max: 40 }),
    title: V.str(b.title, { field: 'Title', required: !isUpdate, max: 190 }),
    credit_hours: V.num(b.credit_hours, { field: 'Credit hours', min: 0, max: 60 }),
    term_number: V.int(b.term_number, { field: 'Term', min: 1, max: 24 }),
    type: V.enum_(b.type, ['core', 'elective', 'project', 'internship'], { field: 'Type', fallback: undefined }),
    theory_marks: V.int(b.theory_marks, { field: 'Theory marks', min: 0, max: 1000 }),
    practical_marks: V.int(b.practical_marks, { field: 'Practical marks', min: 0, max: 1000 }),
    pass_marks: V.int(b.pass_marks, { field: 'Pass marks', min: 0, max: 1000 }),
    description: V.str(b.description, { field: 'Description' }),
    status: V.enum_(b.status, ['active', 'inactive'], { field: 'Status', fallback: undefined }),
  }),
}));

// Flat option lists for dropdowns: one call instead of six, because every form
// in the app needs most of these at once.
router.get('/lookups', can(VIEW, 'dashboard.view'), asyncHandler(async (req, res) => {
  const [campuses, years, terms, departments, programs, batches, sections, rooms, examTypes] = await Promise.all([
    db.query('SELECT id, name, code, is_main FROM campuses ORDER BY is_main DESC, name'),
    db.query('SELECT id, name, is_current FROM academic_years ORDER BY start_date DESC'),
    db.query('SELECT id, academic_year_id, name, number, is_current FROM terms ORDER BY start_date DESC'),
    db.query('SELECT id, campus_id, name, code FROM departments ORDER BY name'),
    db.query('SELECT id, department_id, name, code, total_terms FROM programs ORDER BY name'),
    db.query('SELECT id, program_id, name, intake_year FROM batches ORDER BY intake_year DESC, name'),
    db.query('SELECT id, batch_id, name FROM sections ORDER BY name'),
    db.query('SELECT id, campus_id, name, capacity, type FROM rooms ORDER BY name'),
    db.query('SELECT id, name, slug, counts_toward FROM exam_types ORDER BY id'),
  ]);
  res.json({ campuses, years, terms, departments, programs, batches, sections, rooms, examTypes });
}));

module.exports = router;
