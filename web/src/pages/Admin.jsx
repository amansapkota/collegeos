import { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select, Checkbox, Badge, StatusBadge, Loading, ErrorState, EmptyState, Spinner, useToast, ConfirmButton,
} from '../components/ui';
import { fmtDate, fmtDateTime, fmtMoney, fmtPercent, fmtRelative } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { ReportSummaryCard } from '../components/AIWidgets';

import {
  CircleCheck, CreditCard, KeyRound, Mail, ScrollText, ShieldCheck, Upload,
} from 'lucide-react';

// =========================================================================
// Users
// =========================================================================

export function Users() {
  const { can, user: me } = useAuth();
  const toast = useToast();
  const list = useList('/people/users');
  const roles = useFetch('/people/roles');
  const [editing, setEditing] = useState(null);
  const [picked, setPicked] = useState([]);
  const [reset, setReset] = useState(null);

  const saveRoles = async () => {
    try {
      await api.put(`/people/users/${editing.id}/roles`, { roles: picked });
      toast.success('Roles updated. They take effect at the user’s next sign-in or session refresh.');
      setEditing(null);
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const setStatus = async (row, status) => {
    try {
      await api.put(`/people/users/${row.id}/status`, { status });
      toast.success(`Account ${status}`);
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader title="Users" subtitle="Every account that can sign in, with its roles and status." />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Name, username or email…" className="w-full sm:w-64" />
          <Select value={list.filters.role || ''} onChange={(e) => list.setFilter('role', e.target.value)}
            options={(roles.data || []).map((r) => ({ value: r.slug, label: r.name }))} placeholder="All roles" className="w-auto" />
          <Select value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}
            options={['active', 'inactive', 'suspended'].map((v) => ({ value: v, label: v }))} placeholder="All statuses" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} accounts</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                {
                  key: 'full_name',
                  header: 'Name',
                  render: (r) => (
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.full_name}</span>
                      <span className="block truncate text-xs text-ink-500">{r.email}</span>
                    </span>
                  ),
                },
                { key: 'username', header: 'Username', render: (r) => <span className="font-mono text-xs">{r.username}</span> },
                {
                  key: 'role_slugs',
                  header: 'Roles',
                  render: (r) => (
                    <span className="flex flex-wrap gap-1">
                      {String(r.role_slugs || '').split(',').filter(Boolean).map((s) => (
                        <Badge key={s} tone={s === 'super_admin' ? 'red' : 'blue'}>{s.replace(/_/g, ' ')}</Badge>
                      ))}
                    </span>
                  ),
                },
                { key: 'last_login_at', header: 'Last sign-in', render: (r) => (r.last_login_at ? fmtRelative(r.last_login_at) : <span className="text-ink-400">never</span>) },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                ...(can('users.manage') ? [{
                  key: '_a',
                  header: '',
                  className: 'text-right whitespace-nowrap',
                  render: (r) => (
                    <span className="flex justify-end gap-1.5">
                      {can('roles.manage') && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => { setEditing(r); setPicked(String(r.role_slugs || '').split(',').filter(Boolean)); }}
                        >
                          Roles
                        </button>
                      )}
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setReset(r)}>Reset password</button>
                      {r.id !== me.id && (r.status === 'active'
                        ? <ConfirmButton message="Suspend?" onConfirm={() => setStatus(r, 'suspended')}>Suspend</ConfirmButton>
                        : <button type="button" className="btn-secondary btn-sm" onClick={() => setStatus(r, 'active')}>Reactivate</button>)}
                    </span>
                  ),
                }] : []),
              ]}
              rows={list.rows}
              empty={<EmptyState icon={KeyRound} title="No accounts match" />}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Roles — ${editing.full_name}` : ''}
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={saveRoles}>Save roles</button>
          </>
        )}
      >
        <div className="space-y-2">
          {(roles.data || []).map((r) => (
            <label key={r.slug} className="flex cursor-pointer items-start gap-3 rounded-lg border border-ink-200 px-3 py-2.5 dark:border-ink-700">
              <input
                type="checkbox"
                checked={picked.includes(r.slug)}
                onChange={(e) => setPicked((s) => (e.target.checked ? [...s, r.slug] : s.filter((x) => x !== r.slug)))}
                className="mt-0.5 h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
              />
              <span>
                <span className="block text-sm font-medium">{r.name}</span>
                <span className="block text-xs text-ink-500">{r.description}</span>
              </span>
            </label>
          ))}
        </div>
      </Modal>

      <ResetPasswordModal user={reset} onClose={() => setReset(null)} />
    </>
  );
}

function ResetPasswordModal({ user, onClose }) {
  const toast = useToast();
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!user) setResult(null); }, [user]);

  const run = async () => {
    setBusy(true);
    try {
      setResult(await api.post(`/people/users/${user.id}/reset-password`, {}));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={!!user}
      onClose={onClose}
      title="Reset password"
      footer={result
        ? <button type="button" className="btn-primary" onClick={onClose}>Done</button>
        : (
          <>
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-danger" onClick={run} disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Reset
            </button>
          </>
        )}
    >
      {user && !result && (
        <p className="text-sm text-ink-600 dark:text-ink-300">
          This gives <strong>{user.full_name}</strong> a new temporary password, signs them out of every
          device, and emails the new password to {user.email}.
        </p>
      )}
      {result && (
        <div className="rounded-lg border border-amber-400/50 bg-amber-50 p-4 dark:bg-amber-950/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200">New temporary password</p>
          <p className="mt-2 font-mono text-lg text-amber-900 dark:text-amber-100">{result.password}</p>
          <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">Shown once. They must change it at next sign-in.</p>
        </div>
      )}
    </Modal>
  );
}

// =========================================================================
// Roles & permissions
// =========================================================================

export function Roles() {
  const { can } = useAuth();
  const toast = useToast();
  const roles = useFetch('/people/roles');
  const perms = useFetch('/people/permissions');
  const [selected, setSelected] = useState(null);
  const [granted, setGranted] = useState([]);
  const [busy, setBusy] = useState(false);

  const role = (roles.data || []).find((r) => r.id === selected);

  useEffect(() => {
    if (role) setGranted(role.permissions);
  }, [role]);

  const modules = useMemo(() => {
    const byModule = {};
    for (const p of perms.data || []) (byModule[p.module] = byModule[p.module] || []).push(p);
    return Object.entries(byModule);
  }, [perms.data]);

  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/people/roles/${selected}/permissions`, { permissions: granted });
      toast.success('Permissions saved');
      roles.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const locked = !role || role.slug === 'super_admin' || !can('roles.manage');

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        subtitle="What each role can see and do. The super administrator always has everything."
        actions={role && !locked && (
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Save changes
          </button>
        )}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_1fr]">
        <Card bodyClass="">
          {roles.loading ? <div className="p-4"><Loading rows={5} /></div> : (
            <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
              {(roles.data || []).map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(r.id)}
                    className={`block w-full px-4 py-3 text-left row-hover ${selected === r.id ? 'bg-brand-50 dark:bg-brand-950/30' : ''}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{r.name}</span>
                      <span className="text-xs tabular-nums text-ink-500">{r.user_count} users</span>
                    </span>
                    <span className="block text-xs text-ink-500">{r.slug === 'super_admin' ? 'all permissions' : `${r.permissions.length} permissions`}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card bodyClass="">
          {!role ? (
            <EmptyState icon={ShieldCheck} title="Choose a role" message="Pick a role to see and edit what it grants." />
          ) : (
            <div className="divide-y divide-ink-100 dark:divide-ink-800/70">
              <div className="px-5 py-3">
                <p className="font-medium">{role.name}</p>
                <p className="text-xs text-ink-500">{role.description}</p>
                {role.slug === 'super_admin' && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">This role bypasses every permission check and cannot be narrowed.</p>
                )}
              </div>
              {modules.map(([mod, list]) => (
                <div key={mod} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
                  <span className="w-28 shrink-0 text-sm font-medium capitalize">{mod}</span>
                  {list.map((p) => (
                    <Checkbox
                      key={p.slug}
                      label={p.slug.split('.')[1]}
                      disabled={locked}
                      checked={role.slug === 'super_admin' || granted.includes(p.slug)}
                      onChange={(e) => setGranted((s) => (e.target.checked ? [...s, p.slug] : s.filter((x) => x !== p.slug)))}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

// =========================================================================
// Settings
// =========================================================================

const SETTING_FIELDS = [
  { group: 'Institution', items: [
    ['institution.name', 'Institution name', 'text'],
    ['institution.short_name', 'Short name', 'text'],
    ['institution.address', 'Address', 'text'],
    ['institution.phone', 'Phone', 'text'],
    ['institution.email', 'Email', 'email'],
    ['institution.website', 'Website', 'url'],
    ['institution.logo_url', 'Logo URL', 'url'],
    ['institution.logo_url_light', 'Logo URL for light backgrounds', 'url'],
  ] },
  { group: 'Finance', items: [
    ['finance.currency', 'Currency code', 'text'],
    ['finance.invoice_prefix', 'Invoice prefix', 'text'],
    ['finance.receipt_prefix', 'Receipt prefix', 'text'],
  ] },
  { group: 'Library', items: [
    ['library.loan_days', 'Loan period (days)', 'number'],
    ['library.max_books', 'Books per borrower', 'number'],
    ['library.fine_per_day', 'Fine per late day', 'number'],
  ] },
  { group: 'Academics', items: [
    ['attendance.min_percent', 'Minimum attendance %', 'number'],
    ['academics.pass_percent', 'Pass percentage', 'number'],
  ] },
  { group: 'Attendance', items: [
    ['attendance.mode', 'How attendance is taken', 'select', [
      { value: 'subject', label: 'Subject-wise — a register per class' },
      { value: 'daily', label: 'Day-wise — one register per section, per day' },
    ]],
    ['attendance.day_start', 'Day starts at (day-wise only)', 'time'],
  ] },
  { group: 'Card check-in', items: [
    ['attendance.checkin_early_minutes', 'Open check-in this many minutes before a class', 'number'],
    ['attendance.checkin_late_minutes', 'Count as late after this many minutes', 'number'],
    ['attendance.checkin_after_minutes', 'Keep check-in open this long after a class ends', 'number'],
  ] },
];

// The logo that goes on printed documents and ID cards. It has to be a file
// the server can read, not a link: a printout must not depend on someone
// else's web server still being up.
function LogoSetting({ canManage }) {
  const toast = useToast();
  const { data, loading, refetch } = useFetch('/admin/settings');
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const current = data && data.institution ? data.institution['institution.logo_file'] : null;

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      await api.upload('/admin/settings/logo', fd);
      toast.success('Logo saved — new documents will use it');
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.del('/admin/settings/logo');
      toast.success('Logo removed');
      refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Printed logo" subtitle="Used on invoices, receipts, transcripts, payslips and ID cards.">
      {loading ? <Loading rows={2} /> : (
        <div className="flex flex-wrap items-center gap-5">
          <div className="grid h-20 w-40 place-items-center rounded-xl border border-ink-200 bg-white p-2 dark:border-white/10">
            {current
              ? <img src={api.fileUrl(current)} alt="Institution logo" className="max-h-16 w-auto object-contain" />
              : <span className="text-xs text-ink-400">Astra Cloud default</span>}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink-600 dark:text-ink-300">
              A wide PNG with a transparent background prints best. Up to 3 MB.
            </p>
            {canManage && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>
                  {busy ? <Spinner className="h-4 w-4" /> : <Upload />} {current ? 'Replace' : 'Upload'} logo
                </button>
                {current && (
                  <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={remove}>
                    Use the default
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => upload(e.target.files && e.target.files[0])}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

export function Settings() {
  const { can } = useAuth();
  const toast = useToast();
  const settings = useFetch('/admin/settings');
  const mailLog = useFetch('/admin/settings/mail-log', { limit: 15 });
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!settings.data) return;
    const flat = {};
    for (const group of Object.values(settings.data)) Object.assign(flat, group);
    setValues(flat);
  }, [settings.data]);

  const save = async () => {
    setBusy(true);
    try {
      const payload = {};
      for (const g of SETTING_FIELDS) {
        for (const [key, , type] of g.items) {
          payload[key] = type === 'number' ? Number(values[key] || 0) : (values[key] ?? '');
        }
      }
      await api.put('/admin/settings', payload);
      toast.success('Settings saved');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const testMail = async () => {
    setTesting(true);
    try {
      const res = await api.post('/admin/settings/test-mail', { to: testTo });
      toast.success(res.message);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTesting(false);
      mailLog.refetch();
    }
  };

  if (settings.loading) return <Loading rows={8} />;
  if (settings.error) return <ErrorState error={settings.error} onRetry={settings.refetch} />;

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Institution details and system-wide rules."
        actions={can('settings.manage') && (
          <>
          <Link to="/settings/integrations" className="btn-secondary">Payments, SMS & AI</Link>
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Save settings
          </button>
          </>
        )}
      />

      <div className="mb-4">
        <LogoSetting canManage={can('settings.manage')} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {SETTING_FIELDS.map((g) => (
          <Card key={g.group} title={g.group}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {g.items.map(([key, label, type, options]) => (
                <Field key={key} label={label} className={type === 'url' || type === 'select' || key === 'institution.address' ? 'sm:col-span-2' : ''}>
                  {type === 'select' ? (
                    <Select
                      value={values[key] ?? ''}
                      disabled={!can('settings.manage')}
                      onChange={(e) => setValues((s) => ({ ...s, [key]: e.target.value }))}
                      options={options}
                    />
                  ) : (
                    <Input
                      type={type}
                      value={values[key] ?? ''}
                      disabled={!can('settings.manage')}
                      onChange={(e) => setValues((s) => ({ ...s, [key]: e.target.value }))}
                    />
                  )}
                </Field>
              ))}
            </div>
          </Card>
        ))}

        <Card title="Outgoing email" className="lg:col-span-2">
          <p className="mb-3 text-sm text-ink-600 dark:text-ink-300">
            SMTP is configured on the server. Send a test to confirm delivery works — any failure is shown
            here with the exact reason rather than a generic error.
          </p>
          {can('settings.manage') && (
            <div className="flex flex-wrap gap-2">
              <Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@example.com" className="max-w-xs" />
              <button type="button" className="btn-secondary" onClick={testMail} disabled={testing || !testTo}>
                {testing && <Spinner className="h-4 w-4" />} Send test email
              </button>
            </div>
          )}
          <div className="mt-4 -mx-4 sm:-mx-5">
            <Table
              loading={mailLog.loading}
              columns={[
                { key: 'created_at', header: 'When', render: (r) => fmtDateTime(r.created_at) },
                { key: 'to_email', header: 'To' },
                { key: 'subject', header: 'Subject', render: (r) => <span className="block max-w-xs truncate">{r.subject}</span> },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status === 'sent' ? 'confirmed' : r.status} /> },
                { key: 'error', header: 'Error', render: (r) => <span className="block max-w-sm truncate text-xs text-red-600 dark:text-red-400" title={r.error}>{r.error || ''}</span> },
              ]}
              rows={(mailLog.data && mailLog.data.data) || []}
              empty={<EmptyState icon={Mail} title="No email sent yet" />}
            />
          </div>
        </Card>
      </div>
    </>
  );
}

// =========================================================================
// Audit log
// =========================================================================

export function Audit() {
  const list = useList('/admin/audit');
  return (
    <>
      <PageHeader title="Audit log" subtitle="Who did what, and when. Every change to records is written here." />
      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <Input value={list.filters.action || ''} onChange={(e) => list.setFilter('action', e.target.value)} placeholder="Action prefix, e.g. student." className="w-56" />
          <Input type="date" value={list.filters.from || ''} onChange={(e) => list.setFilter('from', e.target.value)} className="w-auto" />
          <Input type="date" value={list.filters.to || ''} onChange={(e) => list.setFilter('to', e.target.value)} className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} entries</span>
        </div>
        <Table
          loading={list.loading}
          columns={[
            { key: 'created_at', header: 'When', render: (r) => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at)}</span> },
            { key: 'actor_name', header: 'Who', render: (r) => r.actor_name || <span className="text-ink-400">system</span> },
            {
              key: 'action',
              header: 'Action',
              render: (r) => (
                <Badge tone={r.action.includes('delete') || r.action.includes('failed') ? 'red' : 'blue'}>{r.action}</Badge>
              ),
            },
            { key: 'entity', header: 'Record', render: (r) => (r.entity ? <span className="font-mono text-xs">{r.entity} #{r.entity_id}</span> : '—') },
            { key: 'ip', header: 'IP', render: (r) => <span className="font-mono text-xs text-ink-500">{r.ip || '—'}</span> },
          ]}
          rows={list.rows}
          empty={<EmptyState icon={ScrollText} title="Nothing logged for this filter" />}
        />
        <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
      </Card>
    </>
  );
}

// =========================================================================
// Reports
// =========================================================================

export function Reports() {
  const overview = useFetch('/admin/reports/overview');
  const defaulters = useFetch('/admin/reports/fee-defaulters');
  const shortfall = useFetch('/admin/reports/attendance-shortfall', { threshold: 75 });
  const [tab, setTab] = useState('overview');

  const collection = useMemo(() => {
    const byMonth = {};
    for (const r of (overview.data && overview.data.feeCollection) || []) {
      byMonth[r.month] = (byMonth[r.month] || 0) + Number(r.amount);
    }
    return Object.entries(byMonth).map(([month, amount]) => ({ month, amount }));
  }, [overview.data]);

  const exportCsv = (rows, name) => {
    if (!rows || !rows.length) return;
    const cols = Object.keys(rows[0]);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const TABS = [
    { key: 'overview', label: 'Overview' },
    { key: 'defaulters', label: `Fee defaulters${defaulters.data ? ` (${defaulters.data.data.length})` : ''}` },
    { key: 'shortfall', label: `Attendance shortfall${shortfall.data ? ` (${shortfall.data.data.length})` : ''}` },
  ];

  return (
    <>
      <PageHeader title="Reports & analytics" subtitle="Enrolment, collections, spending, attendance and results across the institution." />
      <ReportSummaryCard />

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

      {tab === 'overview' && (overview.loading ? <Loading rows={8} /> : overview.error ? <ErrorState error={overview.error} onRetry={overview.refetch} /> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card title="Fee collection, last 12 months" className="lg:col-span-2">
            {collection.length === 0 ? <EmptyState icon={CreditCard} title="No payments yet" /> : (
              <div className="h-64 text-ink-500">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={collection} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.15} vertical={false} />
                    <XAxis dataKey="month" stroke="currentColor" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="currentColor" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip formatter={(v) => fmtMoney(v)} cursor={{ fill: 'currentColor', opacity: 0.06 }} />
                    <Bar dataKey="amount" name="Collected" fill="#0B58E0" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card title="Enrolment" bodyClass="">
            <Table
              keyField="batch_name"
              columns={[
                { key: 'program_name', header: 'Programme', render: (r) => r.program_name || 'Unassigned' },
                { key: 'batch_name', header: 'Batch', render: (r) => r.batch_name || '—' },
                { key: 'students', header: 'Students', className: 'tabular-nums' },
                { key: 'male', header: 'M', className: 'tabular-nums' },
                { key: 'female', header: 'F', className: 'tabular-nums' },
              ]}
              rows={(overview.data.enrolment || []).map((r, i) => ({ ...r, batch_name: r.batch_name || `none-${i}` }))}
              empty={<EmptyState title="No students" />}
            />
          </Card>

          <Card title="Spending by category" bodyClass="">
            <Table
              keyField="category"
              columns={[
                { key: 'category', header: 'Category', render: (r) => r.category || 'Uncategorised' },
                { key: 'entries', header: 'Entries', className: 'tabular-nums' },
                { key: 'amount', header: 'Amount', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.amount) },
              ]}
              rows={(overview.data.expenses || []).map((r) => ({ ...r, category: r.category || 'Uncategorised' }))}
              empty={<EmptyState title="No expenses recorded" />}
            />
          </Card>

          <Card title="Lowest attendance by course" bodyClass="">
            <Table
              keyField="code"
              columns={[
                { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
                { key: 'title', header: 'Course' },
                { key: 'marked', header: 'Records', className: 'tabular-nums' },
                { key: 'percent', header: 'Attendance', render: (r) => <Badge tone={r.percent >= 75 ? 'green' : 'red'}>{fmtPercent(r.percent)}</Badge> },
              ]}
              rows={overview.data.attendance}
              empty={<EmptyState title="No attendance recorded" />}
            />
          </Card>

          <Card title="Results by term" bodyClass="">
            <Table
              keyField="term_name"
              columns={[
                { key: 'term_name', header: 'Term' },
                { key: 'students', header: 'Students', className: 'tabular-nums' },
                { key: 'avg_gpa', header: 'Average GPA', className: 'tabular-nums' },
                { key: 'distinction', header: 'GPA ≥ 3.6', className: 'tabular-nums' },
              ]}
              rows={overview.data.results}
              empty={<EmptyState title="No published results" />}
            />
          </Card>
        </div>
      ))}

      {tab === 'defaulters' && (
        <Card
          title="Students with unpaid fees"
          subtitle={defaulters.data ? `Total outstanding ${fmtMoney(defaulters.data.totalOutstanding)}` : ''}
          actions={<button type="button" className="btn-secondary btn-sm" onClick={() => exportCsv(defaulters.data && defaulters.data.data, 'fee-defaulters')}>Export CSV</button>}
          bodyClass=""
        >
          <Table
            keyField="student_id"
            loading={defaulters.loading}
            columns={[
              { key: 'full_name', header: 'Student', render: (r) => <Link to={`/students/${r.student_id}`} className="font-medium hover:underline">{r.full_name}</Link> },
              { key: 'admission_no', header: 'Admission no.', render: (r) => <span className="font-mono text-xs">{r.admission_no}</span> },
              { key: 'program_name', header: 'Programme', render: (r) => r.program_name || '—' },
              { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
              { key: 'unpaid_invoices', header: 'Invoices', className: 'tabular-nums' },
              { key: 'oldest_due', header: 'Oldest due', render: (r) => (r.oldest_due ? fmtDate(r.oldest_due) : '—') },
              { key: 'outstanding', header: 'Outstanding', className: 'text-right tabular-nums font-medium', render: (r) => fmtMoney(r.outstanding) },
            ]}
            rows={defaulters.data && defaulters.data.data}
            empty={<EmptyState icon={CircleCheck} title="Nobody owes fees" />}
          />
        </Card>
      )}

      {tab === 'shortfall' && (
        <Card
          title="Students below 75% attendance"
          actions={<button type="button" className="btn-secondary btn-sm" onClick={() => exportCsv(shortfall.data && shortfall.data.data, 'attendance-shortfall')}>Export CSV</button>}
          bodyClass=""
        >
          <Table
            keyField="student_id"
            loading={shortfall.loading}
            columns={[
              { key: 'full_name', header: 'Student', render: (r) => <Link to={`/students/${r.student_id}`} className="font-medium hover:underline">{r.full_name}</Link> },
              { key: 'admission_no', header: 'Admission no.', render: (r) => <span className="font-mono text-xs">{r.admission_no}</span> },
              { key: 'program_name', header: 'Programme', render: (r) => r.program_name || '—' },
              { key: 'section_name', header: 'Section', render: (r) => r.section_name || '—' },
              { key: 'total', header: 'Classes', className: 'tabular-nums' },
              { key: 'attended', header: 'Attended', className: 'tabular-nums' },
              { key: 'percent', header: 'Attendance', render: (r) => <Badge tone="red">{fmtPercent(r.percent)}</Badge> },
            ]}
            rows={shortfall.data && shortfall.data.data}
            empty={<EmptyState icon={CircleCheck} title="Everyone is above the threshold" />}
          />
        </Card>
      )}
    </>
  );
}
