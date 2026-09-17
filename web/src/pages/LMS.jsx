import { useState, useRef } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select,
  Textarea, Checkbox, Badge, StatusBadge, Loading, ErrorState, EmptyState,
  Spinner, useToast, ConfirmButton, Stat,
} from '../components/ui';
import { fmtDate, fmtDateTime, fmtRelative, fmtBytes } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { AskAIButton } from '../components/AIWidgets';

import {
  BookOpen, ChevronLeft, Inbox, NotebookPen, Paperclip, Plus,
} from 'lucide-react';

function useMyClasses() {
  const { can } = useAuth();
  const { data } = useFetch('/offerings', {
    mine: can('offerings.manage') ? undefined : 'true',
    limit: 200,
  });
  return ((data && data.data) || []).map((c) => ({
    value: c.id,
    label: `${c.course_code} — ${c.course_title}${c.section_name ? ` (${c.section_name})` : ''}`,
  }));
}

// =========================================================================
// Materials
// =========================================================================

export function Materials() {
  const { can } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const classes = useMyClasses();
  const list = useList('/lms/materials', params.get('offering_id') ? { offering_id: params.get('offering_id') } : {});

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ kind: 'file', is_published: true });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);

  const set = (k) => (e) => setForm((s) => ({
    ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
  }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== '' && v !== undefined) fd.append(k, v); });
      if (file) fd.append('file', file);
      await api.upload('/lms/materials', fd);
      toast.success('Material posted');
      setOpen(false);
      setForm({ kind: 'file', is_published: true });
      setFile(null);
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
        title="Notes & materials"
        subtitle="Lecture notes, slides, links and reading for each class."
        actions={can('materials.manage') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> Post material
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Search materials…" className="w-full sm:w-64" />
          <Select value={list.filters.offering_id || ''} onChange={(e) => list.setFilter('offering_id', e.target.value)}
            options={classes} placeholder="All classes" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} items</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                {
                  key: 'title',
                  header: 'Title',
                  render: (r) => (
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink-900 dark:text-white">{r.title}</span>
                      {r.description && <span className="block truncate text-xs text-ink-500">{r.description}</span>}
                    </span>
                  ),
                },
                { key: 'course_code', header: 'Class', render: (r) => <span className="font-mono text-xs">{r.course_code}</span> },
                { key: 'kind', header: 'Type', render: (r) => <Badge tone={r.kind === 'link' ? 'cyan' : 'gray'}>{r.kind}</Badge> },
                { key: 'week_number', header: 'Week', className: 'tabular-nums', render: (r) => r.week_number || '—' },
                { key: 'file_size', header: 'Size', render: (r) => (r.file_size ? fmtBytes(r.file_size) : '—') },
                { key: 'created_at', header: 'Posted', render: (r) => <span className="text-xs text-ink-500">{fmtRelative(r.created_at)}</span> },
                {
                  key: '_a',
                  header: '',
                  className: 'text-right whitespace-nowrap',
                  render: (r) => (
                    <span className="flex justify-end gap-1.5">
                      {!r.is_published && <Badge tone="amber">draft</Badge>}
                      <AskAIButton material={r} />
                      {r.file_path && <a className="btn-secondary btn-sm" href={api.fileUrl(r.file_path, true)}>Download</a>}
                      {r.url && <a className="btn-secondary btn-sm" href={r.url} target="_blank" rel="noreferrer">Open</a>}
                      {can('materials.manage') && (
                        <ConfirmButton
                          message="Delete?"
                          onConfirm={async () => {
                            try {
                              await api.del(`/lms/materials/${r.id}`);
                              toast.success('Deleted');
                              list.refetch();
                            } catch (err) { toast.error(err.message); }
                          }}
                        >
                          Delete
                        </ConfirmButton>
                      )}
                    </span>
                  ),
                },
              ]}
              rows={list.rows}
              empty={<EmptyState icon={BookOpen} title="No materials yet" message="Notes posted by your teachers appear here." />}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Post material"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="mat-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Post
            </button>
          </>
        )}
      >
        <form id="mat-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Class" required className="sm:col-span-2">
            <Select value={form.offering_id || ''} onChange={set('offering_id')} options={classes} placeholder="Choose a class…" />
          </Field>
          <Field label="Title" required className="sm:col-span-2">
            <Input value={form.title || ''} onChange={set('title')} required />
          </Field>
          <Field label="Type">
            <Select value={form.kind} onChange={set('kind')} placeholder={undefined}
              options={[
                { value: 'file', label: 'File upload' },
                { value: 'link', label: 'External link' },
                { value: 'video', label: 'Video' },
                { value: 'note', label: 'Text note' },
              ]} />
          </Field>
          <Field label="Week number"><Input type="number" min="1" value={form.week_number || ''} onChange={set('week_number')} /></Field>

          {form.kind === 'file' || form.kind === 'video' ? (
            <Field label="File" className="sm:col-span-2" hint="PDF, Office documents, images, zip or MP4. Up to 25 MB.">
              <input
                ref={fileRef}
                type="file"
                onChange={(e) => setFile(e.target.files && e.target.files[0])}
                className="input file:mr-3 file:rounded file:border-0 file:bg-brand-600 file:px-3 file:py-1 file:text-white"
              />
            </Field>
          ) : (
            <Field label="Link" className="sm:col-span-2">
              <Input type="url" value={form.url || ''} onChange={set('url')} placeholder="https://…" />
            </Field>
          )}

          <Field label="Description" className="sm:col-span-2">
            <Textarea value={form.description || ''} onChange={set('description')} rows={3} />
          </Field>
          <div className="sm:col-span-2">
            <Checkbox label="Visible to students straight away" checked={!!form.is_published} onChange={set('is_published')} />
          </div>
        </form>
      </Modal>
    </>
  );
}

// =========================================================================
// Assignments
// =========================================================================

export function Assignments() {
  const { can, hasRole } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const classes = useMyClasses();
  const isStudent = hasRole('student');
  const list = useList('/lms/assignments', params.get('offering_id') ? { offering_id: params.get('offering_id') } : {});

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ is_published: true, allow_late: true, max_marks: 100 });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (k) => (e) => setForm((s) => ({
    ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
  }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== '' && v !== undefined) fd.append(k, v); });
      if (file) fd.append('file', file);
      await api.upload('/lms/assignments', fd);
      toast.success('Assignment created');
      setOpen(false);
      setForm({ is_published: true, allow_late: true, max_marks: 100 });
      setFile(null);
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
        title="Assignments"
        subtitle={isStudent ? 'What you have been set, and what you have handed in.' : 'Set work, collect submissions and grade them.'}
        actions={can('assignments.manage') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> New assignment
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Search assignments…" className="w-full sm:w-64" />
          <Select value={list.filters.offering_id || ''} onChange={(e) => list.setFilter('offering_id', e.target.value)}
            options={classes} placeholder="All classes" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} assignments</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                {
                  key: 'title',
                  header: 'Assignment',
                  render: (r) => (
                    <Link to={`/assignments/${r.id}`} className="font-medium text-ink-900 hover:underline dark:text-white">
                      {r.title}
                    </Link>
                  ),
                },
                { key: 'course_code', header: 'Class', render: (r) => <span className="font-mono text-xs">{r.course_code}</span> },
                {
                  key: 'due_at',
                  header: 'Due',
                  render: (r) => (r.due_at
                    ? <span title={fmtDateTime(r.due_at)}>{fmtDate(r.due_at)} <span className="text-xs text-ink-500">({fmtRelative(r.due_at)})</span></span>
                    : <span className="text-ink-400">no deadline</span>),
                },
                { key: 'max_marks', header: 'Marks', className: 'tabular-nums' },
                isStudent
                  ? {
                    key: 'my_status',
                    header: 'My submission',
                    render: (r) => (r.my_status
                      ? (
                        <span className="flex items-center gap-2">
                          <StatusBadge status={r.my_status} />
                          {r.my_marks != null && <span className="text-xs tabular-nums">{r.my_marks}/{r.max_marks}</span>}
                        </span>
                      )
                      : <Badge tone="amber">not submitted</Badge>),
                  }
                  : {
                    key: 'submission_count',
                    header: 'Submitted / graded',
                    className: 'tabular-nums',
                    render: (r) => `${r.submission_count ?? 0} / ${r.graded_count ?? 0} of ${r.class_size ?? 0}`,
                  },
              ]}
              rows={list.rows}
              empty={<EmptyState icon={NotebookPen} title="No assignments" message={isStudent ? 'Nothing has been set yet.' : 'Create the first assignment for a class.'} />}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="New assignment"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="asg-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Create
            </button>
          </>
        )}
      >
        <form id="asg-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Class" required className="sm:col-span-2">
            <Select value={form.offering_id || ''} onChange={set('offering_id')} options={classes} placeholder="Choose a class…" />
          </Field>
          <Field label="Title" required className="sm:col-span-2"><Input value={form.title || ''} onChange={set('title')} required /></Field>
          <Field label="Due date & time"><Input type="datetime-local" value={form.due_at || ''} onChange={set('due_at')} /></Field>
          <Field label="Maximum marks"><Input type="number" min="0" value={form.max_marks} onChange={set('max_marks')} /></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={form.description || ''} onChange={set('description')} rows={3} /></Field>
          <Field label="Instructions" className="sm:col-span-2" hint="What exactly students must do and hand in.">
            <Textarea value={form.instructions || ''} onChange={set('instructions')} rows={4} />
          </Field>
          <Field label="Attachment" className="sm:col-span-2">
            <input
              type="file"
              onChange={(e) => setFile(e.target.files && e.target.files[0])}
              className="input file:mr-3 file:rounded file:border-0 file:bg-brand-600 file:px-3 file:py-1 file:text-white"
            />
          </Field>
          <Checkbox label="Accept late submissions" checked={!!form.allow_late} onChange={set('allow_late')} />
          <Checkbox label="Publish to students now" checked={!!form.is_published} onChange={set('is_published')} />
        </form>
      </Modal>
    </>
  );
}

// =========================================================================
// One assignment
// =========================================================================

export function AssignmentDetail() {
  const { id } = useParams();
  const { hasRole, can } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useFetch(`/lms/assignments/${id}`);
  const isStudent = hasRole('student');

  const [content, setContent] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [grading, setGrading] = useState(null);
  const [marks, setMarks] = useState('');
  const [feedback, setFeedback] = useState('');

  if (loading) return <Loading rows={8} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return null;

  const overdue = data.due_at && new Date(data.due_at) < new Date();

  const submitWork = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      if (content) fd.append('content', content);
      if (file) fd.append('file', file);
      await api.upload(`/lms/assignments/${id}/submit`, fd);
      toast.success('Submitted');
      setContent(''); setFile(null);
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveGrade = async () => {
    try {
      await api.put(`/lms/submissions/${grading.id}/grade`, { marks, feedback });
      toast.success('Graded');
      setGrading(null); setMarks(''); setFeedback('');
      refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/assignments" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All assignments</Link>}
        title={data.title}
        subtitle={`${data.course_code} — ${data.course_title}`}
        actions={(
          <>
            {overdue && <Badge tone="red">deadline passed</Badge>}
            {!data.is_published && <Badge tone="amber">draft</Badge>}
          </>
        )}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Maximum marks" value={data.max_marks} />
        <Stat label="Due" value={data.due_at ? fmtDate(data.due_at) : 'No deadline'} hint={data.due_at ? fmtRelative(data.due_at) : null} />
        <Stat label="Late submissions" value={data.allow_late ? 'Accepted' : 'Not accepted'} />
        {!isStudent && <Stat label="Submitted" value={(data.submissions || []).filter((s) => s.submitted_at).length} />}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Brief" className="lg:col-span-2">
          {data.description && <p className="whitespace-pre-wrap text-sm text-ink-700 dark:text-ink-200">{data.description}</p>}
          {data.instructions && (
            <>
              <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-500">Instructions</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-700 dark:text-ink-200">{data.instructions}</p>
            </>
          )}
          {data.attachment_path && (
            <a className="btn-secondary btn-sm mt-4" href={api.fileUrl(data.attachment_path, true)}>
              <Paperclip className="h-3.5 w-3.5" /> {data.attachment_name || 'Attachment'}
            </a>
          )}
          {!data.description && !data.instructions && !data.attachment_path && (
            <p className="text-sm text-ink-500">No brief was added.</p>
          )}
        </Card>

        {isStudent && (
          <Card title="Your submission">
            {data.mySubmission && (
              <div className="mb-4 rounded-lg border border-ink-200 p-3 text-sm dark:border-ink-700">
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge status={data.mySubmission.status} />
                  {!!data.mySubmission.is_late && <Badge tone="amber">late</Badge>}
                </div>
                <p className="mt-2 text-xs text-ink-500">
                  Submitted {fmtDateTime(data.mySubmission.submitted_at)}
                </p>
                {data.mySubmission.marks != null && (
                  <p className="mt-2 text-sm font-medium">
                    Marks: {data.mySubmission.marks} / {data.max_marks}
                  </p>
                )}
                {data.mySubmission.feedback && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-ink-600 dark:text-ink-300">
                    <span className="font-medium">Feedback:</span> {data.mySubmission.feedback}
                  </p>
                )}
                {data.mySubmission.file_path && (
                  <a className="btn-secondary btn-sm mt-3" href={api.fileUrl(data.mySubmission.file_path, true)}>
                    <Paperclip className="h-3.5 w-3.5" /> {data.mySubmission.file_name}
                  </a>
                )}
              </div>
            )}

            {data.mySubmission && data.mySubmission.status === 'graded' ? (
              <p className="text-sm text-ink-500">This has been graded and cannot be resubmitted.</p>
            ) : (
              <form onSubmit={submitWork} className="space-y-3">
                <Field label="Answer">
                  <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={5} placeholder="Type your answer, or attach a file below." />
                </Field>
                <Field label="Attach a file">
                  <input
                    type="file"
                    onChange={(e) => setFile(e.target.files && e.target.files[0])}
                    className="input file:mr-3 file:rounded file:border-0 file:bg-brand-600 file:px-3 file:py-1 file:text-white"
                  />
                </Field>
                {overdue && !data.allow_late && (
                  <p className="text-xs text-red-600 dark:text-red-400">The deadline has passed and late work is not accepted.</p>
                )}
                <button type="submit" className="btn-primary w-full" disabled={busy || (overdue && !data.allow_late)}>
                  {busy && <Spinner className="h-4 w-4" />}
                  {data.mySubmission ? 'Resubmit' : 'Submit'}
                </button>
              </form>
            )}
          </Card>
        )}
      </div>

      {!isStudent && (
        <Card title="Submissions" className="mt-4" bodyClass="">
          <Table
            keyField="student_id"
            columns={[
              { key: 'roll_no', header: 'Roll', className: 'tabular-nums w-16', render: (r) => r.roll_no || '—' },
              { key: 'full_name', header: 'Student', render: (r) => <span className="font-medium">{r.full_name}</span> },
              {
                key: 'submitted_at',
                header: 'Submitted',
                render: (r) => (r.submitted_at
                  ? <span className="text-xs">{fmtDateTime(r.submitted_at)}{r.is_late ? <Badge tone="amber"> late</Badge> : null}</span>
                  : <Badge tone="gray">not submitted</Badge>),
              },
              {
                key: 'file',
                header: 'Work',
                render: (r) => (
                  <span className="flex gap-1.5">
                    {r.file_path && <a className="btn-secondary btn-sm" href={api.fileUrl(r.file_path, true)}>File</a>}
                    {r.content && <span className="max-w-[16rem] truncate text-xs text-ink-500" title={r.content}>{r.content}</span>}
                  </span>
                ),
              },
              {
                key: 'marks',
                header: 'Marks',
                className: 'tabular-nums',
                render: (r) => (r.marks != null ? `${r.marks} / ${data.max_marks}` : '—'),
              },
              {
                key: '_a',
                header: '',
                className: 'text-right',
                render: (r) => (r.id && can('assignments.grade') ? (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => { setGrading(r); setMarks(r.marks ?? ''); setFeedback(r.feedback ?? ''); }}
                  >
                    {r.marks != null ? 'Regrade' : 'Grade'}
                  </button>
                ) : null),
              },
            ]}
            rows={data.submissions}
            empty={<EmptyState icon={Inbox} title="No submissions yet" />}
          />
        </Card>
      )}

      <Modal
        open={!!grading}
        onClose={() => setGrading(null)}
        title={grading ? `Grade — ${grading.full_name}` : ''}
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setGrading(null)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={saveGrade}>Save grade</button>
          </>
        )}
      >
        {grading && (
          <div className="space-y-4">
            {grading.content && (
              <div className="rounded-lg border border-ink-200 p-3 text-sm dark:border-ink-700">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">Answer</p>
                <p className="whitespace-pre-wrap">{grading.content}</p>
              </div>
            )}
            {grading.file_path && (
              <a className="btn-secondary btn-sm" href={api.fileUrl(grading.file_path, true)}>
                <Paperclip className="h-3.5 w-3.5" /> {grading.file_name}
              </a>
            )}
            <Field label={`Marks out of ${data.max_marks}`} required>
              <Input type="number" min="0" max={data.max_marks} step="0.5" value={marks} onChange={(e) => setMarks(e.target.value)} />
            </Field>
            <Field label="Feedback">
              <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={4} />
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}
