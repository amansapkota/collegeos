import { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select,
  StatusBadge, Badge, Loading, ErrorState, EmptyState, Spinner, useToast, Stat,
  ConfirmButton, Checkbox,
} from '../components/ui';
import {
  fmtTime, fmtDate, DAY_NAMES,
} from '../lib/format';
import { useAuth } from '../context/AuthContext';

import {
  BookOpen, CalendarClock, ChevronLeft, GraduationCap, NotebookPen, Plus, Users, X,
} from 'lucide-react';

const opts = (rows, label = 'name') => (rows || []).map((r) => ({ value: r.id, label: r[label] }));

export function ClassList() {
  const { can, hasRole } = useAuth();
  const navigate = useNavigate();
  const { data: lookups } = useFetch('/academics/lookups');
  const isTeacherOnly = hasRole('faculty') && !can('offerings.manage');
  const list = useList('/offerings', isTeacherOnly ? { mine: 'true' } : {});
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const toast = useToast();

  const { data: faculty } = useFetch(can('offerings.manage') ? '/people/staff' : null, { staff_type: 'faculty', limit: 200 });

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.post('/offerings', form);
      toast.success('Class created');
      setCreating(false);
      setForm({});
      navigate(`/classes/${created.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Classes"
        subtitle="A course taught in a term to a section — where attendance, materials, assignments and marks live."
        actions={can('offerings.manage') && (
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus /> New class
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Course code or title…" className="w-full sm:w-64" />
          <Select value={list.filters.term_id || ''} onChange={(e) => list.setFilter('term_id', e.target.value)}
            options={opts(lookups && lookups.terms)} placeholder="All terms" className="w-auto" />
          <Select value={list.filters.program_id || ''} onChange={(e) => list.setFilter('program_id', e.target.value)}
            options={opts(lookups && lookups.programs)} placeholder="All programmes" className="w-auto" />
          {!isTeacherOnly && (
            <Checkbox
              label="Only mine"
              checked={list.filters.mine === 'true'}
              onChange={(e) => list.setFilter('mine', e.target.checked ? 'true' : '')}
            />
          )}
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} classes</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              onRowClick={(r) => navigate(`/classes/${r.id}`)}
              columns={[
                { key: 'course_code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.course_code}</span> },
                { key: 'course_title', header: 'Course', render: (r) => <span className="font-medium">{r.course_title}</span> },
                {
                  key: 'section_name',
                  header: 'Section',
                  render: (r) => (
                    <span className="text-xs text-ink-500">
                      {r.batch_name || '—'}{r.section_name && ` · ${r.section_name}`}
                    </span>
                  ),
                },
                { key: 'faculty_name', header: 'Teacher', render: (r) => r.faculty_name || <span className="text-amber-600">unassigned</span> },
                {
                  key: 'term_name',
                  header: 'Term',
                  render: (r) => (
                    <span className="flex items-center gap-1.5">
                      {r.term_name}
                      {!!r.term_is_current && <Badge tone="green">current</Badge>}
                    </span>
                  ),
                },
                { key: 'student_count', header: 'Students', className: 'tabular-nums' },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              ]}
              rows={list.rows}
              loading={list.loading}
              empty={(
                <EmptyState
                  icon={GraduationCap}
                  title="No classes yet"
                  message="Create a class by pairing a course with a term and a section."
                  action={can('offerings.manage') && (
                    <button type="button" className="btn-primary" onClick={() => setCreating(true)}>New class</button>
                  )}
                />
              )}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New class"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" form="class-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Create
            </button>
          </>
        )}
      >
        <form id="class-form" onSubmit={create} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Course" required className="sm:col-span-2">
            <CourseSelect value={form.course_id || ''} onChange={set('course_id')} />
          </Field>
          <Field label="Term" required>
            <Select value={form.term_id || ''} onChange={set('term_id')} options={opts(lookups && lookups.terms)} placeholder="Choose…" />
          </Field>
          <Field label="Section">
            <Select value={form.section_id || ''} onChange={set('section_id')} options={opts(lookups && lookups.sections)} placeholder="Choose…" />
          </Field>
          <Field label="Teacher" hint="Only faculty can take attendance and enter marks.">
            <Select
              value={form.faculty_id || ''}
              onChange={set('faculty_id')}
              placeholder="Assign later"
              options={((faculty && faculty.data) || []).map((f) => ({ value: f.user_id, label: f.full_name }))}
            />
          </Field>
          <Field label="Room">
            <Select value={form.room_id || ''} onChange={set('room_id')} options={opts(lookups && lookups.rooms)} placeholder="Choose…" />
          </Field>
        </form>
      </Modal>
    </>
  );
}

function CourseSelect({ value, onChange }) {
  const { data } = useFetch('/academics/courses', { limit: 500 });
  const rows = (data && data.data) || [];
  return (
    <Select
      value={value}
      onChange={onChange}
      placeholder="Choose a course…"
      options={rows.map((c) => ({ value: c.id, label: `${c.code} — ${c.title}` }))}
    />
  );
}

export function ClassDetail() {
  const { id } = useParams();
  const { can, hasRole } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('overview');

  const offering = useFetch(`/offerings/${id}`);
  const students = useFetch(`/offerings/${id}/students`);
  const materials = useFetch('/lms/materials', { offering_id: id, limit: 100 });
  const assignments = useFetch('/lms/assignments', { offering_id: id, limit: 100 });

  const [enrolling, setEnrolling] = useState(false);
  const [slotOpen, setSlotOpen] = useState(false);

  if (offering.loading) return <Loading rows={8} />;
  if (offering.error) return <ErrorState error={offering.error} onRetry={offering.refetch} />;
  const c = offering.data;
  if (!c) return null;

  const isTeacher = can('offerings.manage') || hasRole('super_admin');
  const counts = c.counts || {};

  const enrolSection = async () => {
    try {
      const res = await api.post(`/offerings/${id}/enroll`, {});
      toast.success(`${res.enrolled} student(s) enrolled`);
      students.refetch();
      offering.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setEnrolling(false);
    }
  };

  const TABS = [
    { key: 'overview', label: 'Overview' },
    { key: 'students', label: `Students (${(students.data || []).length})` },
    { key: 'materials', label: `Materials (${counts.materials || 0})` },
    { key: 'assignments', label: `Assignments (${counts.assignments || 0})` },
  ];

  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/classes" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All classes</Link>}
        title={c.course_title}
        subtitle={`${c.course_code} · ${c.term_name}${c.section_name ? ` · Section ${c.section_name}` : ''}${c.faculty_name ? ` · ${c.faculty_name}` : ''}`}
        actions={(
          <>
            <Link to={`/attendance?offering_id=${id}`} className="btn-secondary">Take attendance</Link>
            <StatusBadge status={c.status} />
          </>
        )}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Students" value={c.student_count} />
        <Stat label="Materials" value={counts.materials} />
        <Stat label="Assignments" value={counts.assignments} />
        <Stat label="Registers taken" value={counts.sessions} />
      </div>

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-ink-200 dark:border-ink-800">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm transition ${
              tab === t.key
                ? 'border-brand-600 font-medium text-brand-700 dark:border-brand-400 dark:text-brand-300'
                : 'border-transparent text-ink-500 hover:text-ink-800 dark:hover:text-ink-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card title="Class details">
            <dl className="space-y-3 text-sm">
              {[
                ['Course', `${c.course_code} — ${c.course_title}`],
                ['Programme', c.program_name],
                ['Credit hours', c.credit_hours],
                ['Term', c.term_name],
                ['Batch / section', `${c.batch_name || '—'}${c.section_name ? ` · ${c.section_name}` : ''}`],
                ['Teacher', c.faculty_name],
                ['Room', c.room_name],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-ink-500">{k}</dt>
                  <dd className="text-right">{v || <span className="text-ink-400">—</span>}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card
            title="Weekly timetable"
            bodyClass=""
            actions={can('timetable.manage') && (
              <button type="button" className="btn-secondary btn-sm" onClick={() => setSlotOpen(true)}>Add slot</button>
            )}
          >
            {!c.timetable || c.timetable.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No slots scheduled" message="Add the weekly meeting times for this class." />
            ) : (
              <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
                {c.timetable.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                    <span className="w-24 text-sm font-medium">{DAY_NAMES[s.day_of_week]}</span>
                    <span className="flex-1 text-sm tabular-nums text-ink-600 dark:text-ink-300">
                      {fmtTime(s.start_time)} – {fmtTime(s.end_time)}
                    </span>
                    {s.room_name && <span className="text-xs text-ink-500">{s.room_name}</span>}
                    {s.kind !== 'lecture' && <Badge tone="cyan">{s.kind}</Badge>}
                    {can('timetable.manage') && (
                      <ConfirmButton
                        className="btn-ghost btn-sm text-red-600"
                        message="Remove?"
                        onConfirm={async () => {
                          await api.del(`/offerings/timetable/${s.id}`);
                          offering.refetch();
                        }}
                      >
                        <X className="h-4 w-4" />
                      </ConfirmButton>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'students' && (
        <Card
          bodyClass=""
          actions={can('enrollment.manage') && (
            <button type="button" className="btn-primary btn-sm" onClick={() => setEnrolling(true)}>
              Enrol section
            </button>
          )}
          title="Enrolled students"
        >
          <Table
            keyField="student_id"
            columns={[
              { key: 'roll_no', header: 'Roll', className: 'tabular-nums w-16', render: (r) => r.roll_no || '—' },
              {
                key: 'full_name',
                header: 'Student',
                render: (r) => (
                  <Link to={`/students/${r.student_id}`} className="font-medium hover:underline">{r.full_name}</Link>
                ),
              },
              { key: 'admission_no', header: 'Admission no.', render: (r) => <span className="font-mono text-xs">{r.admission_no}</span> },
              { key: 'email', header: 'Email', render: (r) => <span className="text-xs text-ink-500">{r.email}</span> },
              { key: 'enrollment_status', header: 'Status', render: (r) => <StatusBadge status={r.enrollment_status} /> },
              ...(can('enrollment.manage') ? [{
                key: '_a',
                header: '',
                className: 'text-right',
                render: (r) => (
                  <ConfirmButton
                    message="Remove from class?"
                    onConfirm={async () => {
                      await api.del(`/offerings/${id}/enroll/${r.student_id}`);
                      students.refetch();
                      offering.refetch();
                    }}
                  >
                    Drop
                  </ConfirmButton>
                ),
              }] : []),
            ]}
            rows={students.data}
            loading={students.loading}
            empty={(
              <EmptyState
                icon={Users}
                title="Nobody enrolled yet"
                message="Enrol the whole section in one step."
                action={can('enrollment.manage') && (
                  <button type="button" className="btn-primary" onClick={() => setEnrolling(true)}>Enrol section</button>
                )}
              />
            )}
          />
        </Card>
      )}

      {tab === 'materials' && (
        <Card title="Notes & materials" bodyClass="" actions={<Link to={`/materials?offering_id=${id}`} className="btn-secondary btn-sm">Manage</Link>}>
          <Table
            columns={[
              { key: 'title', header: 'Title', render: (r) => <span className="font-medium">{r.title}</span> },
              { key: 'kind', header: 'Type', render: (r) => <Badge>{r.kind}</Badge> },
              { key: 'week_number', header: 'Week', className: 'tabular-nums', render: (r) => r.week_number || '—' },
              { key: 'created_at', header: 'Posted', render: (r) => fmtDate(r.created_at) },
              {
                key: '_d',
                header: '',
                className: 'text-right',
                render: (r) => (r.file_path
                  ? <a className="btn-secondary btn-sm" href={api.fileUrl(r.file_path, true)}>Download</a>
                  : r.url ? <a className="btn-secondary btn-sm" href={r.url} target="_blank" rel="noreferrer">Open</a> : null),
              },
            ]}
            rows={(materials.data && materials.data.data) || []}
            loading={materials.loading}
            empty={<EmptyState icon={BookOpen} title="No materials posted" />}
          />
        </Card>
      )}

      {tab === 'assignments' && (
        <Card title="Assignments" bodyClass="" actions={<Link to={`/assignments?offering_id=${id}`} className="btn-secondary btn-sm">Manage</Link>}>
          <Table
            columns={[
              {
                key: 'title',
                header: 'Title',
                render: (r) => <Link to={`/assignments/${r.id}`} className="font-medium hover:underline">{r.title}</Link>,
              },
              { key: 'due_at', header: 'Due', render: (r) => (r.due_at ? fmtDate(r.due_at) : 'no deadline') },
              { key: 'max_marks', header: 'Marks', className: 'tabular-nums' },
              {
                key: 'submission_count',
                header: 'Submitted',
                className: 'tabular-nums',
                render: (r) => `${r.submission_count ?? 0} / ${r.class_size ?? 0}`,
              },
              { key: 'graded_count', header: 'Graded', className: 'tabular-nums' },
            ]}
            rows={(assignments.data && assignments.data.data) || []}
            loading={assignments.loading}
            empty={<EmptyState icon={NotebookPen} title="No assignments set" />}
          />
        </Card>
      )}

      <Modal
        open={enrolling}
        onClose={() => setEnrolling(false)}
        title="Enrol students"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setEnrolling(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={enrolSection}>Enrol everyone</button>
          </>
        )}
      >
        <p className="text-sm text-ink-600 dark:text-ink-300">
          This enrols every active student in{' '}
          <strong>{c.section_name ? `section ${c.section_name}` : 'the class section'}</strong> into{' '}
          <strong>{c.course_code}</strong>.
        </p>
        <p className="mt-2 text-xs text-ink-500">
          Running it again is harmless — students already enrolled are left as they are.
        </p>
      </Modal>

      <TimetableSlotModal
        open={slotOpen}
        onClose={() => setSlotOpen(false)}
        offeringId={id}
        onDone={offering.refetch}
      />
    </>
  );
}

function TimetableSlotModal({ open, onClose, offeringId, onDone }) {
  const { data: lookups } = useFetch('/academics/lookups');
  const toast = useToast();
  const [form, setForm] = useState({ day_of_week: 1, kind: 'lecture' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/offerings/${offeringId}/timetable`, form);
      toast.success('Slot added');
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a timetable slot"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="slot-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Add
          </button>
        </>
      )}
    >
      <form id="slot-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
            {error}
          </div>
        )}
        <Field label="Day" required className="sm:col-span-2">
          <Select value={form.day_of_week} onChange={set('day_of_week')}
            options={DAY_NAMES.map((d, i) => ({ value: i, label: d }))} placeholder={undefined} />
        </Field>
        <Field label="Starts" required><Input type="time" value={form.start_time || ''} onChange={set('start_time')} required /></Field>
        <Field label="Ends" required><Input type="time" value={form.end_time || ''} onChange={set('end_time')} required /></Field>
        <Field label="Room" hint="A clash in the same room is rejected.">
          <Select value={form.room_id || ''} onChange={set('room_id')} options={opts(lookups && lookups.rooms)} placeholder="No room" />
        </Field>
        <Field label="Kind">
          <Select value={form.kind} onChange={set('kind')}
            options={['lecture', 'lab', 'tutorial'].map((v) => ({ value: v, label: v }))} placeholder={undefined} />
        </Field>
      </form>
    </Modal>
  );
}
