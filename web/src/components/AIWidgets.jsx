import { useState } from 'react';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import { useAI } from '../context/AIContext';
import {
  Modal, Field, Input, Select, Checkbox, Badge, Spinner, useToast, Card,
} from './ui';
import { fmtPercent } from '../lib/format';

import {
  ArrowRight, Check, Circle, Sparkles, TrendingUp, TriangleAlert,
} from 'lucide-react';

const KIND_LABELS = {
  mcq: 'Multiple choice', multi: 'Multiple answers', truefalse: 'True / false', short: 'Short answer', long: 'Long answer',
};

// --- Question generation ----------------------------------------------------

export function AIQuestionGenerator({ open, onClose, onSaved }) {
  const toast = useToast();
  const courses = useFetch(open ? '/academics/courses' : null, { limit: 500 });
  const [form, setForm] = useState({ count: 10, difficulty: 'mixed', kinds: ['mcq'] });
  const materials = useFetch(open ? '/lms/materials' : null, { limit: 200 });
  const [preview, setPreview] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));
  const toggleKind = (k) => setForm((s) => ({
    ...s, kinds: s.kinds.includes(k) ? s.kinds.filter((x) => x !== k) : [...s.kinds, k],
  }));

  const generate = async () => {
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const res = await api.post('/ai/questions/generate', {
        ...form, count: Number(form.count), material_id: form.material_id || undefined, course_id: form.course_id || undefined,
      });
      setPreview(res.questions);
      setPicked(new Set(res.questions.map((q, i) => (q.valid ? i : null)).filter((i) => i !== null)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const chosen = preview.filter((_, i) => picked.has(i)).map(({ valid, ...q }) => q);
      const res = await api.post('/quizzes/questions/import', { questions: chosen });
      toast.success(`${res.created} question(s) added to the bank${res.failed ? `, ${res.failed} rejected` : ''}`);
      setPreview(null);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const pdfMaterials = ((materials.data && materials.data.data) || [])
    .filter((m) => m.file_path && /pdf|text/.test(m.mime_type || ''));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Generate questions with AI"
      footer={preview ? (
        <>
          <span className="mr-auto text-xs text-ink-500">{picked.size} of {preview.length} selected</span>
          <button type="button" className="btn-secondary" onClick={() => setPreview(null)}>Back</button>
          <button type="button" className="btn-primary" onClick={save} disabled={saving || !picked.size}>
            {saving && <Spinner className="h-4 w-4" />} Add to question bank
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" onClick={generate} disabled={busy || !form.kinds.length || (!form.topic && !form.material_id)}>
            {busy ? <><Spinner className="h-4 w-4" /> Writing questions…</> : <><Sparkles className="h-4 w-4" /> Generate</>}
          </button>
        </>
      )}
    >
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
          {error}
        </div>
      )}

      {!preview ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Course">
            <Select value={form.course_id || ''} onChange={set('course_id')} placeholder="Not tied to a course"
              options={((courses.data && courses.data.data) || []).map((c) => ({ value: c.id, label: `${c.code} — ${c.title}` }))} />
          </Field>
          <Field label="From a material (PDF)" hint="The AI reads the document and writes questions from it.">
            <Select value={form.material_id || ''} onChange={set('material_id')} placeholder="None — use the topic"
              options={pdfMaterials.map((m) => ({ value: m.id, label: `${m.course_code}: ${m.title}` }))} />
          </Field>
          <Field label="Topic" className="sm:col-span-2" hint={form.material_id ? 'Optional when a material is chosen.' : 'Be specific: “Binary search trees: insertion and deletion”.'}>
            <Input value={form.topic || ''} onChange={set('topic')} placeholder="e.g. Pointers and dynamic memory in C" />
          </Field>
          <Field label="How many">
            <Input type="number" min="1" max="25" value={form.count} onChange={set('count')} />
          </Field>
          <Field label="Difficulty">
            <Select value={form.difficulty} onChange={set('difficulty')} placeholder={undefined}
              options={['mixed', 'easy', 'medium', 'hard'].map((v) => ({ value: v, label: v }))} />
          </Field>
          <Field label="Question types" className="sm:col-span-2">
            <div className="flex flex-wrap gap-4">
              {Object.entries(KIND_LABELS).map(([k, label]) => (
                <Checkbox key={k} label={label} checked={form.kinds.includes(k)} onChange={() => toggleKind(k)} />
              ))}
            </div>
          </Field>
          <p className="text-xs text-ink-500 sm:col-span-2">
            Every question is shown to you for review before anything is saved. AI can make mistakes — check the answers.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {preview.map((q, i) => {
            const options = q.options || [];
            const correct = new Set(q.correct || []);
            return (
              <label
                key={i}
                className={`block cursor-pointer rounded-xl border p-4 transition ${
                  picked.has(i) ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-950/20' : 'border-ink-200 dark:border-ink-700'
                } ${q.valid ? '' : 'opacity-60'}`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    disabled={!q.valid}
                    checked={picked.has(i)}
                    onChange={() => setPicked((s) => {
                      const next = new Set(s);
                      if (next.has(i)) next.delete(i); else next.add(i);
                      return next;
                    })}
                    className="mt-1 h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap gap-1.5">
                      <Badge tone="blue">{KIND_LABELS[q.kind]}</Badge>
                      <Badge tone={q.difficulty === 'hard' ? 'red' : q.difficulty === 'easy' ? 'green' : 'amber'}>{q.difficulty}</Badge>
                      <Badge>{q.marks} mark{q.marks === 1 ? '' : 's'}</Badge>
                      {!q.valid && <Badge tone="red">incomplete — skipped</Badge>}
                    </div>
                    <p className="text-sm font-medium text-ink-900 dark:text-white">{i + 1}. {q.question_text}</p>
                    {options.length > 0 && (
                      <ul className="mt-2 space-y-1 text-sm">
                        {options.map((o, oi) => (
                          <li key={oi} className={correct.has(oi) ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'text-ink-600 dark:text-ink-300'}>
                            {correct.has(oi) ? <Check className="mr-1.5 inline h-4 w-4 align-[-3px]" /> : <Circle className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" />}{o}
                          </li>
                        ))}
                      </ul>
                    )}
                    {q.answer_text && <p className="mt-2 text-xs text-ink-600 dark:text-ink-300"><strong>Model answer:</strong> {q.answer_text}</p>}
                    {q.explanation && <p className="mt-1 text-xs text-ink-500">{q.explanation}</p>}
                  </div>
                </div>
              </label>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

// --- Student insight --------------------------------------------------------

const RISK_TONE = { low: 'green', medium: 'amber', high: 'red' };

export function StudentInsightCard({ studentId, title = 'AI progress insight', audience }) {
  const { available } = useAI();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!available) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setState(await api.post('/ai/insights/student', studentId ? { student_id: studentId } : {}));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={<span className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-brand-500" aria-hidden />{title}</span>}
      actions={(
        <button type="button" className="btn-secondary btn-sm" onClick={run} disabled={busy}>
          {busy ? <><Spinner className="h-3.5 w-3.5" /> Analysing…</> : state ? 'Refresh' : 'Analyse'}
        </button>
      )}
    >
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!state && !error && (
        <p className="text-sm text-ink-500">
          {audience === 'self'
            ? 'Get a personal summary of your attendance, marks and assignments, with what to focus on next.'
            : 'Summarise this student’s attendance, results and coursework, with risks and suggested actions.'}
        </p>
      )}
      {state && (
        <div className="space-y-3 text-sm">
          <div className="flex items-start gap-2">
            <Badge tone={RISK_TONE[state.insight.risk_level]}>{state.insight.risk_level} risk</Badge>
          </div>
          <p className="leading-relaxed text-ink-700 dark:text-ink-200">{state.insight.summary}</p>
          {[
            ['Strengths', state.insight.strengths, 'text-emerald-600 dark:text-emerald-400', TrendingUp],
            ['Concerns', state.insight.concerns, 'text-amber-600 dark:text-amber-400', TriangleAlert],
            ['Recommendations', state.insight.recommendations, 'text-brand-600 dark:text-brand-300', ArrowRight],
          ].map(([label, items, color, Mark]) => (items && items.length ? (
            <div key={label}>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
              <ul className="space-y-1">
                {items.map((it, i) => (
                  <li key={i} className="flex gap-2"><Mark className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} aria-hidden /><span>{it}</span></li>
                ))}
              </ul>
            </div>
          ) : null))}
          <details className="text-xs text-ink-500">
            <summary className="cursor-pointer">Figures the analysis used</summary>
            <ul className="mt-2 space-y-0.5">
              {state.data.attendance.map((a) => <li key={a.course}>{a.course}: {fmtPercent(a.percent)} attendance over {a.classes} classes</li>)}
              <li>Assignments: {state.data.assignments.submitted}/{state.data.assignments.set} submitted, {state.data.assignments.missed} missed</li>
              <li>Quizzes: {state.data.quizzes.attempts} attempts, average {fmtPercent(state.data.quizzes.averagePercent)}</li>
            </ul>
          </details>
          <p className="text-[11px] text-ink-400">AI-generated from the records above. Verify before acting on it.</p>
        </div>
      )}
    </Card>
  );
}

// --- Report summary ---------------------------------------------------------

export function ReportSummaryCard() {
  const { available } = useAI();
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!available) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setSummary((await api.post('/ai/reports/summary', {})).summary);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      className="mb-4"
      title={<span className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-brand-500" aria-hidden />AI management summary</span>}
      actions={(
        <button type="button" className="btn-primary btn-sm" onClick={run} disabled={busy}>
          {busy ? <><Spinner className="h-3.5 w-3.5" /> Writing…</> : summary ? 'Regenerate' : 'Generate summary'}
        </button>
      )}
    >
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!summary && !error && <p className="text-sm text-ink-500">A one-page briefing on enrolment, fees, attendance and results, written from the live figures.</p>}
      {summary && (
        <div className="grid grid-cols-1 gap-4 text-sm lg:grid-cols-3">
          <p className="text-base font-medium text-ink-900 dark:text-white lg:col-span-3">{summary.headline}</p>
          {[['Highlights', summary.highlights], ['Risks', summary.risks], ['Recommended actions', summary.actions]].map(([label, items]) => (
            <div key={label}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
              <ul className="list-disc space-y-1 pl-4">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
      {summary && <p className="mt-3 text-[11px] text-ink-400">AI-generated from current data. Verify figures before sharing.</p>}
    </Card>
  );
}

export function AskAIButton({ material, className = 'btn-secondary btn-sm' }) {
  const { available, open } = useAI();
  if (!available || !material || !material.file_path || !/pdf|text/.test(material.mime_type || '')) return null;
  return (
    <button type="button" className={className} onClick={() => open({ material: { id: material.id, title: material.title } })}>
      <Sparkles /> Ask AI
    </button>
  );
}

