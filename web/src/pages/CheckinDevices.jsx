import { useState } from 'react';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Badge, Modal, Field, Input, Select, Pagination,
  Loading, ErrorState, EmptyState, useToast, ConfirmButton,
} from '../components/ui';
import { fmtDateTime } from '../lib/format';

import {
  ScanLine, Plus, RefreshCw, Copy, TriangleAlert, DoorOpen, Monitor,
} from 'lucide-react';

const RESULT_TONE = {
  present: 'green', late: 'amber', duplicate: 'blue', no_session: 'gray',
  not_enrolled: 'red', unknown_card: 'red', inactive_card: 'red', device_disabled: 'red',
};

// Check-in points: the tablets or phones at classroom doors that students tap
// their card against.
export default function CheckinDevices() {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', room_id: '' });
  const [issued, setIssued] = useState(null);
  const [logPage, setLogPage] = useState(1);
  const [resultFilter, setResultFilter] = useState('');

  const devices = useFetch('/cards/devices/list');
  const rooms = useFetch('/academics/rooms', { limit: 200 });
  const log = useFetch('/cards/checkins', {
    page: logPage, result: resultFilter || undefined,
  }, [logPage, resultFilter]);

  const create = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/cards/devices', {
        name: form.name.trim(),
        room_id: form.room_id || undefined,
      });
      setIssued(res);
      setCreating(false);
      setForm({ name: '', room_id: '' });
      devices.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const rotate = async (device) => {
    try {
      setIssued(await api.post(`/cards/devices/${device.id}/rotate`));
      toast.success('New token issued — the old one stops working now');
      devices.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const setStatus = async (device, status) => {
    try {
      await api.patch(`/cards/devices/${device.id}`, { status });
      toast.success(status === 'active' ? 'Device enabled' : 'Device disabled');
      devices.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const remove = async (device) => {
    try {
      await api.del(`/cards/devices/${device.id}`);
      toast.success('Device removed');
      devices.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(issued.token);
      toast.success('Token copied');
    } catch (err) {
      toast.error('Could not copy — select the text and copy it manually');
    }
  };

  return (
    <>
      <PageHeader
        title="Check-in devices"
        icon={ScanLine}
        subtitle="Tablets and phones at classroom doors that read student cards"
        actions={<button type="button" className="btn-primary btn-sm" onClick={() => setCreating(true)}><Plus /> Add device</button>}
      />

      <Card
        title="Devices"
        icon={Monitor}
        bodyClass=""
        subtitle="Each device holds its own token. Rotating a token instantly retires the old one."
      >
        {devices.loading && <div className="p-4"><Loading rows={3} /></div>}
        {devices.error && <div className="p-4"><ErrorState error={devices.error} onRetry={devices.refetch} /></div>}
        {devices.data && !devices.loading && (
          <Table
            rows={devices.data.data}
            empty={(
              <EmptyState
                icon={ScanLine}
                title="No check-in devices yet"
                message="Add one, then open /kiosk on that device and paste its token."
                action={<button type="button" className="btn-primary" onClick={() => setCreating(true)}>Add a device</button>}
              />
            )}
            columns={[
              {
                key: 'name',
                header: 'Device',
                render: (d) => (
                  <div>
                    <p className="font-medium text-ink-900 dark:text-white">{d.name}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-500">
                      {d.room_name ? <><DoorOpen className="h-3.5 w-3.5" /> {d.room_name}</> : 'Any room'}
                    </p>
                  </div>
                ),
              },
              { key: 'status', header: 'Status', render: (d) => <Badge tone={d.status === 'active' ? 'green' : 'gray'} dot>{d.status}</Badge> },
              { key: 'taps_today', header: 'Taps today', render: (d) => <span className="tabular">{d.taps_today}</span> },
              {
                key: 'last_seen_at',
                header: 'Last seen',
                render: (d) => (d.last_seen_at
                  ? <span className="whitespace-nowrap text-xs text-ink-500">{fmtDateTime(d.last_seen_at)}</span>
                  : <span className="text-xs text-ink-400">Never</span>),
              },
              {
                key: 'actions',
                header: '',
                render: (d) => (
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button type="button" className="btn-secondary btn-sm" onClick={() => rotate(d)} title="Issue a new token">
                      <RefreshCw /> Rotate
                    </button>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setStatus(d, d.status === 'active' ? 'disabled' : 'active')}>
                      {d.status === 'active' ? 'Disable' : 'Enable'}
                    </button>
                    <ConfirmButton
                      message={`Remove ${d.name}? Its token stops working immediately.`}
                      onConfirm={() => remove(d)}
                    >
                      Remove
                    </ConfirmButton>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Card
        className="mt-5"
        title="Check-in log"
        icon={ScanLine}
        bodyClass=""
        subtitle="Every tap, accepted or refused."
        actions={(
          <Select
            aria-label="Filter by result"
            value={resultFilter}
            onChange={(e) => { setResultFilter(e.target.value); setLogPage(1); }}
            options={[
              { value: '', label: 'All results' },
              { value: 'present', label: 'Present' },
              { value: 'late', label: 'Late' },
              { value: 'duplicate', label: 'Duplicate' },
              { value: 'no_session', label: 'No class' },
              { value: 'unknown_card', label: 'Unknown card' },
              { value: 'inactive_card', label: 'Inactive card' },
            ]}
          />
        )}
      >
        {log.loading && <div className="p-4"><Loading rows={4} /></div>}
        {log.error && <div className="p-4"><ErrorState error={log.error} onRetry={log.refetch} /></div>}
        {log.data && !log.loading && (
          <>
            <Table
              rows={log.data.data}
              empty={<EmptyState icon={ScanLine} title="No check-ins yet" message="Taps will appear here as they happen." />}
              columns={[
                { key: 'created_at', header: 'When', render: (r) => <span className="whitespace-nowrap text-xs text-ink-500">{fmtDateTime(r.created_at)}</span> },
                {
                  key: 'student_name',
                  header: 'Student',
                  render: (r) => (r.student_name
                    ? <div><p className="truncate font-medium">{r.student_name}</p><p className="text-xs text-ink-500">{r.admission_no}</p></div>
                    : <span className="text-xs text-ink-400">Unknown card</span>),
                },
                { key: 'course_code', header: 'Class', render: (r) => r.course_code || <span className="text-ink-400">—</span> },
                {
                  key: 'device_name',
                  header: 'Read by',
                  render: (r) => (
                    <span className="text-xs text-ink-500">
                      {r.device_name || (r.scanned_by_name ? `${r.scanned_by_name} (teacher)` : '—')}
                    </span>
                  ),
                },
                { key: 'result', header: 'Result', render: (r) => <Badge tone={RESULT_TONE[r.result] || 'gray'} dot>{r.result.replace(/_/g, ' ')}</Badge> },
              ]}
            />
            <Pagination page={log.data.page} limit={log.data.limit} total={log.data.total} onPage={setLogPage} />
          </>
        )}
      </Card>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Add a check-in device"
        size="sm"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" form="device-form" className="btn-primary">Create device</button>
          </>
        )}
      >
        <form id="device-form" onSubmit={create} className="space-y-4">
          <Field label="Name" required hint="Something you will recognise, like “Block A door” or “Lab 2 tablet”.">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus />
          </Field>
          <Field label="Room" hint="Bind it to a room and it will only mark the classes taught there. Leave empty for a general entrance.">
            <Select
              value={form.room_id}
              onChange={(e) => setForm({ ...form, room_id: e.target.value })}
              placeholder="Any room"
              options={((rooms.data && rooms.data.data) || []).map((r) => ({ value: r.id, label: r.name }))}
            />
          </Field>
        </form>
      </Modal>

      <Modal open={!!issued} onClose={() => setIssued(null)} title="Device token" size="sm">
        {issued && (
          <div>
            <p className="text-sm text-ink-600 dark:text-ink-300">
              Open <strong>/kiosk</strong> on <strong>{issued.name}</strong> and paste this token. It is shown once.
            </p>
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-ink-200 bg-ink-50 p-3 dark:border-white/10 dark:bg-white/[0.04]">
              <code className="min-w-0 flex-1 break-all font-mono text-xs">{issued.token}</code>
              <button type="button" className="btn-secondary btn-sm shrink-0" onClick={copyToken}><Copy /> Copy</button>
            </div>
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              Anyone holding this token can mark attendance from that device. Keep it on the device only, and rotate it if it leaks.
            </p>
            <div className="mt-4 flex justify-end">
              <button type="button" className="btn-primary" onClick={() => setIssued(null)}>Done</button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
