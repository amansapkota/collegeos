import { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select, Checkbox, StatusBadge, Badge, Stat, Loading, ErrorState, EmptyState, Spinner, useToast, ConfirmButton,
} from '../components/ui';
import { fmtDate, fmtMoney, fmtPercent, initials, percentTone } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import ImportStudents from '../components/ImportStudents';
import { StudentInsightCard } from '../components/AIWidgets';

import {
  Award, BookOpen, ChevronLeft, ClipboardCheck, HeartHandshake, Plus, Receipt, Users,
} from 'lucide-react';

const opts = (rows) => (rows || []).map((r) => ({ value: r.id, label: r.name }));

function AdmitModal({ open, onClose, onDone, lookups }) {
  const toast = useToast();
  const [form, setForm] = useState({ status: 'active', current_term: 1, send_welcome_email: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);

  const set = (k) => (e) => setForm((s) => ({
    ...s,
    [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
  }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.post('/people/students', form);
      // The generated password is shown once and never stored anywhere the
      // office can read it back, so it has to be surfaced here.
      if (result.generatedPassword) setCreated(result);
      else { toast.success('Student admitted'); onDone(); onClose(); }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const close = () => { setCreated(null); setForm({ status: 'active', current_term: 1, send_welcome_email: true }); onClose(); };

  if (created) {
    return (
      <Modal
        open={open}
        onClose={() => { onDone(); close(); }}
        title="Student admitted"
        footer={<button type="button" className="btn-primary" onClick={() => { onDone(); close(); }}>Done</button>}
      >
        <p className="text-sm text-ink-600 dark:text-ink-300">
          <strong>{created.full_name}</strong> has been admitted with admission number{' '}
          <span className="font-mono">{created.admission_no}</span>.
        </p>
        <div className="mt-4 rounded-lg border border-amber-400/50 bg-amber-50 p-4 dark:bg-amber-950/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200">
            Temporary sign-in details
          </p>
          <dl className="mt-2 space-y-1 font-mono text-sm text-amber-900 dark:text-amber-100">
            <div className="flex gap-2"><dt className="w-20 opacity-70">Username</dt><dd>{created.username}</dd></div>
            <div className="flex gap-2"><dt className="w-20 opacity-70">Password</dt><dd>{created.generatedPassword}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
            This password is shown once. It has also been emailed to {created.email}, and the
            student must change it at first sign-in.
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title="Admit a student"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
          <button type="submit" form="admit-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Admit student
          </button>
        </>
      )}
    >
      <form id="admit-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
            {error}
          </div>
        )}

        <p className="text-xs font-semibold uppercase tracking-wide text-ink-500 sm:col-span-2">Personal</p>
        <Field label="Full name" required><Input value={form.full_name || ''} onChange={set('full_name')} required /></Field>
        <Field label="Email" required hint="Their sign-in details go here.">
          <Input type="email" value={form.email || ''} onChange={set('email')} required />
        </Field>
        <Field label="Phone"><Input value={form.phone || ''} onChange={set('phone')} /></Field>
        <Field label="Date of birth"><Input type="date" value={form.dob || ''} onChange={set('dob')} /></Field>
        <Field label="Gender">
          <Select value={form.gender || ''} onChange={set('gender')} placeholder="Not stated"
            options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }, { value: 'other', label: 'Other' }]} />
        </Field>
        <Field label="Blood group"><Input value={form.blood_group || ''} onChange={set('blood_group')} /></Field>
        <Field label="Current address" className="sm:col-span-2"><Input value={form.address_current || ''} onChange={set('address_current')} /></Field>

        <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-ink-500 sm:col-span-2">Academic</p>
        <Field label="Admission number" required hint="Must be unique.">
          <Input value={form.admission_no || ''} onChange={set('admission_no')} required />
        </Field>
        <Field label="Roll number"><Input value={form.roll_no || ''} onChange={set('roll_no')} /></Field>
        <Field label="Programme">
          <Select value={form.program_id || ''} onChange={set('program_id')} options={opts(lookups.programs)} placeholder="Choose…" />
        </Field>
        <Field label="Batch">
          <Select value={form.batch_id || ''} onChange={set('batch_id')} options={opts(lookups.batches)} placeholder="Choose…" />
        </Field>
        <Field label="Section">
          <Select value={form.section_id || ''} onChange={set('section_id')} options={opts(lookups.sections)} placeholder="Choose…" />
        </Field>
        <Field label="Current term"><Input type="number" min="1" value={form.current_term || 1} onChange={set('current_term')} /></Field>
        <Field label="Admission date"><Input type="date" value={form.admission_date || ''} onChange={set('admission_date')} /></Field>
        <Field label="Registration number"><Input value={form.registration_no || ''} onChange={set('registration_no')} /></Field>

        <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-ink-500 sm:col-span-2">Guardian (optional)</p>
        <Field label="Guardian name"><Input value={form.guardian_name || ''} onChange={set('guardian_name')} /></Field>
        <Field label="Relation"><Input value={form.guardian_relation || ''} onChange={set('guardian_relation')} placeholder="father / mother / guardian" /></Field>
        <Field label="Guardian phone"><Input value={form.guardian_phone || ''} onChange={set('guardian_phone')} /></Field>
        <Field label="Guardian email"><Input type="email" value={form.guardian_email || ''} onChange={set('guardian_email')} /></Field>

        <div className="sm:col-span-2">
          <Checkbox
            label="Email the student their sign-in details"
            checked={form.send_welcome_email !== false}
            onChange={set('send_welcome_email')}
          />
        </div>
      </form>
    </Modal>
  );
}

export function StudentList() {
  const { can } = useAuth();
  const { data: lookups } = useFetch('/academics/lookups');
  const list = useList('/people/students');
  const [admitting, setAdmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const navigate = useNavigate();

  return (
    <>
      <PageHeader
        title="Students"
        subtitle="Everyone enrolled, with their programme, batch and status."
        actions={can('students.manage') && (
          <>
            <button type="button" className="btn-secondary" onClick={() => setImporting(true)}>Import CSV</button>
            <button type="button" className="btn-primary" onClick={() => setAdmitting(true)}>
              <Plus /> Admit student
            </button>
          </>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Name, admission no, roll no, email…" className="w-full sm:w-72" />
          <Select value={list.filters.program_id || ''} onChange={(e) => list.setFilter('program_id', e.target.value)}
            options={opts(lookups && lookups.programs)} placeholder="All programmes" className="w-auto" />
          <Select value={list.filters.section_id || ''} onChange={(e) => list.setFilter('section_id', e.target.value)}
            options={opts(lookups && lookups.sections)} placeholder="All sections" className="w-auto" />
          <Select value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}
            options={['active', 'graduated', 'dropped', 'suspended', 'transferred'].map((v) => ({ value: v, label: v }))}
            placeholder="All statuses" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} students</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              onRowClick={(r) => navigate(`/students/${r.id}`)}
              columns={[
                {
                  key: 'full_name',
                  header: 'Student',
                  render: (r) => (
                    <span className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-600/10 text-[11px] font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200">
                        {r.avatar_path
                          ? <img src={api.fileUrl(r.avatar_path)} alt="" className="h-full w-full object-cover" />
                          : initials(r.full_name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink-900 dark:text-white">{r.full_name}</span>
                        <span className="block truncate text-xs text-ink-500">{r.email}</span>
                      </span>
                    </span>
                  ),
                },
                { key: 'admission_no', header: 'Admission no.', render: (r) => <span className="font-mono text-xs">{r.admission_no}</span> },
                { key: 'roll_no', header: 'Roll', className: 'tabular-nums', render: (r) => r.roll_no || '—' },
                { key: 'program_code', header: 'Programme', render: (r) => r.program_code || '—' },
                {
                  key: 'section_name',
                  header: 'Batch / section',
                  render: (r) => (
                    <span className="text-xs text-ink-500">
                      {r.batch_name || '—'}{r.section_name && ` · ${r.section_name}`}
                    </span>
                  ),
                },
                { key: 'current_term', header: 'Term', className: 'tabular-nums' },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              ]}
              rows={list.rows}
              loading={list.loading}
              empty={(
                <EmptyState
                  icon={Users}
                  title="No students yet"
                  message="Admit your first student, or adjust the filters above."
                  action={can('students.manage') && (
                    <button type="button" className="btn-primary" onClick={() => setAdmitting(true)}>Admit student</button>
                  )}
                />
              )}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <ImportStudents open={importing} onClose={() => setImporting(false)} onDone={list.refetch} />

      <AdmitModal
        open={admitting}
        onClose={() => setAdmitting(false)}
        onDone={list.refetch}
        lookups={lookups || {}}
      />
    </>
  );
}

export function StudentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const { data: student, loading, error, refetch } = useFetch(`/people/students/${id}`);
  const { data: attendance } = useFetch(`/attendance/student`, { student_id: id });
  const { data: statement } = useFetch(`/finance/statement`, { student_id: id });
  const [tab, setTab] = useState('overview');

  if (loading) return <Loading rows={8} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!student) return null;

  const remove = async () => {
    try {
      await api.del(`/people/students/${id}`);
      toast.success('Student record deleted');
      navigate('/students');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const TABS = [
    { key: 'overview', label: 'Overview' },
    { key: 'courses', label: `Courses (${(student.enrollments || []).length})` },
    { key: 'attendance', label: 'Attendance' },
    { key: 'results', label: 'Results' },
    { key: 'fees', label: 'Fees' },
    { key: 'guardians', label: `Guardians (${(student.guardians || []).length})` },
  ];

  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/students" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All students</Link>}
        title={student.full_name}
        subtitle={`${student.admission_no}${student.program_name ? ` · ${student.program_name}` : ''}${student.section_name ? ` · Section ${student.section_name}` : ''}`}
        actions={(
          <>
            <StatusBadge status={student.status} />
            {can('students.delete') && (
              <ConfirmButton onConfirm={remove} message="Delete this student and their login?">Delete</ConfirmButton>
            )}
          </>
        )}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Current term" value={student.current_term} />
        <Stat
          label="Attendance"
          value={fmtPercent(attendance && attendance.overall)}
          tone={percentTone(attendance && attendance.overall)}
        />
        <Stat
          label="CGPA"
          value={(student.termResults || []).length ? student.termResults[student.termResults.length - 1].cgpa : '—'}
          tone="brand"
        />
        <Stat
          label="Fees due"
          value={fmtMoney(statement && statement.totals && statement.totals.outstanding)}
          tone={statement && statement.totals && Number(statement.totals.outstanding) > 0 ? 'bad' : 'good'}
        />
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
          <div className="lg:col-span-2"><StudentInsightCard studentId={student.id} /></div>
          <Card title="Personal details">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {[
                ['Full name', student.full_name],
                ['Email', student.email],
                ['Phone', student.phone],
                ['Date of birth', student.dob ? fmtDate(student.dob) : null],
                ['Gender', student.gender],
                ['Blood group', student.blood_group],
                ['Nationality', student.nationality],
                ['Current address', student.address_current],
                ['Permanent address', student.address_permanent],
                ['Emergency contact', student.emergency_contact],
                ['Previous school', student.previous_school],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-ink-500">{k}</dt>
                  <dd className="mt-0.5 break-words">{v || <span className="text-ink-400">—</span>}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title="Academic record">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {[
                ['Admission number', student.admission_no],
                ['Roll number', student.roll_no],
                ['Registration number', student.registration_no],
                ['Symbol number', student.symbol_no],
                ['Programme', student.program_name],
                ['Department', student.department_name],
                ['Batch', student.batch_name],
                ['Section', student.section_name],
                ['Admitted on', student.admission_date ? fmtDate(student.admission_date) : null],
                ['Last sign-in', student.last_login_at ? fmtDate(student.last_login_at) : 'never'],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-ink-500">{k}</dt>
                  <dd className="mt-0.5 break-words">{v || <span className="text-ink-400">—</span>}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      )}

      {tab === 'courses' && (
        <Card bodyClass="">
          <Table
            columns={[
              { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { key: 'title', header: 'Course', render: (r) => <span className="font-medium">{r.title}</span> },
              { key: 'term_name', header: 'Term' },
              { key: 'credit_hours', header: 'Credits', className: 'tabular-nums' },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            rows={student.enrollments}
            keyField="id"
            empty={<EmptyState icon={BookOpen} title="Not enrolled in any course" message="Enrol this student from a class page." />}
          />
        </Card>
      )}

      {tab === 'attendance' && (
        <Card bodyClass="">
          <Table
            columns={[
              { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { key: 'title', header: 'Course' },
              { key: 'term_name', header: 'Term' },
              { key: 'total', header: 'Classes', className: 'tabular-nums' },
              { key: 'present', header: 'Present', className: 'tabular-nums' },
              { key: 'absent', header: 'Absent', className: 'tabular-nums' },
              {
                key: 'percentage',
                header: 'Attendance',
                render: (r) => (
                  <Badge tone={r.percentage >= 75 ? 'green' : r.percentage >= 60 ? 'amber' : 'red'}>
                    {fmtPercent(r.percentage)}
                  </Badge>
                ),
              },
            ]}
            rows={attendance && attendance.courses}
            keyField="offering_id"
            empty={<EmptyState icon={ClipboardCheck} title="No attendance recorded yet" />}
          />
        </Card>
      )}

      {tab === 'results' && (
        <Card
          bodyClass=""
          title="Term results"
          actions={<a className="btn-secondary btn-sm" href={api.docUrl('transcript', student.id)} target="_blank" rel="noreferrer">Transcript PDF</a>}
        >
          <Table
            columns={[
              { key: 'term_name', header: 'Term', render: (r) => <span className="font-medium">{r.term_name}</span> },
              { key: 'gpa', header: 'GPA', className: 'tabular-nums' },
              { key: 'cgpa', header: 'CGPA', className: 'tabular-nums' },
              { key: 'credits_earned', header: 'Credits earned', className: 'tabular-nums' },
              { key: 'rank_in_batch', header: 'Rank', className: 'tabular-nums', render: (r) => r.rank_in_batch || '—' },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            rows={student.termResults}
            empty={<EmptyState icon={Award} title="No published results yet" />}
          />
        </Card>
      )}

      {tab === 'fees' && (
        <Card bodyClass="">
          <Table
            columns={[
              { key: 'invoice_no', header: 'Invoice', render: (r) => <span className="font-mono text-xs">{r.invoice_no}</span> },
              { key: 'title', header: 'For', render: (r) => r.title || r.term_name || '—' },
              { key: 'issue_date', header: 'Issued', render: (r) => fmtDate(r.issue_date) },
              { key: 'due_date', header: 'Due', render: (r) => fmtDate(r.due_date) },
              { key: 'total', header: 'Total', className: 'tabular-nums text-right', render: (r) => fmtMoney(r.total) },
              { key: 'paid', header: 'Paid', className: 'tabular-nums text-right', render: (r) => fmtMoney(r.paid) },
              { key: 'balance', header: 'Balance', className: 'tabular-nums text-right', render: (r) => fmtMoney(r.balance) },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            rows={statement && statement.invoices}
            empty={<EmptyState icon={Receipt} title="No invoices issued" />}
          />
        </Card>
      )}

      {tab === 'guardians' && (
        <Card bodyClass="">
          <Table
            columns={[
              { key: 'full_name', header: 'Name', render: (r) => <span className="font-medium">{r.full_name}</span> },
              { key: 'relation', header: 'Relation' },
              { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
              { key: 'email', header: 'Email', render: (r) => r.email || '—' },
              { key: 'is_primary', header: '', render: (r) => (r.is_primary ? <Badge tone="blue">primary</Badge> : null) },
              {
                key: 'login',
                header: 'Portal login',
                render: (r) => (r.user_id
                  ? <Badge tone="green">has access</Badge>
                  : can('guardians.manage') && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          const res = await api.post(`/people/guardians/${r.id}/create-login`);
                          toast.success(`Login created: ${res.username} / ${res.password}`);
                          refetch();
                        } catch (err) { toast.error(err.message); }
                      }}
                    >
                      Create login
                    </button>
                  )),
              },
            ]}
            rows={student.guardians}
            empty={<EmptyState icon={HeartHandshake} title="No guardian linked" message="Guardians can be given their own portal login." />}
          />
        </Card>
      )}
    </>
  );
}
