import { useState, useEffect, useRef } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select,
  Textarea, Checkbox, Badge, StatusBadge, Loading, ErrorState, EmptyState,
  Spinner, useToast, Stat, ConfirmButton,
} from '../components/ui';
import { fmtDateTime, fmtRelative, fmtPercent } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useAI } from '../context/AIContext';
import { AIQuestionGenerator } from '../components/AIWidgets';

import {
  ChevronLeft, Circle, CircleDot, Database, ListChecks, Lock, NotebookPen, Plus, Sparkles, Users, X,
} from 'lucide-react';

function useMyClasses() {
  const { can } = useAuth();
  const { data } = useFetch('/offerings', { mine: can('offerings.manage') ? undefined : 'true', limit: 200 });
  return ((data && data.data) || []).map((c) => ({
    value: c.id,
    label: `${c.course_code} — ${c.course_title}${c.section_name ? ` (${c.section_name})` : ''}`,
  }));
}

const KINDS = [
  { value: 'mcq', label: 'Multiple choice (one answer)' },
  { value: 'multi', label: 'Multiple choice (several answers)' },
  { value: 'truefalse', label: 'True / false' },
  { value: 'short', label: 'Short answer' },
  { value: 'long', label: 'Long answer' },
];
const AUTO_KINDS = ['mcq', 'multi', 'truefalse'];

// =========================================================================
// Question bank
// =========================================================================

export function QuestionBank() {
  const { can } = useAuth();
  const { available: aiAvailable } = useAI();
  const [generating, setGenerating] = useState(false);
  const toast = useToast();
  const courses = useFetch('/academics/courses', { limit: 500 });
  const list = useList('/quizzes/questions');

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ kind: 'mcq', marks: 1, difficulty: 'medium' });
  const [options, setOptions] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const openNew = () => {
    setEditing(null);
    setForm({ kind: 'mcq', marks: 1, difficulty: 'medium' });
    setOptions(['', '', '', '']);
    setCorrect([]);
    setError(null);
    setOpen(true);
  };

  const openEdit = (row) => {
    setEditing(row);
    setForm({
      course_id: row.course_id || '',
      question_text: row.question_text,
      kind: row.kind,
      marks: row.marks,
      difficulty: row.difficulty,
      topic: row.topic || '',
      explanation: row.explanation || '',
      answer_text: row.answer_text || '',
    });
    const parsed = (v) => {
      if (!v) return null;
      try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return null; }
    };
    setOptions(parsed(row.options) || ['', '', '', '']);
    setCorrect(parsed(row.correct) || []);
    setError(null);
    setOpen(true);
  };

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));
  const isAuto = AUTO_KINDS.includes(form.kind);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = { ...form };
      if (isAuto) {
        const trimmed = form.kind === 'truefalse' ? ['True', 'False'] : options.filter((o) => o.trim() !== '');
        payload.options = trimmed;
        payload.correct = correct.filter((i) => i < trimmed.length);
      }
      if (editing) await api.put(`/quizzes/questions/${editing.id}`, payload);
      else await api.post('/quizzes/questions', payload);
      toast.success(editing ? 'Question updated' : 'Question added');
      setOpen(false);
      list.refetch();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleCorrect = (i) => {
    setCorrect((c) => {
      if (form.kind === 'multi') return c.includes(i) ? c.filter((x) => x !== i) : [...c, i];
      return [i];
    });
  };

  return (
    <>
      <PageHeader
        title="Question bank"
        subtitle="Reusable questions that quizzes and papers are built from."
        actions={can('questions.manage') && (
          <>
            {aiAvailable && (
              <button type="button" className="btn-secondary" onClick={() => setGenerating(true)}><Sparkles /> Generate with AI</button>
            )}
            <button type="button" className="btn-primary" onClick={openNew}>
              <Plus /> Add question
            </button>
          </>
        )}
      />

      <AIQuestionGenerator open={generating} onClose={() => setGenerating(false)} onSaved={list.refetch} />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Search question text…" className="w-full sm:w-72" />
          <Select value={list.filters.course_id || ''} onChange={(e) => list.setFilter('course_id', e.target.value)}
            options={((courses.data && courses.data.data) || []).map((c) => ({ value: c.id, label: `${c.code} — ${c.title}` }))}
            placeholder="All courses" className="w-auto" />
          <Select value={list.filters.kind || ''} onChange={(e) => list.setFilter('kind', e.target.value)}
            options={KINDS} placeholder="All types" className="w-auto" />
          <Select value={list.filters.difficulty || ''} onChange={(e) => list.setFilter('difficulty', e.target.value)}
            options={['easy', 'medium', 'hard'].map((v) => ({ value: v, label: v }))}
            placeholder="Any difficulty" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} questions</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                {
                  key: 'question_text',
                  header: 'Question',
                  render: (r) => (
                    <span className="block max-w-xl truncate font-medium text-ink-900 dark:text-white" title={r.question_text}>
                      {r.question_text}
                    </span>
                  ),
                },
                { key: 'course_code', header: 'Course', render: (r) => r.course_code || '—' },
                { key: 'kind', header: 'Type', render: (r) => <Badge tone="blue">{r.kind}</Badge> },
                {
                  key: 'difficulty',
                  header: 'Difficulty',
                  render: (r) => (
                    <Badge tone={r.difficulty === 'hard' ? 'red' : r.difficulty === 'easy' ? 'green' : 'amber'}>
                      {r.difficulty}
                    </Badge>
                  ),
                },
                { key: 'marks', header: 'Marks', className: 'tabular-nums' },
                { key: 'topic', header: 'Topic', render: (r) => r.topic || '—' },
                ...(can('questions.manage') ? [{
                  key: '_a',
                  header: '',
                  className: 'text-right whitespace-nowrap',
                  render: (r) => (
                    <span className="flex justify-end gap-1.5">
                      <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(r)}>Edit</button>
                      <ConfirmButton
                        message="Delete?"
                        onConfirm={async () => {
                          try {
                            await api.del(`/quizzes/questions/${r.id}`);
                            toast.success('Deleted');
                            list.refetch();
                          } catch (err) { toast.error(err.message); }
                        }}
                      >
                        Delete
                      </ConfirmButton>
                    </span>
                  ),
                }] : []),
              ]}
              rows={list.rows}
              empty={(
                <EmptyState
                  icon={Database}
                  title="The bank is empty"
                  message="Add questions once and reuse them across quizzes and papers."
                  action={can('questions.manage') && (
                    <button type="button" className="btn-primary" onClick={openNew}>Add question</button>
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
        size="lg"
        title={editing ? 'Edit question' : 'Add a question'}
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="q-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Save
            </button>
          </>
        )}
      >
        <form id="q-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Question" required className="sm:col-span-2">
            <Textarea value={form.question_text || ''} onChange={set('question_text')} rows={3} required />
          </Field>
          <Field label="Type" required>
            <Select value={form.kind} onChange={set('kind')} options={KINDS} placeholder={undefined} />
          </Field>
          <Field label="Course">
            <Select value={form.course_id || ''} onChange={set('course_id')}
              options={((courses.data && courses.data.data) || []).map((c) => ({ value: c.id, label: `${c.code} — ${c.title}` }))}
              placeholder="Not tied to a course" />
          </Field>
          <Field label="Marks"><Input type="number" min="0" step="0.5" value={form.marks} onChange={set('marks')} /></Field>
          <Field label="Difficulty">
            <Select value={form.difficulty} onChange={set('difficulty')}
              options={['easy', 'medium', 'hard'].map((v) => ({ value: v, label: v }))} placeholder={undefined} />
          </Field>

          {isAuto && form.kind !== 'truefalse' && (
            <Field label="Answer options" className="sm:col-span-2" hint="Tick the correct one. Blank options are ignored.">
              <div className="space-y-2">
                {options.map((o, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type={form.kind === 'multi' ? 'checkbox' : 'radio'}
                      name="correct-option"
                      checked={correct.includes(i)}
                      onChange={() => toggleCorrect(i)}
                      className="h-4 w-4 shrink-0 text-brand-600 focus:ring-brand-500"
                      aria-label={`Option ${i + 1} is correct`}
                    />
                    <Input
                      value={o}
                      onChange={(e) => setOptions((s) => s.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder={`Option ${i + 1}`}
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => {
                          setOptions((s) => s.filter((_, j) => j !== i));
                          setCorrect((c) => c.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)));
                        }}
                        aria-label="Remove option"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                {options.length < 8 && (
                  <button type="button" className="btn-secondary btn-sm" onClick={() => setOptions((s) => [...s, ''])}>
                    Add option
                  </button>
                )}
              </div>
            </Field>
          )}

          {form.kind === 'truefalse' && (
            <Field label="Correct answer" className="sm:col-span-2">
              <Select
                value={correct[0] ?? ''}
                onChange={(e) => setCorrect([Number(e.target.value)])}
                options={[{ value: 0, label: 'True' }, { value: 1, label: 'False' }]}
                placeholder="Choose…"
              />
            </Field>
          )}

          {!isAuto && (
            <Field label="Model answer" className="sm:col-span-2" hint="Shown to the marker, never to the candidate.">
              <Textarea value={form.answer_text || ''} onChange={set('answer_text')} rows={3} />
            </Field>
          )}

          <Field label="Topic"><Input value={form.topic || ''} onChange={set('topic')} /></Field>
          <Field label="Explanation" hint="Shown after results are released.">
            <Input value={form.explanation || ''} onChange={set('explanation')} />
          </Field>
        </form>
      </Modal>
    </>
  );
}

// =========================================================================
// Quiz list
// =========================================================================

export function QuizList() {
  const { can, hasRole } = useAuth();
  const toast = useToast();
  const classes = useMyClasses();
  const list = useList('/quizzes');
  const isStudent = hasRole('student');

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ duration_min: 30, attempts_allowed: 1, shuffle_questions: true, show_results: 'after_close' });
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
      await api.post('/quizzes', form);
      toast.success('Quiz created — add questions to it next');
      setOpen(false);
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
        title="Quizzes"
        subtitle={isStudent ? 'Online quizzes set for your classes.' : 'Build a quiz from the question bank and publish it to a class.'}
        actions={can('quizzes.manage') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> New quiz
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Search quizzes…" className="w-full sm:w-64" />
          <Select value={list.filters.offering_id || ''} onChange={(e) => list.setFilter('offering_id', e.target.value)}
            options={classes} placeholder="All classes" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} quizzes</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                {
                  key: 'title',
                  header: 'Quiz',
                  render: (r) => <Link to={`/quizzes/${r.id}`} className="font-medium hover:underline">{r.title}</Link>,
                },
                { key: 'course_code', header: 'Class', render: (r) => <span className="font-mono text-xs">{r.course_code}</span> },
                { key: 'question_count', header: 'Questions', className: 'tabular-nums' },
                { key: 'total_marks', header: 'Marks', className: 'tabular-nums' },
                { key: 'duration_min', header: 'Minutes', className: 'tabular-nums' },
                {
                  key: 'window',
                  header: 'Open',
                  render: (r) => (r.opens_at
                    ? <span className="text-xs">{fmtDateTime(r.opens_at)}<br /><span className="text-ink-500">to {r.closes_at ? fmtDateTime(r.closes_at) : 'no close'}</span></span>
                    : <span className="text-ink-400">any time</span>),
                },
                isStudent
                  ? {
                    key: 'my_best_score',
                    header: 'My result',
                    render: (r) => (Number(r.my_attempts) > 0
                      ? (r.my_best_score != null
                        ? <Badge tone="green">{r.my_best_score} / {r.total_marks}</Badge>
                        : <Badge tone="blue">attempted</Badge>)
                      : <Badge tone="amber">not attempted</Badge>),
                  }
                  : {
                    key: 'attempt_count',
                    header: 'Attempts',
                    className: 'tabular-nums',
                    render: (r) => r.attempt_count ?? 0,
                  },
                {
                  key: 'is_published',
                  header: 'Status',
                  render: (r) => (r.is_published ? <Badge tone="green">published</Badge> : <Badge tone="gray">draft</Badge>),
                },
              ]}
              rows={list.rows}
              empty={(
                <EmptyState
                  icon={ListChecks}
                  title="No quizzes"
                  message={isStudent ? 'Nothing has been set for your classes yet.' : 'Create a quiz and add questions from the bank.'}
                  action={can('quizzes.manage') && (
                    <button type="button" className="btn-primary" onClick={() => setOpen(true)}>New quiz</button>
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
        size="lg"
        title="New quiz"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="quiz-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Create
            </button>
          </>
        )}
      >
        <form id="quiz-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Class" required className="sm:col-span-2">
            <Select value={form.offering_id || ''} onChange={set('offering_id')} options={classes} placeholder="Choose a class…" />
          </Field>
          <Field label="Title" required className="sm:col-span-2"><Input value={form.title || ''} onChange={set('title')} required /></Field>
          <Field label="Duration (minutes)"><Input type="number" min="1" value={form.duration_min} onChange={set('duration_min')} /></Field>
          <Field label="Attempts allowed"><Input type="number" min="1" value={form.attempts_allowed} onChange={set('attempts_allowed')} /></Field>
          <Field label="Opens at"><Input type="datetime-local" value={form.opens_at || ''} onChange={set('opens_at')} /></Field>
          <Field label="Closes at"><Input type="datetime-local" value={form.closes_at || ''} onChange={set('closes_at')} /></Field>
          <Field label="Show results" className="sm:col-span-2">
            <Select value={form.show_results} onChange={set('show_results')} placeholder={undefined}
              options={[
                { value: 'never', label: 'Never show the score to students' },
                { value: 'after_submit', label: 'Immediately after submitting' },
                { value: 'after_close', label: 'After the quiz closes' },
              ]} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea value={form.description || ''} onChange={set('description')} rows={2} />
          </Field>
          <Checkbox label="Shuffle the question order" checked={!!form.shuffle_questions} onChange={set('shuffle_questions')} />
        </form>
      </Modal>
    </>
  );
}

// =========================================================================
// Quiz detail (builder for staff, launcher for students)
// =========================================================================

export function QuizDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hasRole, can } = useAuth();
  const toast = useToast();
  const quiz = useFetch(`/quizzes/${id}`);
  const isStudent = hasRole('student');

  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  if (quiz.loading) return <Loading rows={8} />;
  if (quiz.error) return <ErrorState error={quiz.error} onRetry={quiz.refetch} />;
  const q = quiz.data;
  if (!q) return null;

  const now = new Date();
  const notOpen = q.opens_at && now < new Date(q.opens_at);
  const closed = q.closes_at && now > new Date(q.closes_at);
  const attemptsUsed = (q.attempts || []).length;
  const canAttempt = q.is_published && !notOpen && !closed && attemptsUsed < q.attempts_allowed;

  const start = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/quizzes/${id}/start`);
      navigate(`/quizzes/${id}/attempt/${res.attempt.id}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePublish = async () => {
    try {
      await api.put(`/quizzes/${id}`, { is_published: !q.is_published });
      toast.success(q.is_published ? 'Unpublished' : 'Published — the class has been notified');
      quiz.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (isStudent) {
    return (
      <>
        <PageHeader
          breadcrumb={<Link to="/quizzes" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All quizzes</Link>}
          title={q.title}
          subtitle={`${q.course_code} — ${q.course_title}`}
        />

        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Questions" value={q.questionCount} />
          <Stat label="Total marks" value={q.total_marks} />
          <Stat label="Time limit" value={`${q.duration_min} min`} />
          <Stat label="Attempts" value={`${attemptsUsed} / ${q.attempts_allowed}`} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card title="Before you start" className="lg:col-span-2">
            {q.description && <p className="mb-3 whitespace-pre-wrap text-sm text-ink-700 dark:text-ink-200">{q.description}</p>}
            <ul className="space-y-1.5 text-sm text-ink-600 dark:text-ink-300">
              <li>• You have <strong>{q.duration_min} minutes</strong> once you begin.</li>
              <li>• Answers are saved as you go, so a lost connection will not lose your work.</li>
              <li>• The quiz submits itself when the time runs out.</li>
              {q.closes_at && <li>• Closes {fmtRelative(q.closes_at)} ({fmtDateTime(q.closes_at)}).</li>}
            </ul>

            <div className="mt-5">
              {notOpen && <Badge tone="amber">Opens {fmtDateTime(q.opens_at)}</Badge>}
              {closed && <Badge tone="red">This quiz has closed</Badge>}
              {!q.is_published && <Badge tone="gray">Not published yet</Badge>}
              {canAttempt && (
                <button type="button" className="btn-primary" onClick={start} disabled={busy}>
                  {busy && <Spinner className="h-4 w-4" />} Start the quiz
                </button>
              )}
              {!canAttempt && attemptsUsed >= q.attempts_allowed && !closed && !notOpen && (
                <p className="text-sm text-ink-500">You have used all your attempts.</p>
              )}
            </div>
          </Card>

          <Card title="Your attempts" bodyClass="">
            <Table
              columns={[
                { key: 'attempt_no', header: '#', className: 'w-10 tabular-nums' },
                { key: 'submitted_at', header: 'Submitted', render: (r) => (r.submitted_at ? fmtDateTime(r.submitted_at) : '—') },
                { key: 'score', header: 'Score', className: 'tabular-nums', render: (r) => (r.score != null ? `${r.score} / ${q.total_marks}` : '—') },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: '_a',
                  header: '',
                  className: 'text-right',
                  render: (r) => (r.status !== 'in_progress'
                    ? <Link to={`/quizzes/${id}/attempt/${r.id}/review`} className="btn-secondary btn-sm">Review</Link>
                    : <Link to={`/quizzes/${id}/attempt/${r.id}`} className="btn-primary btn-sm">Resume</Link>),
                },
              ]}
              rows={q.attempts}
              empty={<EmptyState icon={NotebookPen} title="Not attempted yet" />}
            />
          </Card>
        </div>
      </>
    );
  }

  // Staff view: builder + results
  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/quizzes" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All quizzes</Link>}
        title={q.title}
        subtitle={`${q.course_code} — ${q.course_title}`}
        actions={can('quizzes.manage') && (
          <>
            <button type="button" className="btn-secondary" onClick={() => setPicker(true)}>Choose questions</button>
            <button type="button" className={q.is_published ? 'btn-secondary' : 'btn-primary'} onClick={togglePublish}>
              {q.is_published ? 'Unpublish' : 'Publish'}
            </button>
          </>
        )}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Questions" value={(q.questions || []).length} />
        <Stat label="Total marks" value={q.total_marks} />
        <Stat label="Attempts" value={(q.attempts || []).length} />
        <Stat
          label="Average score"
          value={(() => {
            const scored = (q.attempts || []).filter((a) => a.score != null);
            if (!scored.length) return '—';
            return (scored.reduce((s, a) => s + Number(a.score), 0) / scored.length).toFixed(1);
          })()}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Questions" bodyClass="">
          <Table
            keyField="quiz_question_id"
            columns={[
              { key: 'sort_order', header: '#', className: 'w-10 tabular-nums', render: (r, i) => r.sort_order + 1 },
              {
                key: 'question_text',
                header: 'Question',
                render: (r) => <span className="block max-w-md truncate" title={r.question_text}>{r.question_text}</span>,
              },
              { key: 'kind', header: 'Type', render: (r) => <Badge>{r.kind}</Badge> },
              { key: 'marks', header: 'Marks', className: 'tabular-nums' },
            ]}
            rows={q.questions}
            empty={(
              <EmptyState
                icon={Database}
                title="No questions on this quiz"
                message="Pick questions from the bank. Once a student has attempted it, the list is locked."
                action={can('quizzes.manage') && (
                  <button type="button" className="btn-primary" onClick={() => setPicker(true)}>Choose questions</button>
                )}
              />
            )}
          />
        </Card>

        <Card title="Attempts" bodyClass="">
          <Table
            columns={[
              { key: 'full_name', header: 'Student', render: (r) => <span className="font-medium">{r.full_name}</span> },
              { key: 'attempt_no', header: '#', className: 'w-10 tabular-nums' },
              { key: 'submitted_at', header: 'Submitted', render: (r) => (r.submitted_at ? fmtDateTime(r.submitted_at) : '—') },
              {
                key: 'score',
                header: 'Score',
                className: 'tabular-nums',
                render: (r) => (r.score != null ? `${r.score} / ${q.total_marks}` : '—'),
              },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              {
                key: '_a',
                header: '',
                className: 'text-right',
                render: (r) => <Link to={`/quizzes/${id}/attempt/${r.id}/review`} className="btn-secondary btn-sm">Open</Link>,
              },
            ]}
            rows={q.attempts}
            empty={<EmptyState icon={Users} title="Nobody has attempted this yet" />}
          />
        </Card>
      </div>

      <QuestionPicker
        open={picker}
        onClose={() => setPicker(false)}
        quiz={q}
        onDone={quiz.refetch}
      />
    </>
  );
}

function QuestionPicker({ open, onClose, quiz, onDone }) {
  const toast = useToast();
  const list = useList('/quizzes/questions', {});
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected((quiz.questions || []).map((q) => ({ question_id: q.question_id || q.id, marks: q.marks })));
  }, [open, quiz]);

  const toggle = (row) => {
    setSelected((s) => (s.some((x) => x.question_id === row.id)
      ? s.filter((x) => x.question_id !== row.id)
      : [...s, { question_id: row.id, marks: row.marks }]));
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.put(`/quizzes/${quiz.id}/questions`, { questions: selected });
      toast.success(`${res.questions} questions, ${res.total_marks} marks`);
      onDone();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const total = selected.reduce((s, q) => s + Number(q.marks || 0), 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Choose questions"
      footer={(
        <>
          <span className="mr-auto text-xs text-ink-500">{selected.length} selected · {total} marks</span>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Save question list
          </button>
        </>
      )}
    >
      <div className="mb-3">
        <SearchInput value={list.q} onChange={list.setQ} placeholder="Search the question bank…" />
      </div>
      <Table
        loading={list.loading}
        columns={[
          {
            key: '_sel',
            header: '',
            className: 'w-8',
            render: (r) => (
              <input
                type="checkbox"
                checked={selected.some((x) => x.question_id === r.id)}
                onChange={() => toggle(r)}
                className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                aria-label="Include this question"
              />
            ),
          },
          {
            key: 'question_text',
            header: 'Question',
            render: (r) => <span className="block max-w-lg truncate" title={r.question_text}>{r.question_text}</span>,
          },
          { key: 'kind', header: 'Type', render: (r) => <Badge>{r.kind}</Badge> },
          { key: 'marks', header: 'Marks', className: 'tabular-nums' },
        ]}
        rows={list.rows}
        empty={<EmptyState icon={Database} title="No questions in the bank" message="Add some in the question bank first." />}
      />
      <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
    </Modal>
  );
}

// =========================================================================
// Taking a quiz
// =========================================================================

export function QuizAttempt() {
  const { id, attemptId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [state, setState] = useState(null);
  const [answers, setAnswers] = useState({});
  const [remaining, setRemaining] = useState(null);
  const [index, setIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const submittedRef = useRef(false);

  // Resuming and starting are the same call: the server hands back the live
  // attempt rather than burning another one.
  useEffect(() => {
    let cancelled = false;
    api.post(`/quizzes/${id}/start`)
      .then((res) => { if (!cancelled) { setState(res); setRemaining(Math.max(0, new Date(res.deadline) - Date.now())); } })
      .catch((err) => { toast.error(err.message); navigate(`/quizzes/${id}`); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const submit = async (auto) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      await api.post(`/quizzes/attempts/${state.attempt.id}/submit`);
      toast.success(auto ? 'Time is up — your quiz was submitted' : 'Submitted');
      navigate(`/quizzes/${id}/attempt/${state.attempt.id}/review`);
    } catch (err) {
      toast.error(err.message);
      submittedRef.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!state) return undefined;
    const tick = setInterval(() => {
      const left = new Date(state.deadline) - Date.now();
      setRemaining(Math.max(0, left));
      if (left <= 0) submit(true);
    }, 1000);
    return () => clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  if (!state) return <Loading rows={6} />;

  const questions = state.questions || [];
  const current = questions[index];

  const saveAnswer = async (qq, value, text) => {
    setAnswers((a) => ({ ...a, [qq.quiz_question_id]: value !== undefined ? value : text }));
    try {
      await api.post(`/quizzes/attempts/${state.attempt.id}/answer`, {
        quiz_question_id: qq.quiz_question_id,
        answer: value,
        answer_text: text,
      });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const mins = Math.floor(remaining / 60000);
  const secs = Math.floor((remaining % 60000) / 1000);
  const lowTime = remaining < 120000;

  const parsedOptions = (() => {
    if (!current || !current.options) return [];
    try { return typeof current.options === 'string' ? JSON.parse(current.options) : current.options; } catch (e) { return []; }
  })();

  const given = current ? answers[current.quiz_question_id] : undefined;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="sticky top-14 z-10 mb-4 flex items-center gap-3 rounded-xl border border-ink-200 bg-white px-4 py-3 shadow-card dark:border-ink-800 dark:bg-ink-900">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">Question {index + 1} of {questions.length}</p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-200 dark:bg-ink-800">
            <div
              className="h-full rounded-full bg-brand-600 transition-all"
              style={{ width: `${questions.length ? ((index + 1) / questions.length) * 100 : 0}%` }}
            />
          </div>
        </div>
        <span className={`shrink-0 rounded-lg px-3 py-1.5 font-mono text-sm tabular-nums ${
          lowTime ? 'bg-red-600 text-white' : 'bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200'
        }`}>
          {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
        </span>
      </div>

      {!current ? (
        <Card><EmptyState icon={ListChecks} title="This quiz has no questions" /></Card>
      ) : (
        <Card>
          <p className="text-[15px] font-medium leading-relaxed text-ink-900 dark:text-white">
            {current.question_text}
          </p>
          <p className="mt-1 text-xs text-ink-500">{current.marks} mark{Number(current.marks) === 1 ? '' : 's'}</p>

          <div className="mt-5 space-y-2">
            {['mcq', 'multi', 'truefalse'].includes(current.kind) ? (
              (current.kind === 'truefalse' ? ['True', 'False'] : parsedOptions).map((opt, i) => {
                const list = Array.isArray(given) ? given : [];
                const checked = list.includes(i);
                return (
                  <label
                    key={i}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-sm transition ${
                      checked
                        ? 'border-brand-500 bg-brand-50 dark:bg-brand-950/40'
                        : 'border-ink-200 hover:border-ink-300 dark:border-ink-700 dark:hover:border-ink-600'
                    }`}
                  >
                    <input
                      type={current.kind === 'multi' ? 'checkbox' : 'radio'}
                      name={`q${current.quiz_question_id}`}
                      checked={checked}
                      onChange={() => {
                        const next = current.kind === 'multi'
                          ? (checked ? list.filter((x) => x !== i) : [...list, i])
                          : [i];
                        saveAnswer(current, next);
                      }}
                      className="h-4 w-4 text-brand-600 focus:ring-brand-500"
                    />
                    <span>{opt}</span>
                  </label>
                );
              })
            ) : (
              <Textarea
                value={typeof given === 'string' ? given : ''}
                onChange={(e) => setAnswers((a) => ({ ...a, [current.quiz_question_id]: e.target.value }))}
                onBlur={(e) => saveAnswer(current, undefined, e.target.value)}
                rows={current.kind === 'long' ? 8 : 3}
                placeholder="Type your answer here…"
              />
            )}
          </div>
        </Card>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        <button type="button" className="btn-secondary" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
          Previous
        </button>

        <div className="flex flex-wrap justify-center gap-1">
          {questions.map((qq, i) => (
            <button
              key={qq.quiz_question_id}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Go to question ${i + 1}`}
              className={`h-7 w-7 rounded text-xs font-medium transition ${
                i === index
                  ? 'bg-brand-600 text-white'
                  : answers[qq.quiz_question_id] !== undefined
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-ink-100 text-ink-500 dark:bg-ink-800'
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>

        {index < questions.length - 1 ? (
          <button type="button" className="btn-primary" onClick={() => setIndex((i) => i + 1)}>Next</button>
        ) : (
          <button type="button" className="btn-primary" onClick={() => submit(false)} disabled={submitting}>
            {submitting && <Spinner className="h-4 w-4" />} Submit quiz
          </button>
        )}
      </div>
    </div>
  );
}

export function QuizReview() {
  const { id, attemptId } = useParams();
  const { data, loading, error, refetch } = useFetch(`/quizzes/attempts/${attemptId}`);
  const { hasRole, can } = useAuth();
  const toast = useToast();
  const [marking, setMarking] = useState(null);
  const [marks, setMarks] = useState('');

  if (loading) return <Loading rows={6} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return null;

  const a = data.attempt;
  const parse = (v) => {
    if (!v) return [];
    try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return []; }
  };

  const saveMark = async () => {
    try {
      await api.put(`/quizzes/answers/${marking.id}/mark`, { marks_awarded: marks });
      toast.success('Marked');
      setMarking(null);
      refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumb={<Link to={`/quizzes/${id}`} className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />Back to quiz</Link>}
        title={a.title}
        subtitle={hasRole('student') ? `Attempt ${a.attempt_no}` : `${a.full_name} · attempt ${a.attempt_no}`}
        actions={<StatusBadge status={a.status} />}
      />

      {!data.resultsAvailable ? (
        <Card>
          <EmptyState
            icon={Lock}
            title="Results are not available yet"
            message="Your teacher has set this quiz to release results later."
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Score" value={a.score != null ? `${a.score} / ${a.total_marks}` : '—'} tone="brand" />
            <Stat
              label="Percentage"
              value={a.score != null && Number(a.total_marks) > 0 ? fmtPercent((a.score / a.total_marks) * 100) : '—'}
            />
            <Stat label="Submitted" value={a.submitted_at ? fmtDateTime(a.submitted_at) : '—'} />
            <Stat label="Auto-marked" value={a.auto_score != null ? a.auto_score : '—'} />
          </div>

          <div className="space-y-3">
            {(data.answers || []).map((ans, i) => {
              const options = parse(ans.options);
              const correct = parse(ans.correct);
              const given = parse(ans.answer);
              const isAuto = ['mcq', 'multi', 'truefalse'].includes(ans.kind);
              const opts = ans.kind === 'truefalse' ? ['True', 'False'] : options;

              return (
                <Card key={ans.id}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="flex-1 text-[15px] font-medium text-ink-900 dark:text-white">
                      {i + 1}. {ans.question_text}
                    </p>
                    <span className="shrink-0">
                      {ans.marks_awarded != null
                        ? <Badge tone={Number(ans.marks_awarded) > 0 ? 'green' : 'red'}>{ans.marks_awarded} / {ans.max_marks}</Badge>
                        : <Badge tone="amber">awaiting marking</Badge>}
                    </span>
                  </div>

                  {isAuto ? (
                    <ul className="mt-3 space-y-1.5">
                      {opts.map((opt, oi) => {
                        const chosen = given.includes(oi);
                        const right = correct.includes(oi);
                        return (
                          <li
                            key={oi}
                            className={`rounded-lg border px-3 py-2 text-sm ${
                              right
                                ? 'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/40'
                                : chosen
                                  ? 'border-red-500/50 bg-red-50 dark:bg-red-950/40'
                                  : 'border-ink-200 dark:border-ink-700'
                            }`}
                          >
                            <span className="mr-2 inline-flex align-[-3px] opacity-80">{chosen ? <CircleDot className="h-4 w-4" /> : <Circle className="h-4 w-4" />}</span>
                            {opt}
                            {right && <span className="ml-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">correct</span>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="mt-3 rounded-lg border border-ink-200 px-3 py-2 text-sm dark:border-ink-700">
                      <p className="whitespace-pre-wrap">{ans.answer_text || <span className="text-ink-400">No answer given</span>}</p>
                    </div>
                  )}

                  {ans.explanation && (
                    <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600 dark:bg-ink-850 dark:text-ink-300">
                      <strong>Explanation:</strong> {ans.explanation}
                    </p>
                  )}

                  {!isAuto && can('quizzes.manage') && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm mt-3"
                      onClick={() => { setMarking(ans); setMarks(ans.marks_awarded ?? ''); }}
                    >
                      {ans.marks_awarded != null ? 'Change mark' : 'Mark this answer'}
                    </button>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}

      <Modal
        open={!!marking}
        onClose={() => setMarking(null)}
        title="Mark this answer"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setMarking(null)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={saveMark}>Save</button>
          </>
        )}
      >
        {marking && (
          <Field label={`Marks out of ${marking.max_marks}`} required>
            <Input type="number" min="0" max={marking.max_marks} step="0.5" value={marks} onChange={(e) => setMarks(e.target.value)} />
          </Field>
        )}
      </Modal>
    </>
  );
}
