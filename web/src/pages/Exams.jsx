import { useState, useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select,
  Checkbox, Badge, StatusBadge, Loading, ErrorState, EmptyState, Spinner,
  useToast, Stat, ConfirmButton,
} from '../components/ui';
import { fmtDate, fmtTime, fmtPercent, fmtNumber } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useWard } from '../context/WardContext';

import {
  Award, BarChart3, BookMarked, CalendarClock, ChevronLeft, ClipboardList, PenLine, Plus,
} from 'lucide-react';

const opts = (rows) => (rows || []).map((r) => ({ value: r.id, label: r.name }));

// =========================================================================
// Exams
// =========================================================================

export function ExamList() {
  const { can } = useAuth();
  const toast = useToast();
  const { data: lookups } = useFetch('/academics/lookups');
  const list = useList('/exams');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ status: 'draft' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/exams', form);
      toast.success('Exam created');
      setOpen(false);
      setForm({ status: 'draft' });
      list.refetch();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Examinations"
        subtitle="Create an exam, schedule it across classes, then enter marks."
        actions={can('exams.manage') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> New exam
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Search exams…" className="w-full sm:w-64" />
          <Select value={list.filters.term_id || ''} onChange={(e) => list.setFilter('term_id', e.target.value)}
            options={opts(lookups && lookups.terms)} placeholder="All terms" className="w-auto" />
          <Select value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}
            options={['draft', 'scheduled', 'ongoing', 'completed', 'published'].map((v) => ({ value: v, label: v }))}
            placeholder="All statuses" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} exams</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                {
                  key: 'name',
                  header: 'Exam',
                  render: (r) => <Link to={`/exams/${r.id}`} className="font-medium hover:underline">{r.name}</Link>,
                },
                { key: 'exam_type_name', header: 'Type', render: (r) => <Badge tone="blue">{r.exam_type_name}</Badge> },
                {
                  key: 'counts_toward',
                  header: 'Counts as',
                  render: (r) => <span className="text-xs text-ink-500">{r.counts_toward}</span>,
                },
                { key: 'term_name', header: 'Term' },
                { key: 'start_date', header: 'Starts', render: (r) => (r.start_date ? fmtDate(r.start_date) : '—') },
                { key: 'scheduled_count', header: 'Classes', className: 'tabular-nums' },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              ]}
              rows={list.rows}
              empty={(
                <EmptyState
                  icon={ClipboardList}
                  title="No exams yet"
                  message="An exam groups the papers for one assessment across the whole term."
                  action={can('exams.manage') && (
                    <button type="button" className="btn-primary" onClick={() => setOpen(true)}>New exam</button>
                  )}
                />
              )}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New exam"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="exam-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Create
            </button>
          </>
        )}
      >
        <form id="exam-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Name" required className="sm:col-span-2">
            <Input value={form.name || ''} onChange={set('name')} placeholder="First Term Examination" required />
          </Field>
          <Field label="Type" required hint="Internal marks and board marks are weighted separately.">
            <Select value={form.exam_type_id || ''} onChange={set('exam_type_id')}
              options={opts(lookups && lookups.examTypes)} placeholder="Choose…" />
          </Field>
          <Field label="Term" required>
            <Select value={form.term_id || ''} onChange={set('term_id')} options={opts(lookups && lookups.terms)} placeholder="Choose…" />
          </Field>
          <Field label="Starts"><Input type="date" value={form.start_date || ''} onChange={set('start_date')} /></Field>
          <Field label="Ends"><Input type="date" value={form.end_date || ''} onChange={set('end_date')} /></Field>
          <Field label="Status">
            <Select value={form.status} onChange={set('status')} placeholder={undefined}
              options={['draft', 'scheduled', 'ongoing', 'completed'].map((v) => ({ value: v, label: v }))} />
          </Field>
        </form>
      </Modal>
    </>
  );
}

export function ExamDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useFetch(`/exams/${id}`);
  const { data: lookups } = useFetch('/academics/lookups');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState({ max_marks: 100, pass_marks: 40 });
  const [busy, setBusy] = useState(false);

  if (loading) return <Loading rows={8} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return null;

  const scheduleAll = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/exams/${id}/schedule`, { ...bulk, all_in_term: true });
      toast.success(`${res.scheduled} class(es) scheduled`);
      setBulkOpen(false);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/exams" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All exams</Link>}
        title={data.name}
        subtitle={`${data.exam_type_name} · ${data.term_name}${data.start_date ? ` · from ${fmtDate(data.start_date)}` : ''}`}
        actions={(
          <>
            <StatusBadge status={data.status} />
            {can('exams.manage') && (
              <button type="button" className="btn-primary" onClick={() => setBulkOpen(true)}>
                Schedule all classes
              </button>
            )}
          </>
        )}
      />

      <Card title="Exam routine" bodyClass="">
        <Table
          columns={[
            { key: 'course_code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.course_code}</span> },
            { key: 'course_title', header: 'Course', render: (r) => <span className="font-medium">{r.course_title}</span> },
            { key: 'section_name', header: 'Section', render: (r) => r.section_name || '—' },
            { key: 'exam_date', header: 'Date', render: (r) => (r.exam_date ? fmtDate(r.exam_date) : <span className="text-amber-600">not set</span>) },
            {
              key: 'time',
              header: 'Time',
              render: (r) => (r.start_time ? `${fmtTime(r.start_time)} – ${fmtTime(r.end_time)}` : '—'),
            },
            { key: 'room_name', header: 'Room', render: (r) => r.room_name || '—' },
            { key: 'max_marks', header: 'Full marks', className: 'tabular-nums' },
            {
              key: 'marks_entered',
              header: 'Marks entered',
              className: 'tabular-nums',
              render: (r) => (
                <span className={Number(r.marks_entered) >= Number(r.class_size) && Number(r.class_size) > 0 ? 'text-emerald-600' : ''}>
                  {r.marks_entered} / {r.class_size}
                </span>
              ),
            },
            {
              key: '_a',
              header: '',
              className: 'text-right whitespace-nowrap',
              render: (r) => (
                <span className="flex justify-end gap-1.5">
                  {can('marks.manage') && (
                    <Link to={`/marks?schedule_id=${r.id}`} className="btn-secondary btn-sm">Enter marks</Link>
                  )}
                  {can('exams.manage') && (
                    <ConfirmButton
                      message="Remove?"
                      onConfirm={async () => {
                        await api.del(`/exams/schedule/${r.id}`);
                        refetch();
                      }}
                    >
                      Remove
                    </ConfirmButton>
                  )}
                </span>
              ),
            },
          ]}
          rows={data.schedules}
          empty={(
            <EmptyState
              icon={CalendarClock}
              title="Nothing scheduled yet"
              message="Schedule every class in the term in one step, then set the dates."
              action={can('exams.manage') && (
                <button type="button" className="btn-primary" onClick={() => setBulkOpen(true)}>Schedule all classes</button>
              )}
            />
          )}
        />
      </Card>

      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Schedule every class in the term"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setBulkOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={scheduleAll} disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Schedule
            </button>
          </>
        )}
      >
        <p className="text-sm text-ink-600 dark:text-ink-300">
          Creates a paper for every class running in <strong>{data.term_name}</strong>. Dates and rooms
          can be filled in afterwards, and classes already scheduled are left alone.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full marks">
            <Input type="number" value={bulk.max_marks} onChange={(e) => setBulk((s) => ({ ...s, max_marks: e.target.value }))} />
          </Field>
          <Field label="Pass marks">
            <Input type="number" value={bulk.pass_marks} onChange={(e) => setBulk((s) => ({ ...s, pass_marks: e.target.value }))} />
          </Field>
        </div>
      </Modal>
    </>
  );
}

// =========================================================================
// Marks entry
// =========================================================================

export function Marks() {
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const scheduleId = params.get('schedule_id') || '';

  const exams = useFetch('/exams', { limit: 100 });
  const [examId, setExamId] = useState('');
  const examDetail = useFetch(examId ? `/exams/${examId}` : null, null, [examId]);
  const sheet = useFetch(scheduleId ? '/exams/marks/sheet' : null, { schedule_id: scheduleId }, [scheduleId]);

  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!sheet.data) return;
    const next = {};
    for (const s of sheet.data.students) {
      next[s.student_id] = {
        marks_obtained: s.marks_obtained ?? '',
        is_absent: !!s.is_absent,
      };
    }
    setValues(next);
  }, [sheet.data]);

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const save = async () => {
    setBusy(true);
    try {
      await api.post('/exams/marks/sheet', {
        schedule_id: scheduleId,
        records: Object.entries(values).map(([student_id, v]) => ({
          student_id, marks_obtained: v.marks_obtained, is_absent: v.is_absent,
        })),
      });
      toast.success('Marks saved and results recalculated');
      sheet.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const schedule = sheet.data && sheet.data.schedule;
  const students = (sheet.data && sheet.data.students) || [];
  const max = schedule ? Number(schedule.max_marks) : 100;
  const entered = Object.values(values).filter((v) => v.marks_obtained !== '' || v.is_absent).length;

  return (
    <>
      <PageHeader
        title="Marks entry"
        subtitle="Enter a paper's marks. Grades and GPA are recalculated the moment you save."
      />

      <Card bodyClass="" className="mb-4">
        <div className="flex flex-wrap items-end gap-3 p-4 sm:p-5">
          <Field label="Exam" className="min-w-[14rem] flex-1">
            <Select
              value={examId}
              onChange={(e) => { setExamId(e.target.value); setParam('schedule_id', ''); }}
              options={((exams.data && exams.data.data) || []).map((x) => ({ value: x.id, label: `${x.name} (${x.term_name})` }))}
              placeholder="Choose an exam…"
            />
          </Field>
          <Field label="Paper" className="min-w-[16rem] flex-1">
            <Select
              value={scheduleId}
              onChange={(e) => setParam('schedule_id', e.target.value)}
              options={((examDetail.data && examDetail.data.schedules) || []).map((s) => ({
                value: s.id,
                label: `${s.course_code} — ${s.course_title}${s.section_name ? ` (${s.section_name})` : ''}`,
              }))}
              placeholder={examId ? 'Choose a paper…' : 'Choose an exam first'}
            />
          </Field>
        </div>
      </Card>

      <Card bodyClass="">
        {!scheduleId ? (
          <EmptyState icon={PenLine} title="Choose a paper" message="Pick an exam and then the class whose marks you are entering." />
        ) : sheet.loading ? <Loading rows={6} />
          : sheet.error ? <ErrorState error={sheet.error} onRetry={sheet.refetch} />
            : (
              <>
                <div className="flex flex-wrap items-center gap-3 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink-900 dark:text-white">
                      {schedule.course_code} — {schedule.course_title}
                    </p>
                    <p className="text-xs text-ink-500">
                      {schedule.exam_name} · full marks {schedule.max_marks} · pass {schedule.pass_marks}
                    </p>
                  </div>
                  <Badge tone={entered === students.length ? 'green' : 'amber'}>
                    {entered} / {students.length} entered
                  </Badge>
                </div>

                <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
                  {students.map((s) => {
                    const v = values[s.student_id] || { marks_obtained: '', is_absent: false };
                    const over = v.marks_obtained !== '' && Number(v.marks_obtained) > max;
                    return (
                      <li key={s.student_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:px-5">
                        <span className="w-9 shrink-0 text-xs tabular-nums text-ink-500">{s.roll_no || '—'}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink-900 dark:text-white">{s.full_name}</span>
                          <span className="block truncate font-mono text-[11px] text-ink-500">{s.admission_no}</span>
                        </span>
                        <Checkbox
                          label="Absent"
                          checked={v.is_absent}
                          onChange={(e) => setValues((m) => ({
                            ...m,
                            [s.student_id]: { marks_obtained: e.target.checked ? '' : v.marks_obtained, is_absent: e.target.checked },
                          }))}
                        />
                        <span className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            min="0"
                            max={max}
                            step="0.5"
                            value={v.marks_obtained}
                            disabled={v.is_absent}
                            onChange={(e) => setValues((m) => ({
                              ...m, [s.student_id]: { ...v, marks_obtained: e.target.value },
                            }))}
                            className={`w-24 text-right tabular-nums ${over ? 'border-red-500' : ''}`}
                          />
                          <span className="text-xs text-ink-500">/ {max}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <div className="flex items-center justify-between gap-3 border-t border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
                  <p className="text-xs text-ink-500">Marks above {max} are rejected when you save.</p>
                  <button type="button" className="btn-primary" onClick={save} disabled={busy}>
                    {busy && <Spinner className="h-4 w-4" />} Save marks
                  </button>
                </div>
              </>
            )}
      </Card>
    </>
  );
}

// =========================================================================
// Results
// =========================================================================

export function Results() {
  const { can, hasRole } = useAuth();
  const toast = useToast();
  const { data: lookups } = useFetch('/academics/lookups');
  const isStudent = hasRole('student', 'guardian');

  const [termId, setTermId] = useState('');
  const { wardQuery, wardId } = useWard();
  const transcript = useFetch(isStudent ? '/exams/results/transcript' : null, wardQuery, [wardId]);
  const [notifySms, setNotifySms] = useState(false);
  const termGrid = useFetch(!isStudent && termId ? '/exams/results/term' : null, { term_id: termId }, [termId]);
  const [busy, setBusy] = useState(null);

  const run = async (what) => {
    setBusy(what);
    try {
      if (what === 'process') {
        const res = await api.post('/exams/results/process', { term_id: termId });
        toast.success(`${res.results} course results and ${res.students} GPAs recalculated`);
      } else {
        const res = await api.post('/exams/results/publish', { term_id: termId, send_email: false, send_sms: notifySms });
        toast.success(`Published — ${res.notified} student(s) notified`);
      }
      termGrid.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };

  if (isStudent) {
    const t = transcript.data;
    return (
      <>
        <PageHeader
          title="Results"
          subtitle="Grades term by term, and cumulative standing."
          actions={t && t.student && t.terms.length > 0 && (
            <a className="btn-secondary" href={api.docUrl('transcript', t.student.id)} target="_blank" rel="noreferrer">Download transcript (PDF)</a>
          )}
        />

        {transcript.loading && <Loading rows={6} />}
        {transcript.error && <ErrorState error={transcript.error} onRetry={transcript.refetch} />}

        {t && (
          <>
            <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="CGPA" value={t.cgpa ?? '—'} tone="brand" />
              <Stat label="Credits earned" value={fmtNumber(t.totalCredits, 1)} hint={t.student && t.student.required_credits ? `of ${t.student.required_credits}` : null} />
              <Stat label="Terms completed" value={(t.terms || []).length} />
              <Stat label="Programme" value={t.student && t.student.program_code} hint={t.student && t.student.program_name} />
            </div>

            <Card title="Term summary" bodyClass="" className="mb-4">
              <Table
                columns={[
                  { key: 'term_name', header: 'Term', render: (r) => <span className="font-medium">{r.term_name}</span> },
                  { key: 'gpa', header: 'GPA', className: 'tabular-nums' },
                  { key: 'cgpa', header: 'CGPA', className: 'tabular-nums' },
                  { key: 'credits_earned', header: 'Credits', className: 'tabular-nums' },
                  { key: 'percentage', header: 'Average', render: (r) => fmtPercent(r.percentage) },
                  { key: 'rank_in_batch', header: 'Rank', className: 'tabular-nums', render: (r) => r.rank_in_batch || '—' },
                ]}
                rows={t.terms}
                empty={<EmptyState icon={Award} title="No results published yet" message="They will appear here once the college publishes them." />}
              />
            </Card>

            <Card title="Course results" bodyClass="">
              <Table
                columns={[
                  { key: 'term_name', header: 'Term' },
                  { key: 'course_code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.course_code}</span> },
                  { key: 'course_title', header: 'Course', render: (r) => <span className="font-medium">{r.course_title}</span> },
                  { key: 'credit_hours', header: 'Credits', className: 'tabular-nums' },
                  { key: 'internal_marks', header: 'Internal', className: 'tabular-nums' },
                  { key: 'external_marks', header: 'External', className: 'tabular-nums' },
                  { key: 'total_marks', header: 'Total', className: 'tabular-nums' },
                  { key: 'percentage', header: '%', render: (r) => fmtPercent(r.percentage) },
                  {
                    key: 'grade',
                    header: 'Grade',
                    render: (r) => <Badge tone={r.is_pass ? 'green' : 'red'}>{r.grade || '—'}</Badge>,
                  },
                  { key: 'grade_point', header: 'Point', className: 'tabular-nums' },
                ]}
                rows={t.courses}
                empty={<EmptyState icon={BookMarked} title="No course results yet" />}
              />
            </Card>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Results"
        subtitle="Recalculate grades from the marks entered, check them, then publish to students."
      />

      <Card bodyClass="" className="mb-4">
        <div className="flex flex-wrap items-end gap-3 p-4 sm:p-5">
          <Field label="Term" className="min-w-[14rem] flex-1">
            <Select value={termId} onChange={(e) => setTermId(e.target.value)}
              options={opts(lookups && lookups.terms)} placeholder="Choose a term…" />
          </Field>
          {can('results.manage') && (
            <button type="button" className="btn-secondary" onClick={() => run('process')} disabled={!termId || busy}>
              {busy === 'process' && <Spinner className="h-4 w-4" />} Recalculate
            </button>
          )}
          {can('results.publish') && (
            <Checkbox label="Also text students and guardians" checked={notifySms} onChange={(e) => setNotifySms(e.target.checked)} />
          )}
          {can('results.publish') && (
            <button type="button" className="btn-primary" onClick={() => run('publish')} disabled={!termId || busy}>
              {busy === 'publish' && <Spinner className="h-4 w-4" />} Publish to students
            </button>
          )}
        </div>
        <p className="border-t border-ink-200 px-4 py-2.5 text-xs text-ink-500 dark:border-ink-800 sm:px-5">
          Recalculating is safe to run as often as you like — it rebuilds every result from the marks on record.
          Publishing is what makes them visible to students and their guardians.
        </p>
      </Card>

      <Card title="Term results" bodyClass="">
        {!termId ? (
          <EmptyState icon={Award} title="Choose a term" message="Pick the term whose results you want to review." />
        ) : termGrid.error ? <ErrorState error={termGrid.error} onRetry={termGrid.refetch} /> : (
          <Table
            loading={termGrid.loading}
            columns={[
              { key: 'rank_in_batch', header: 'Rank', className: 'tabular-nums w-16', render: (r) => r.rank_in_batch || '—' },
              { key: 'roll_no', header: 'Roll', className: 'tabular-nums', render: (r) => r.roll_no || '—' },
              {
                key: 'full_name',
                header: 'Student',
                render: (r) => <Link to={`/students/${r.student_id}`} className="font-medium hover:underline">{r.full_name}</Link>,
              },
              { key: 'program_name', header: 'Programme', render: (r) => r.program_name || '—' },
              { key: 'gpa', header: 'GPA', className: 'tabular-nums' },
              { key: 'cgpa', header: 'CGPA', className: 'tabular-nums' },
              { key: 'credits_earned', header: 'Credits', className: 'tabular-nums' },
              { key: 'percentage', header: 'Average', render: (r) => fmtPercent(r.percentage) },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            rows={termGrid.data}
            empty={<EmptyState icon={BarChart3} title="No results computed for this term" message="Enter marks, then press Recalculate." />}
          />
        )}
      </Card>
    </>
  );
}
