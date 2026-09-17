import { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Field, Select, Input, Badge, Modal, Loading, ErrorState, EmptyState, Spinner, useToast, Stat,
} from '../components/ui';
import { fmtDate, fmtPercent, todayISO, percentTone, initials } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useWard } from '../context/WardContext';
import CardScanner from '../components/CardScanner';

import {
  BarChart3, ClipboardCheck, GraduationCap, Users, ScanLine, CircleCheck, CircleAlert,
} from 'lucide-react';

const STATUSES = [
  { value: 'present', label: 'Present', tone: 'green', key: 'P' },
  { value: 'absent', label: 'Absent', tone: 'red', key: 'A' },
  { value: 'late', label: 'Late', tone: 'amber', key: 'L' },
  { value: 'excused', label: 'Excused', tone: 'cyan', key: 'E' },
];

// --- Taking the register ---------------------------------------------------

// Scanning cards straight into an open register: the same check-in engine the
// door devices use, aimed at the class the teacher already has on screen.
function ScanModal({ open, onClose, offeringId }) {
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(null);
  const [marked, setMarked] = useState([]);

  const onCode = async (code) => {
    setBusy(true);
    try {
      const out = await api.post('/attendance/scan', { offering_id: offeringId, code });
      setLast(out);
      if (out.ok && out.result !== 'duplicate' && out.student) {
        setMarked((m) => [{ ...out.student, status: out.result, at: new Date() }, ...m].slice(0, 8));
      }
    } catch (err) {
      setLast({ ok: false, message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan student cards"
      size="md"
      footer={<button type="button" className="btn-primary" onClick={onClose}>Done ({marked.length} marked)</button>}
    >
      <CardScanner onCode={onCode} busy={busy} />

      {last && (
        <div
          className={`mt-4 flex items-start gap-3 rounded-xl px-3.5 py-3 text-sm animate-pop-in ${
            last.ok && last.result !== 'duplicate'
              ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200'
              : last.ok
                ? 'bg-brand-50 text-brand-900 dark:bg-brand-500/10 dark:text-brand-200'
                : 'bg-red-50 text-red-900 dark:bg-red-500/10 dark:text-red-200'
          }`}
          role="status"
        >
          {last.ok ? <CircleCheck className="mt-0.5 h-5 w-5 shrink-0" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" />}
          <div className="min-w-0">
            {last.student && <p className="font-semibold">{last.student.name}</p>}
            <p className="text-xs">{last.message}</p>
          </div>
        </div>
      )}

      {marked.length > 0 && (
        <ul className="stagger mt-4 space-y-1.5">
          {marked.map((m, i) => (
            <li key={`${m.admission_no}-${i}`} className="flex items-center justify-between gap-3 rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-white/[0.04]">
              <span className="truncate">{m.name}</span>
              <Badge tone={m.status === 'late' ? 'amber' : 'green'}>{m.status}</Badge>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-xs text-ink-500">
        Scanned students are saved to this register straight away. Close this and the sheet reloads with them marked.
      </p>
    </Modal>
  );
}

function Register({ offeringId, date, period, onSaved }) {
  const toast = useToast();
  const sheet = useFetch(
    offeringId && date ? '/attendance/sheet' : null,
    { offering_id: offeringId, date, period },
    [offeringId, date, period],
  );

  const [marks, setMarks] = useState({});
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  // Seed from whatever is already saved for this date; anyone not yet marked
  // defaults to present, which is what a teacher expects to start from.
  useEffect(() => {
    if (!sheet.data) return;
    const next = {};
    for (const s of sheet.data.students) next[s.student_id] = s.status || 'present';
    setMarks(next);
    setTopic((sheet.data.session && sheet.data.session.topic) || '');
  }, [sheet.data]);

  const students = (sheet.data && sheet.data.students) || [];
  const tally = useMemo(() => {
    const counts = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const s of students) counts[marks[s.student_id] || 'present'] += 1;
    return counts;
  }, [marks, students]);

  const setAll = (status) => {
    const next = {};
    for (const s of students) next[s.student_id] = status;
    setMarks(next);
  };

  const save = async () => {
    setBusy(true);
    try {
      await api.post('/attendance/sheet', {
        offering_id: offeringId,
        session_date: date,
        period: period || undefined,
        topic,
        records: students.map((s) => ({ student_id: s.student_id, status: marks[s.student_id] || 'present' })),
      });
      toast.success('Attendance saved');
      sheet.refetch();
      if (onSaved) onSaved();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!offeringId) {
    return <EmptyState icon={GraduationCap} title="Choose a class" message="Pick a class and a date to take the register." />;
  }
  if (sheet.loading) return <Loading rows={6} />;
  if (sheet.error) return <ErrorState error={sheet.error} onRetry={sheet.refetch} />;
  if (!students.length) {
    return (
      <EmptyState
        icon={Users}
        title="Nobody is enrolled in this class"
        message="Enrol students from the class page first."
        action={<Link to={`/classes/${offeringId}`} className="btn-primary">Open class</Link>}
      />
    );
  }

  const locked = sheet.data.session && sheet.data.session.status === 'locked';

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
        <span className="text-xs text-ink-500">Mark all:</span>
        {STATUSES.map((s) => (
          <button
            key={s.value}
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setAll(s.value)}
            disabled={locked}
          >
            {s.label}
          </button>
        ))}
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => setScanning(true)}
          disabled={locked}
          title="Scan student cards into this register"
        >
          <ScanLine /> Scan cards
        </button>
        <div className="flex-1" />
        <span className="flex flex-wrap gap-1.5 text-xs">
          {STATUSES.map((s) => (
            <Badge key={s.value} tone={s.tone}>{s.label}: {tally[s.value]}</Badge>
          ))}
        </span>
      </div>

      <ScanModal
        open={scanning}
        onClose={() => { setScanning(false); sheet.refetch(); }}
        offeringId={offeringId}
      />

      {locked && (
        <div className="border-b border-amber-400/40 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100 sm:px-5">
          This register has been locked and can no longer be changed.
        </div>
      )}

      <div className="px-4 py-3 sm:px-5">
        <Field label="Topic covered (optional)">
          <Input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Pointers and dynamic memory"
            disabled={locked}
          />
        </Field>
      </div>

      <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
        {students.map((s) => (
          <li key={s.student_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:px-5">
            <span className="w-9 shrink-0 text-xs tabular-nums text-ink-500">{s.roll_no || '—'}</span>
            <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-600/10 text-[11px] font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200">
              {s.avatar_path
                ? <img src={api.fileUrl(s.avatar_path)} alt="" className="h-full w-full object-cover" />
                : initials(s.full_name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink-900 dark:text-white">{s.full_name}</span>
              <span className="block truncate font-mono text-[11px] text-ink-500">{s.admission_no}</span>
            </span>

            <div className="flex shrink-0 overflow-hidden rounded-lg border border-ink-200 dark:border-ink-700" role="group" aria-label={`Attendance for ${s.full_name}`}>
              {STATUSES.map((st) => {
                const active = (marks[s.student_id] || 'present') === st.value;
                const tones = {
                  green: 'bg-emerald-600 text-white',
                  red: 'bg-red-600 text-white',
                  amber: 'bg-amber-500 text-white',
                  cyan: 'bg-cyan-600 text-white',
                };
                return (
                  <button
                    key={st.value}
                    type="button"
                    disabled={locked}
                    title={st.label}
                    aria-pressed={active}
                    onClick={() => setMarks((m) => ({ ...m, [s.student_id]: st.value }))}
                    className={`w-9 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                      active ? tones[st.tone] : 'text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-800'
                    }`}
                  >
                    {st.key}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-3 border-t border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
        <p className="text-xs text-ink-500">
          {students.length} students · {fmtDate(date)}
        </p>
        <button type="button" className="btn-primary" onClick={save} disabled={busy || locked}>
          {busy && <Spinner className="h-4 w-4" />} Save attendance
        </button>
      </div>
    </>
  );
}

// --- Page ------------------------------------------------------------------

export default function Attendance() {
  const [params, setParams] = useSearchParams();
  const { can, hasRole, user } = useAuth();

  const offeringId = params.get('offering_id') || '';
  const date = params.get('date') || todayISO();
  const period = params.get('period') || '';
  const [view, setView] = useState(can('attendance.manage') ? 'register' : 'mine');

  // Only staff pick a class here; students and parents never need the list.
  const classes = useFetch(can('attendance.manage', 'attendance.report') ? '/offerings' : null, {
    mine: can('offerings.manage') ? undefined : 'true',
    limit: 200,
    current_term: 'true',
  });
  const { wardQuery, wardId } = useWard();
  const myAttendance = useFetch(view === 'mine' ? '/attendance/student' : null, wardQuery, [wardId]);
  const report = useFetch(view === 'report' && offeringId ? '/attendance/report' : null,
    { offering_id: offeringId }, [offeringId]);

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  const classOptions = ((classes.data && classes.data.data) || []).map((c) => ({
    value: c.id,
    label: `${c.course_code} — ${c.course_title}${c.section_name ? ` (${c.section_name})` : ''}`,
  }));

  const VIEWS = [
    ...(can('attendance.manage') ? [{ key: 'register', label: 'Take register' }] : []),
    ...(can('attendance.report') ? [{ key: 'report', label: 'Class report' }] : []),
    ...(hasRole('student', 'guardian') || !can('attendance.manage') ? [{ key: 'mine', label: 'My attendance' }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle={view === 'register'
          ? 'Mark the class, then save. Re-opening the same date shows what was saved.'
          : view === 'report'
            ? 'Per-student attendance for one class, worst first.'
            : 'Your attendance across every course.'}
      />

      {VIEWS.length > 1 && (
        <div className="mb-4 flex gap-1 border-b border-ink-200 dark:border-ink-800">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              onClick={() => setView(v.key)}
              className={`border-b-2 px-3 py-2 text-sm transition ${
                view === v.key
                  ? 'border-brand-600 font-medium text-brand-700 dark:border-brand-400 dark:text-brand-300'
                  : 'border-transparent text-ink-500 hover:text-ink-800 dark:hover:text-ink-200'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      {(view === 'register' || view === 'report') && (
        <Card bodyClass="" className="mb-4">
          <div className="flex flex-wrap items-end gap-3 p-4 sm:p-5">
            <Field label="Class" className="min-w-[16rem] flex-1">
              <Select
                value={offeringId}
                onChange={(e) => setParam('offering_id', e.target.value)}
                options={classOptions}
                placeholder="Choose a class…"
              />
            </Field>
            {view === 'register' && (
              <>
                <Field label="Date">
                  <Input type="date" value={date} max={todayISO()} onChange={(e) => setParam('date', e.target.value)} />
                </Field>
                <Field label="Period" hint="Optional, for more than one class a day.">
                  <Input value={period} onChange={(e) => setParam('period', e.target.value)} placeholder="e.g. 1" className="w-28" />
                </Field>
              </>
            )}
          </div>
        </Card>
      )}

      {view === 'register' && (
        <Card bodyClass="">
          <Register offeringId={offeringId} date={date} period={period} />
        </Card>
      )}

      {view === 'report' && (
        <Card bodyClass="">
          {!offeringId ? (
            <EmptyState icon={BarChart3} title="Choose a class" message="Pick a class to see who is short of attendance." />
          ) : report.error ? <ErrorState error={report.error} onRetry={report.refetch} /> : (
            <Table
              keyField="student_id"
              loading={report.loading}
              columns={[
                { key: 'roll_no', header: 'Roll', className: 'tabular-nums w-16', render: (r) => r.roll_no || '—' },
                {
                  key: 'full_name',
                  header: 'Student',
                  render: (r) => <Link to={`/students/${r.student_id}`} className="font-medium hover:underline">{r.full_name}</Link>,
                },
                { key: 'total', header: 'Classes', className: 'tabular-nums' },
                { key: 'present', header: 'Present', className: 'tabular-nums' },
                { key: 'late', header: 'Late', className: 'tabular-nums' },
                { key: 'absent', header: 'Absent', className: 'tabular-nums' },
                { key: 'excused', header: 'Excused', className: 'tabular-nums' },
                {
                  key: 'percentage',
                  header: 'Attendance',
                  render: (r) => (
                    <Badge tone={r.below_threshold ? 'red' : r.percentage >= 85 ? 'green' : 'amber'}>
                      {fmtPercent(r.percentage)}
                    </Badge>
                  ),
                },
              ]}
              rows={(report.data && report.data.data) || []}
              empty={<EmptyState icon={ClipboardCheck} title="No attendance recorded for this class yet" />}
            />
          )}
        </Card>
      )}

      {view === 'mine' && (
        <>
          {myAttendance.data && (
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Overall attendance"
                value={fmtPercent(myAttendance.data.overall)}
                tone={percentTone(myAttendance.data.overall)}
                hint="75% is usually required"
              />
              <Stat label="Courses tracked" value={(myAttendance.data.courses || []).length} />
            </div>
          )}
          <Card bodyClass="">
            <Table
              keyField="offering_id"
              loading={myAttendance.loading}
              columns={[
                { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
                { key: 'title', header: 'Course', render: (r) => <span className="font-medium">{r.title}</span> },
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
              rows={(myAttendance.data && myAttendance.data.courses) || []}
              empty={<EmptyState icon={ClipboardCheck} title="No attendance recorded yet" message="It will appear once your teachers start taking the register." />}
            />
          </Card>
        </>
      )}
    </>
  );
}
