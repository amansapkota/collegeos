import { useEffect, useMemo, useState } from 'react';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import {
  PageHeader, Card, Field, Select, Input, Badge, Table, Loading, ErrorState, EmptyState,
  Spinner, useToast,
} from '../components/ui';
import { todayISO, initials } from '../lib/format';
import CardScanner from '../components/CardScanner';

import {
  CalendarCheck, ScanLine, CircleCheck, CircleAlert, Save,
} from 'lucide-react';

const STATUSES = [
  { value: 'present', label: 'Present', tone: 'green' },
  { value: 'absent', label: 'Absent', tone: 'red' },
  { value: 'late', label: 'Late', tone: 'amber' },
  { value: 'excused', label: 'Excused', tone: 'blue' },
];

// One register for a whole section for the day, for colleges that mark
// attendance once in the morning rather than in every class.
export default function DailyAttendance() {
  const toast = useToast();
  const { can } = useAuth();
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [marks, setMarks] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  const sections = useFetch('/academics/sections', { limit: 200 });
  const sheet = useFetch(
    sectionId && date ? '/attendance/daily' : null,
    { section_id: sectionId, date },
    [sectionId, date],
  );

  useEffect(() => {
    const list = (sections.data && sections.data.data) || [];
    if (!sectionId && list.length) setSectionId(String(list[0].id));
  }, [sections.data, sectionId]);

  useEffect(() => {
    if (!sheet.data) return;
    const next = {};
    for (const s of sheet.data.students) next[s.student_id] = s.status || 'present';
    setMarks(next);
    setNote((sheet.data.session && sheet.data.session.topic) || '');
  }, [sheet.data]);

  const students = (sheet.data && sheet.data.students) || [];
  const tally = useMemo(() => {
    const counts = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const s of students) counts[marks[s.student_id] || 'present'] += 1;
    return counts;
  }, [students, marks]);

  const setAll = (status) => {
    const next = {};
    for (const s of students) next[s.student_id] = status;
    setMarks(next);
  };

  const save = async () => {
    setBusy(true);
    try {
      await api.post('/attendance/daily', {
        section_id: Number(sectionId),
        session_date: date,
        note,
        records: students.map((s) => ({ student_id: s.student_id, status: marks[s.student_id] || 'present' })),
      });
      toast.success('Register saved');
      sheet.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const locked = sheet.data && sheet.data.session && sheet.data.session.status === 'locked';
  const canMark = can('attendance.manage');

  return (
    <>
      <PageHeader
        title="Daily attendance"
        icon={CalendarCheck}
        subtitle="One register per section, per day"
        actions={canMark && sectionId && (
          <>
            <button type="button" className="btn-secondary" onClick={() => setScanning(true)} disabled={locked}>
              <ScanLine /> Scan cards
            </button>
            <button type="button" className="btn-primary" onClick={save} disabled={busy || locked || !students.length}>
              {busy ? <Spinner className="h-4 w-4" /> : <Save />} Save register
            </button>
          </>
        )}
      />

      <Card className="mb-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Section">
            <Select
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
              options={((sections.data && sections.data.data) || []).map((s) => ({
                value: s.id,
                label: [s.batch_name, s.name].filter(Boolean).join(' · ') || s.name,
              }))}
              placeholder="Choose a section"
            />
          </Field>
          <Field label="Date">
            <Input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Note (optional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Assembly, holiday, half day…" disabled={!canMark || locked} />
          </Field>
        </div>
      </Card>

      {sheet.loading && <Loading rows={6} />}
      {sheet.error && <ErrorState error={sheet.error} onRetry={sheet.refetch} />}

      {sheet.data && !sheet.loading && (
        <Card bodyClass="">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
            {canMark && !locked && (
              <>
                <span className="text-xs text-ink-500">Mark all:</span>
                {STATUSES.map((s) => (
                  <button key={s.value} type="button" className="btn-secondary btn-sm" onClick={() => setAll(s.value)}>
                    {s.label}
                  </button>
                ))}
              </>
            )}
            <div className="flex-1" />
            <span className="flex flex-wrap gap-1.5 text-xs">
              {STATUSES.map((s) => <Badge key={s.value} tone={s.tone}>{s.label}: {tally[s.value]}</Badge>)}
            </span>
          </div>

          {locked && (
            <div className="border-b border-amber-400/40 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100 sm:px-5">
              This register has been locked and can no longer be changed.
            </div>
          )}

          <Table
            keyField="student_id"
            rows={students}
            empty={(
              <EmptyState
                icon={CalendarCheck}
                title="No students in this section"
                message="Add students to the section, or choose a different one."
              />
            )}
            columns={[
              {
                key: 'full_name',
                header: 'Student',
                render: (s) => (
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                      {initials(s.full_name)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink-900 dark:text-white">{s.full_name}</p>
                      <p className="truncate text-xs text-ink-500">{s.roll_no ? `Roll ${s.roll_no} · ` : ''}{s.admission_no}</p>
                    </div>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                className: 'text-right',
                render: (s) => (
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {STATUSES.map((opt) => {
                      const on = (marks[s.student_id] || 'present') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={!canMark || locked}
                          onClick={() => setMarks((m) => ({ ...m, [s.student_id]: opt.value }))}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                            on
                              ? opt.tone === 'green' ? 'bg-emerald-600 text-white'
                                : opt.tone === 'red' ? 'bg-red-600 text-white'
                                  : opt.tone === 'amber' ? 'bg-amber-500 text-white'
                                    : 'bg-brand-600 text-white'
                              : 'bg-ink-100 text-ink-600 hover:bg-ink-200 disabled:opacity-50 dark:bg-white/[0.06] dark:text-ink-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                ),
              },
            ]}
          />
        </Card>
      )}

      <ScanIntoDay
        open={scanning}
        onClose={() => { setScanning(false); sheet.refetch(); }}
      />
    </>
  );
}

// Scanning cards into the day register. The engine decides the register from
// the student's own section, so there is nothing to choose here.
function ScanIntoDay({ open, onClose }) {
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(null);
  const [marked, setMarked] = useState([]);

  if (!open) return null;

  const onCode = async (code) => {
    setBusy(true);
    try {
      const out = await api.post('/attendance/scan-day', { code });
      setLast(out);
      if (out.ok && out.result !== 'duplicate' && out.student) {
        setMarked((m) => [{ ...out.student, status: out.result }, ...m].slice(0, 8));
      }
    } catch (err) {
      setLast({ ok: false, message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl border border-ink-200 bg-white p-5 shadow-pop dark:border-white/10 dark:bg-ink-900" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-base font-semibold text-ink-900 dark:text-white">Scan cards into today&apos;s register</h2>
        <CardScanner onCode={onCode} busy={busy} />
        {last && (
          <div className={`mt-4 flex items-start gap-3 rounded-xl px-3.5 py-3 text-sm ${
            last.ok ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200'
              : 'bg-red-50 text-red-900 dark:bg-red-500/10 dark:text-red-200'
          }`}
          >
            {last.ok ? <CircleCheck className="mt-0.5 h-5 w-5 shrink-0" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" />}
            <div className="min-w-0">
              {last.student && <p className="font-semibold">{last.student.name}</p>}
              <p className="text-xs">{last.message}</p>
            </div>
          </div>
        )}
        {marked.length > 0 && (
          <ul className="mt-4 space-y-1.5">
            {marked.map((m, i) => (
              <li key={`${m.admission_no}-${i}`} className="flex items-center justify-between gap-3 rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-white/[0.04]">
                <span className="truncate">{m.name}</span>
                <Badge tone={m.status === 'late' ? 'amber' : 'green'}>{m.status}</Badge>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn-primary mt-5 w-full" onClick={onClose}>Done ({marked.length} marked)</button>
      </div>
    </div>
  );
}
