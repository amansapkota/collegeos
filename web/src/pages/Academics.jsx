import ResourcePage from '../components/ResourcePage';
import { useFetch } from '../lib/hooks';
import { Badge, StatusBadge } from '../components/ui';
import { fmtDate } from '../lib/format';

// Every academic form needs most of the same dropdowns. One small request per
// screen keeps this simple; the payload is a few hundred rows of id/name and
// the alternative (a shared cache) buys nothing at this size.
function useLookups() {
  const { data } = useFetch('/academics/lookups');
  return data || {};
}

const opts = (rows, labelKey = 'name', valueKey = 'id') => (rows || []).map((r) => ({
  value: r[valueKey], label: r[labelKey],
}));

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

// --- Departments -----------------------------------------------------------

export function Departments() {
  const lk = useLookups();
  return (
    <ResourcePage
      title="Departments"
      subtitle="The academic units the college is organised into."
      endpoint="/academics/departments"
      searchPlaceholder="Search by name or code…"
      emptyTitle="No departments yet"
      emptyMessage="Start here: programmes, courses and staff all belong to a department."
      createLabel="Add department"
      filters={[{ name: 'status', label: 'status', options: STATUS_OPTIONS }]}
      columns={[
        { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
        { key: 'name', header: 'Department', render: (r) => <span className="font-medium">{r.name}</span> },
        { key: 'head_name', header: 'Head', render: (r) => r.head_name || <span className="text-ink-400">—</span> },
        { key: 'campus_name', header: 'Campus', render: (r) => r.campus_name || '—' },
        { key: 'program_count', header: 'Programmes', className: 'tabular-nums' },
        { key: 'staff_count', header: 'Staff', className: 'tabular-nums' },
        { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      fields={[
        { name: 'name', label: 'Name', type: 'text', required: true, colSpan: 2 },
        { name: 'code', label: 'Code', type: 'text', required: true, hint: 'Short identifier, e.g. CSIT' },
        { name: 'campus_id', label: 'Campus', type: 'select', options: () => opts(lk.campuses) },
        { name: 'description', label: 'Description', type: 'textarea', colSpan: 2 },
        { name: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS, default: 'active' },
      ]}
    />
  );
}

// --- Programmes ------------------------------------------------------------

export function Programs() {
  const lk = useLookups();
  return (
    <ResourcePage
      title="Programmes"
      subtitle="Degrees and diplomas offered, with their duration and credit requirement."
      endpoint="/academics/programs"
      searchPlaceholder="Search programmes…"
      emptyTitle="No programmes yet"
      emptyMessage="Add a department first, then the programmes it runs."
      createLabel="Add programme"
      modalSize="lg"
      filters={[
        { name: 'department_id', label: 'departments', options: () => opts(lk.departments) },
        {
          name: 'level',
          label: 'levels',
          options: ['certificate', 'diploma', 'bachelor', 'master', 'phd'].map((v) => ({ value: v, label: v })),
        },
      ]}
      columns={[
        { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
        { key: 'name', header: 'Programme', render: (r) => <span className="font-medium">{r.name}</span> },
        { key: 'department_name', header: 'Department', render: (r) => r.department_name || '—' },
        { key: 'level', header: 'Level', render: (r) => <Badge tone="blue">{r.level}</Badge> },
        { key: 'duration_years', header: 'Years', className: 'tabular-nums' },
        { key: 'total_terms', header: 'Terms', className: 'tabular-nums' },
        { key: 'student_count', header: 'Students', className: 'tabular-nums' },
        { key: 'course_count', header: 'Courses', className: 'tabular-nums' },
      ]}
      fields={[
        { name: 'name', label: 'Name', type: 'text', required: true, colSpan: 2 },
        { name: 'code', label: 'Code', type: 'text', required: true },
        { name: 'department_id', label: 'Department', type: 'select', required: true, options: () => opts(lk.departments) },
        {
          name: 'level',
          label: 'Level',
          type: 'select',
          default: 'bachelor',
          options: ['certificate', 'diploma', 'bachelor', 'master', 'phd'].map((v) => ({ value: v, label: v })),
        },
        { name: 'duration_years', label: 'Duration (years)', type: 'number', step: '0.5', default: 4 },
        { name: 'total_terms', label: 'Total terms', type: 'number', default: 8, hint: 'Semesters or years in the whole programme' },
        { name: 'required_credits', label: 'Credits to graduate', type: 'number' },
        { name: 'affiliation', label: 'Affiliated to', type: 'text', colSpan: 2, placeholder: 'e.g. Tribhuvan University' },
        { name: 'description', label: 'Description', type: 'textarea', colSpan: 2 },
        { name: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS, default: 'active' },
      ]}
    />
  );
}

// --- Courses ---------------------------------------------------------------

export function Courses() {
  const lk = useLookups();
  return (
    <ResourcePage
      title="Courses"
      subtitle="The course catalogue, term by term, for each programme."
      endpoint="/academics/courses"
      searchPlaceholder="Search by code or title…"
      emptyTitle="No courses yet"
      emptyMessage="Add the subjects that make up each programme."
      createLabel="Add course"
      modalSize="lg"
      filters={[
        { name: 'program_id', label: 'programmes', options: () => opts(lk.programs) },
        {
          name: 'type',
          label: 'types',
          options: ['core', 'elective', 'project', 'internship'].map((v) => ({ value: v, label: v })),
        },
      ]}
      columns={[
        { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
        { key: 'title', header: 'Course', render: (r) => <span className="font-medium">{r.title}</span> },
        { key: 'program_code', header: 'Programme', render: (r) => r.program_code || '—' },
        { key: 'term_number', header: 'Term', className: 'tabular-nums' },
        { key: 'credit_hours', header: 'Credits', className: 'tabular-nums' },
        { key: 'type', header: 'Type', render: (r) => <Badge tone={r.type === 'core' ? 'blue' : 'gray'}>{r.type}</Badge> },
        {
          key: 'marks',
          header: 'Marks',
          render: (r) => <span className="text-xs text-ink-500 tabular-nums">{r.theory_marks} + {r.practical_marks}</span>,
        },
      ]}
      fields={[
        { name: 'code', label: 'Course code', type: 'text', required: true },
        { name: 'program_id', label: 'Programme', type: 'select', required: true, options: () => opts(lk.programs) },
        { name: 'title', label: 'Title', type: 'text', required: true, colSpan: 2 },
        { name: 'term_number', label: 'Term number', type: 'number', default: 1, hint: 'Which semester it is taught in' },
        { name: 'credit_hours', label: 'Credit hours', type: 'number', step: '0.5', default: 3 },
        {
          name: 'type',
          label: 'Type',
          type: 'select',
          default: 'core',
          options: ['core', 'elective', 'project', 'internship'].map((v) => ({ value: v, label: v })),
        },
        { name: 'pass_marks', label: 'Pass marks', type: 'number', default: 40 },
        { name: 'theory_marks', label: 'Theory marks', type: 'number', default: 80 },
        { name: 'practical_marks', label: 'Practical marks', type: 'number', default: 20 },
        { name: 'description', label: 'Description', type: 'textarea', colSpan: 2 },
        { name: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS, default: 'active' },
      ]}
    />
  );
}

// --- Batches and sections --------------------------------------------------

export function Batches() {
  const lk = useLookups();
  return (
    <>
      <ResourcePage
        title="Batches"
        subtitle="An intake group moving through a programme together."
        endpoint="/academics/batches"
        searchPlaceholder="Search batches…"
        createLabel="Add batch"
        emptyTitle="No batches yet"
        emptyMessage="A batch is one intake year of a programme, e.g. “2026 Intake”."
        filters={[{ name: 'program_id', label: 'programmes', options: () => opts(lk.programs) }]}
        columns={[
          { key: 'name', header: 'Batch', render: (r) => <span className="font-medium">{r.name}</span> },
          { key: 'program_name', header: 'Programme', render: (r) => r.program_name || '—' },
          { key: 'intake_year', header: 'Intake', className: 'tabular-nums' },
          { key: 'section_count', header: 'Sections', className: 'tabular-nums' },
          { key: 'student_count', header: 'Students', className: 'tabular-nums' },
          { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
        ]}
        fields={[
          { name: 'name', label: 'Name', type: 'text', required: true, placeholder: '2026 Intake' },
          { name: 'program_id', label: 'Programme', type: 'select', required: true, options: () => opts(lk.programs) },
          { name: 'intake_year', label: 'Intake year', type: 'number', required: true, default: new Date().getFullYear() },
          {
            name: 'status',
            label: 'Status',
            type: 'select',
            default: 'running',
            options: ['upcoming', 'running', 'graduated', 'archived'].map((v) => ({ value: v, label: v })),
          },
          { name: 'start_date', label: 'Starts', type: 'date' },
          { name: 'end_date', label: 'Ends', type: 'date' },
        ]}
      />

      <div className="mt-8">
        <ResourcePage
          title="Sections"
          subtitle="Batches are split into sections for teaching."
          endpoint="/academics/sections"
          searchPlaceholder="Search sections…"
          createLabel="Add section"
          emptyTitle="No sections yet"
          emptyMessage="Add at least one section per batch — classes are taught to a section."
          filters={[{ name: 'batch_id', label: 'batches', options: () => opts(lk.batches) }]}
          columns={[
            { key: 'name', header: 'Section', render: (r) => <span className="font-medium">{r.name}</span> },
            { key: 'batch_name', header: 'Batch', render: (r) => r.batch_name || '—' },
            { key: 'program_name', header: 'Programme', render: (r) => r.program_name || '—' },
            { key: 'capacity', header: 'Capacity', className: 'tabular-nums' },
            { key: 'student_count', header: 'Students', className: 'tabular-nums' },
          ]}
          fields={[
            { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'A' },
            { name: 'batch_id', label: 'Batch', type: 'select', required: true, options: () => opts(lk.batches) },
            { name: 'capacity', label: 'Capacity', type: 'number', default: 60 },
          ]}
        />
      </div>
    </>
  );
}

// --- Academic years and terms ----------------------------------------------

export function Terms() {
  const lk = useLookups();

  return (
    <>
      <ResourcePage
        title="Academic years"
        subtitle="The sessions the calendar and results are grouped by."
        endpoint="/academics/years"
        searchPlaceholder="Search years…"
        createLabel="Add year"
        emptyTitle="No academic year yet"
        emptyMessage="Nothing else can be scheduled until one academic year exists."
        columns={[
          {
            key: 'name',
            header: 'Year',
            render: (r) => (
              <span className="flex items-center gap-2">
                <span className="font-medium">{r.name}</span>
                {!!r.is_current && <Badge tone="green">current</Badge>}
              </span>
            ),
          },
          { key: 'start_date', header: 'Starts', render: (r) => fmtDate(r.start_date) },
          { key: 'end_date', header: 'Ends', render: (r) => fmtDate(r.end_date) },
          { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
        ]}
        fields={[
          { name: 'name', label: 'Name', type: 'text', required: true, placeholder: '2026-2027' },
          {
            name: 'status',
            label: 'Status',
            type: 'select',
            default: 'active',
            options: ['planned', 'active', 'closed'].map((v) => ({ value: v, label: v })),
          },
          { name: 'start_date', label: 'Starts', type: 'date', required: true },
          { name: 'end_date', label: 'Ends', type: 'date', required: true },
          { name: 'is_current', label: 'Current year', type: 'checkbox', checkboxLabel: 'Mark as the current academic year' },
        ]}
      />

      <div className="mt-8">
        <ResourcePage
          title="Terms"
          subtitle="Semesters within an academic year. Exactly one is current at a time."
          endpoint="/academics/terms"
          searchPlaceholder="Search terms…"
          createLabel="Add term"
          emptyTitle="No terms yet"
          emptyMessage="Classes, exams and results all hang off a term."
          filters={[{ name: 'academic_year_id', label: 'years', options: () => opts(lk.years) }]}
          columns={[
            {
              key: 'name',
              header: 'Term',
              render: (r) => (
                <span className="flex items-center gap-2">
                  <span className="font-medium">{r.name}</span>
                  {!!r.is_current && <Badge tone="green">current</Badge>}
                </span>
              ),
            },
            { key: 'academic_year_name', header: 'Year', render: (r) => r.academic_year_name || '—' },
            { key: 'number', header: 'No.', className: 'tabular-nums' },
            { key: 'start_date', header: 'Starts', render: (r) => fmtDate(r.start_date) },
            { key: 'end_date', header: 'Ends', render: (r) => fmtDate(r.end_date) },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]}
          fields={[
            { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Semester I' },
            { name: 'academic_year_id', label: 'Academic year', type: 'select', required: true, options: () => opts(lk.years) },
            { name: 'number', label: 'Term number', type: 'number', default: 1 },
            {
              name: 'status',
              label: 'Status',
              type: 'select',
              default: 'active',
              options: ['planned', 'active', 'closed'].map((v) => ({ value: v, label: v })),
            },
            { name: 'start_date', label: 'Starts', type: 'date', required: true },
            { name: 'end_date', label: 'Ends', type: 'date', required: true },
            { name: 'is_current', label: 'Current term', type: 'checkbox', checkboxLabel: 'Mark as the current term', colSpan: 2 },
          ]}
        />
      </div>
    </>
  );
}

// --- Rooms -----------------------------------------------------------------

export function Rooms() {
  const lk = useLookups();
  return (
    <ResourcePage
      title="Rooms"
      subtitle="Lecture halls and laboratories, used for the timetable and exam seating."
      endpoint="/academics/rooms"
      searchPlaceholder="Search rooms…"
      createLabel="Add room"
      emptyTitle="No rooms yet"
      emptyMessage="Adding rooms lets the timetable warn you about double bookings."
      filters={[
        { name: 'campus_id', label: 'campuses', options: () => opts(lk.campuses) },
        {
          name: 'type',
          label: 'types',
          options: ['lecture', 'lab', 'seminar', 'hall', 'other'].map((v) => ({ value: v, label: v })),
        },
      ]}
      columns={[
        { key: 'name', header: 'Room', render: (r) => <span className="font-medium">{r.name}</span> },
        { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code || '—'}</span> },
        { key: 'campus_name', header: 'Campus', render: (r) => r.campus_name || '—' },
        { key: 'type', header: 'Type', render: (r) => <Badge>{r.type}</Badge> },
        { key: 'capacity', header: 'Seats', className: 'tabular-nums' },
      ]}
      fields={[
        { name: 'name', label: 'Name', type: 'text', required: true },
        { name: 'code', label: 'Code', type: 'text' },
        { name: 'campus_id', label: 'Campus', type: 'select', options: () => opts(lk.campuses) },
        {
          name: 'type',
          label: 'Type',
          type: 'select',
          default: 'lecture',
          options: ['lecture', 'lab', 'seminar', 'hall', 'other'].map((v) => ({ value: v, label: v })),
        },
        { name: 'capacity', label: 'Capacity', type: 'number', default: 40 },
      ]}
    />
  );
}

// --- Campuses --------------------------------------------------------------

export function Campuses() {
  return (
    <ResourcePage
      title="Campuses"
      subtitle="Separate sites the institution operates."
      endpoint="/academics/campuses"
      searchPlaceholder="Search campuses…"
      createLabel="Add campus"
      emptyTitle="No campuses yet"
      columns={[
        {
          key: 'name',
          header: 'Campus',
          render: (r) => (
            <span className="flex items-center gap-2">
              <span className="font-medium">{r.name}</span>
              {!!r.is_main && <Badge tone="blue">main</Badge>}
            </span>
          ),
        },
        { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
        { key: 'city', header: 'City', render: (r) => r.city || '—' },
        { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
        { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      fields={[
        { name: 'name', label: 'Name', type: 'text', required: true },
        { name: 'code', label: 'Code', type: 'text', required: true },
        { name: 'address', label: 'Address', type: 'text', colSpan: 2 },
        { name: 'city', label: 'City', type: 'text' },
        { name: 'phone', label: 'Phone', type: 'text' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'is_main', label: 'Main campus', type: 'checkbox', checkboxLabel: 'This is the main campus' },
        { name: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS, default: 'active' },
      ]}
    />
  );
}
