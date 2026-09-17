import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Badge, Checkbox, EmptyState, ErrorState, Loading, Spinner, Stat, useToast,
} from '../components/ui';

import {
  CircleCheck,
} from 'lucide-react';

const TYPE_LABEL = { consecutive: 'Consecutive absences', drop: 'Sudden drop', chronic: 'Low attendance' };

export default function AttendanceAlerts() {
  const toast = useToast();
  const { data, loading, error, refetch } = useFetch('/insights/attendance-anomalies');
  const [picked, setPicked] = useState(new Set());
  const [channels, setChannels] = useState(['app']);
  const [busy, setBusy] = useState(false);

  const flags = (data && data.flags) || [];
  const keyOf = (f) => `${f.student_id}:${f.offering_id}:${f.type}`;

  const notify = async () => {
    setBusy(true);
    try {
      const items = flags.filter((f) => picked.has(keyOf(f)));
      const res = await api.post('/insights/attendance-anomalies/notify', { items, channels });
      toast.success(`Alerts sent for ${res.notified} student(s)`);
      setPicked(new Set());
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleChannel = (c) => setChannels((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));

  return (
    <>
      <PageHeader
        title="Attendance alerts"
        subtitle="Students who have started missing classes, found automatically from this term's registers."
        actions={<button type="button" className="btn-secondary" onClick={refetch}>Re-check</button>}
      />

      {loading && <Loading rows={6} />}
      {error && <ErrorState error={error} onRetry={refetch} />}

      {data && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Students flagged" value={new Set(flags.map((f) => f.student_id)).size} tone={flags.length ? 'warn' : 'good'} />
            <Stat label="High severity" value={flags.filter((f) => f.severity === 'high').length} tone={flags.some((f) => f.severity === 'high') ? 'bad' : 'good'} />
            <Stat label="Consecutive absences" value={flags.filter((f) => f.type === 'consecutive').length} />
            <Stat label="Low-turnout classes" value={data.classFlags.length} />
          </div>

          <Card
            bodyClass=""
            title="Students"
            actions={picked.size > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <Checkbox label="In-app" checked={channels.includes('app')} onChange={() => toggleChannel('app')} />
                <Checkbox label="SMS" checked={channels.includes('sms')} onChange={() => toggleChannel('sms')} />
                <Checkbox label="Email" checked={channels.includes('email')} onChange={() => toggleChannel('email')} />
                <button type="button" className="btn-primary btn-sm" onClick={notify} disabled={busy || !channels.length}>
                  {busy && <Spinner className="h-3.5 w-3.5" />} Alert {picked.size} guardian{picked.size === 1 ? '' : 's'}
                </button>
              </div>
            )}
          >
            <Table
              keyField="_key"
              rows={flags.map((f) => ({ ...f, _key: keyOf(f) }))}
              columns={[
                {
                  key: '_sel',
                  header: '',
                  className: 'w-8',
                  render: (f) => (
                    <input
                      type="checkbox"
                      checked={picked.has(f._key)}
                      onChange={() => setPicked((s) => {
                        const next = new Set(s);
                        if (next.has(f._key)) next.delete(f._key); else next.add(f._key);
                        return next;
                      })}
                      className="h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                      aria-label={`Select ${f.full_name}`}
                    />
                  ),
                },
                {
                  key: 'full_name',
                  header: 'Student',
                  render: (f) => (
                    <span>
                      <Link to={`/students/${f.student_id}`} className="font-medium hover:underline">{f.full_name}</Link>
                      <span className="block font-mono text-[11px] text-ink-500">{f.admission_no}</span>
                    </span>
                  ),
                },
                { key: 'course', header: 'Class', render: (f) => <span className="text-xs">{f.course}{f.section_name ? ` · ${f.section_name}` : ''}</span> },
                { key: 'type', header: 'Pattern', render: (f) => <Badge tone="blue">{TYPE_LABEL[f.type]}</Badge> },
                { key: 'detail', header: 'What we found', render: (f) => <span className="text-sm">{f.detail}</span> },
                { key: 'severity', header: 'Severity', render: (f) => <Badge tone={f.severity === 'high' ? 'red' : 'amber'}>{f.severity}</Badge> },
              ]}
              empty={<EmptyState icon={CircleCheck} title="No attendance concerns" message="Nobody shows a worrying pattern in the current term." />}
            />
          </Card>

          {data.classFlags.length > 0 && (
            <Card title="Classes with low turnout" bodyClass="" className="mt-4">
              <Table
                keyField="_key"
                rows={data.classFlags.map((c) => ({ ...c, _key: `${c.offering_id}:${c.session_date}` }))}
                columns={[
                  { key: 'session_date', header: 'Date' },
                  { key: 'course', header: 'Class', render: (c) => `${c.course}${c.section_name ? ` · ${c.section_name}` : ''}` },
                  { key: 'detail', header: 'Absent', render: (c) => <Badge tone="red">{c.detail}</Badge> },
                ]}
              />
            </Card>
          )}

          <p className="mt-3 text-xs text-ink-500">
            Rules: 3 or more consecutive absences; attendance in the last 14 days at least 25 points below the 45 days before;
            under 60% overall with 5 or more classes. Excused absences are not counted against a student.
          </p>
        </>
      )}
    </>
  );
}
