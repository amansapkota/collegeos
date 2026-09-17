import { useState } from 'react';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, Modal, Field, Input, Select, Textarea,
  Badge, StatusBadge, Loading, ErrorState, EmptyState, Spinner, useToast, Stat,
  ConfirmButton,
} from '../components/ui';
import { fmtDate, fmtMoney, fmtNumber } from '../lib/format';
import { useAuth } from '../context/AuthContext';

import {
  FileSpreadsheet, Palmtree, Paperclip, Plus, Wallet, X,
} from 'lucide-react';

// =========================================================================
// Leave
// =========================================================================

export function Leave() {
  const { can } = useAuth();
  const toast = useToast();
  const list = useList('/hr/leave');
  const types = useFetch('/hr/leave-types', { limit: 50 });
  const balance = useFetch('/hr/leave/balance');
  const canReview = can('leave.manage');

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({});
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reviewing, setReviewing] = useState(null);
  const [remarks, setRemarks] = useState('');

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const apply = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v) fd.append(k, v); });
      if (file) fd.append('file', file);
      await api.upload('/hr/leave', fd);
      toast.success('Leave request submitted');
      setOpen(false);
      setForm({});
      setFile(null);
      list.refetch();
      balance.refetch();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (status) => {
    try {
      await api.put(`/hr/leave/${reviewing.id}/review`, { status, remarks });
      toast.success(`Leave ${status}`);
      setReviewing(null);
      setRemarks('');
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader
        title="Leave"
        subtitle={canReview ? 'Requests from staff, and your own.' : 'Your leave requests and remaining entitlement.'}
        actions={can('leave.apply') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> Apply for leave
          </button>
        )}
      />

      {balance.data && balance.data.length > 0 && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {balance.data.map((b) => (
            <Stat
              key={b.id}
              label={b.name}
              value={fmtNumber(b.remaining, 1)}
              hint={`${fmtNumber(b.used, 1)} used of ${fmtNumber(b.days_per_year, 1)}${Number(b.pending) > 0 ? ` · ${b.pending} pending` : ''}`}
              tone={Number(b.remaining) <= 0 ? 'bad' : 'default'}
            />
          ))}
        </div>
      )}

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <Select value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}
            options={['pending', 'approved', 'rejected', 'cancelled'].map((v) => ({ value: v, label: v }))}
            placeholder="All statuses" className="w-auto" />
          {canReview && (
            <Select value={list.filters.mine || ''} onChange={(e) => list.setFilter('mine', e.target.value)}
              options={[{ value: 'true', label: 'Only mine' }]} placeholder="Everyone" className="w-auto" />
          )}
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} requests</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                ...(canReview ? [{
                  key: 'applicant_name',
                  header: 'Applicant',
                  render: (r) => <span className="font-medium">{r.applicant_name}</span>,
                }] : []),
                { key: 'leave_type_name', header: 'Type', render: (r) => <Badge tone={r.is_paid ? 'blue' : 'gray'}>{r.leave_type_name}</Badge> },
                { key: 'from_date', header: 'From', render: (r) => fmtDate(r.from_date) },
                { key: 'to_date', header: 'To', render: (r) => fmtDate(r.to_date) },
                { key: 'days', header: 'Days', className: 'tabular-nums' },
                {
                  key: 'reason',
                  header: 'Reason',
                  render: (r) => <span className="block max-w-xs truncate text-xs text-ink-500" title={r.reason}>{r.reason || '—'}</span>,
                },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: '_a',
                  header: '',
                  className: 'text-right whitespace-nowrap',
                  render: (r) => (
                    <span className="flex justify-end gap-1.5">
                      {canReview && r.status === 'pending' && (
                        <button type="button" className="btn-secondary btn-sm" onClick={() => setReviewing(r)}>Review</button>
                      )}
                      {r.status === 'pending' && (
                        <ConfirmButton
                          message="Withdraw?"
                          onConfirm={async () => {
                            try {
                              await api.del(`/hr/leave/${r.id}`);
                              toast.success('Withdrawn');
                              list.refetch();
                            } catch (err) { toast.error(err.message); }
                          }}
                        >
                          Withdraw
                        </ConfirmButton>
                      )}
                    </span>
                  ),
                },
              ]}
              rows={list.rows}
              empty={<EmptyState icon={Palmtree} title="No leave requests" message="Apply for leave and it will appear here for approval." />}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Apply for leave"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="leave-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Submit
            </button>
          </>
        )}
      >
        <form id="leave-form" onSubmit={apply} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Leave type" required className="sm:col-span-2">
            <Select value={form.leave_type_id || ''} onChange={set('leave_type_id')}
              options={((types.data && types.data.data) || []).map((t) => ({ value: t.id, label: t.name }))}
              placeholder="Choose…" />
          </Field>
          <Field label="From" required><Input type="date" value={form.from_date || ''} onChange={set('from_date')} required /></Field>
          <Field label="To" required><Input type="date" value={form.to_date || ''} onChange={set('to_date')} required /></Field>
          <Field label="Reason" className="sm:col-span-2">
            <Textarea value={form.reason || ''} onChange={set('reason')} rows={3} />
          </Field>
          <Field label="Supporting document" className="sm:col-span-2" hint="A medical certificate, for example.">
            <input
              type="file"
              onChange={(e) => setFile(e.target.files && e.target.files[0])}
              className="input file:mr-3 file:rounded file:border-0 file:bg-brand-600 file:px-3 file:py-1 file:text-white"
            />
          </Field>
        </form>
      </Modal>

      <Modal
        open={!!reviewing}
        onClose={() => setReviewing(null)}
        title="Review leave request"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setReviewing(null)}>Cancel</button>
            <button type="button" className="btn-danger" onClick={() => decide('rejected')}>Reject</button>
            <button type="button" className="btn-primary" onClick={() => decide('approved')}>Approve</button>
          </>
        )}
      >
        {reviewing && (
          <>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-ink-500">Applicant</dt><dd>{reviewing.applicant_name}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">Type</dt><dd>{reviewing.leave_type_name}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">Dates</dt><dd>{fmtDate(reviewing.from_date)} → {fmtDate(reviewing.to_date)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-500">Days</dt><dd>{reviewing.days}</dd></div>
            </dl>
            {reviewing.reason && (
              <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-ink-850">{reviewing.reason}</p>
            )}
            {reviewing.attachment_path && (
              <a className="btn-secondary btn-sm mt-3" href={api.fileUrl(reviewing.attachment_path, true)}><Paperclip className="h-3.5 w-3.5" /> Attachment</a>
            )}
            <Field label="Remarks" className="mt-4">
              <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} rows={2} />
            </Field>
          </>
        )}
      </Modal>
    </>
  );
}

// =========================================================================
// Payroll
// =========================================================================

export function Payroll() {
  const { can } = useAuth();
  const toast = useToast();
  const periods = useFetch('/hr/payroll/periods');
  const [selected, setSelected] = useState(null);
  const payslips = useFetch(selected ? `/hr/payroll/periods/${selected}/payslips` : null, null, [selected]);

  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ year: new Date().getFullYear(), month: new Date().getMonth() + 1 });
  const [editing, setEditing] = useState(null);
  const [allowances, setAllowances] = useState([]);
  const [deductions, setDeductions] = useState([]);
  const [basic, setBasic] = useState('');
  const [busy, setBusy] = useState(false);

  const createPeriod = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/hr/payroll/periods', form);
      toast.success('Payroll period created');
      setCreating(false);
      periods.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const generate = async (id) => {
    try {
      const res = await api.post(`/hr/payroll/periods/${id}/generate`, {});
      toast.success(`${res.payslips} payslip(s) generated`);
      periods.refetch();
      if (selected === id) payslips.refetch();
    } catch (err) { toast.error(err.message); }
  };

  const close = async (id) => {
    try {
      await api.post(`/hr/payroll/periods/${id}/close`, {});
      toast.success('Period closed and payslips issued');
      periods.refetch();
      payslips.refetch();
    } catch (err) { toast.error(err.message); }
  };

  const openEdit = (p) => {
    const parse = (v) => {
      if (!v) return [];
      const obj = typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch (e) { return {}; } })() : v;
      return Object.entries(obj).map(([k, amount]) => ({ k, amount }));
    };
    setEditing(p);
    setBasic(p.basic);
    setAllowances(parse(p.allowances));
    setDeductions(parse(p.deductions));
  };

  const savePayslip = async (status) => {
    try {
      const toObj = (rows) => Object.fromEntries(rows.filter((r) => r.k).map((r) => [r.k, Number(r.amount) || 0]));
      await api.put(`/hr/payroll/payslips/${editing.id}`, {
        basic,
        allowances: toObj(allowances),
        deductions: toObj(deductions),
        status,
      });
      toast.success('Payslip saved');
      setEditing(null);
      payslips.refetch();
    } catch (err) { toast.error(err.message); }
  };

  const rowEditor = (rows, setRows, label) => (
    <Field label={label}>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex gap-2">
            <Input value={r.k} placeholder="Name" onChange={(e) => setRows((s) => s.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
            <Input
              type="number"
              step="0.01"
              className="w-32 text-right tabular-nums"
              value={r.amount}
              onChange={(e) => setRows((s) => s.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
            />
            <button type="button" className="btn-ghost btn-sm" onClick={() => setRows((s) => s.filter((_, j) => j !== i))} aria-label="Remove"><X className="h-4 w-4" /></button>
          </div>
        ))}
        <button type="button" className="btn-secondary btn-sm" onClick={() => setRows((s) => [...s, { k: '', amount: '' }])}>
          Add line
        </button>
      </div>
    </Field>
  );

  return (
    <>
      <PageHeader
        title="Payroll"
        subtitle="Monthly periods, draft payslips, then a single close that issues them all."
        actions={can('payroll.manage') && (
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus /> New period
          </button>
        )}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Periods" bodyClass="" className="lg:col-span-1">
          {periods.loading ? <Loading rows={3} /> : (
            <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
              {(periods.data || []).map((p) => (
                <li key={p.id} className={`px-4 py-3 ${selected === p.id ? 'bg-brand-50 dark:bg-brand-950/30' : ''}`}>
                  <button type="button" className="w-full text-left" onClick={() => setSelected(p.id)}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{p.name}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-ink-500">
                      {p.payslip_count} payslip(s) · {fmtMoney(p.total_net)}
                    </p>
                  </button>
                  {can('payroll.manage') && (
                    <div className="mt-2 flex gap-1.5">
                      {p.status !== 'paid' && (
                        <button type="button" className="btn-secondary btn-sm" onClick={() => generate(p.id)}>Generate</button>
                      )}
                      {p.status === 'processing' && (
                        <ConfirmButton className="btn-primary btn-sm" message="Close and pay?" onConfirm={() => close(p.id)}>
                          Close & pay
                        </ConfirmButton>
                      )}
                    </div>
                  )}
                </li>
              ))}
              {periods.data && periods.data.length === 0 && (
                <li><EmptyState icon={Wallet} title="No payroll periods" message="Create one for the current month." /></li>
              )}
            </ul>
          )}
        </Card>

        <Card title="Payslips" bodyClass="" className="lg:col-span-2">
          {!selected ? (
            <EmptyState icon={FileSpreadsheet} title="Choose a period" message="Pick a payroll period to see its payslips." />
          ) : (
            <Table
              loading={payslips.loading}
              columns={[
                { key: 'full_name', header: 'Staff', render: (r) => <span className="font-medium">{r.full_name}</span> },
                { key: 'employee_id', header: 'ID', render: (r) => <span className="font-mono text-xs">{r.employee_id}</span> },
                { key: 'days_present', header: 'Days', className: 'tabular-nums' },
                { key: 'basic', header: 'Basic', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.basic) },
                { key: 'gross', header: 'Gross', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.gross) },
                { key: 'total_deductions', header: 'Deductions', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.total_deductions) },
                { key: 'net', header: 'Net', className: 'text-right tabular-nums font-medium', render: (r) => fmtMoney(r.net) },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                { key: '_pdf', header: '', render: (r) => <a className="link text-xs" href={api.docUrl('payslip', r.id)} target="_blank" rel="noreferrer">PDF</a> },
                ...(can('payroll.manage') ? [{
                  key: '_a',
                  header: '',
                  className: 'text-right',
                  render: (r) => (r.status !== 'paid'
                    ? <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(r)}>Edit</button>
                    : null),
                }] : []),
              ]}
              rows={payslips.data}
              empty={<EmptyState icon={FileSpreadsheet} title="No payslips yet" message="Press Generate on the period to create drafts from basic salaries." />}
            />
          )}
        </Card>
      </div>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New payroll period"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" form="pp-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Create
            </button>
          </>
        )}
      >
        <form id="pp-form" onSubmit={createPeriod} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Year" required>
            <Input type="number" value={form.year} onChange={(e) => setForm((s) => ({ ...s, year: e.target.value }))} />
          </Field>
          <Field label="Month" required>
            <Select
              value={form.month}
              onChange={(e) => setForm((s) => ({ ...s, month: e.target.value }))}
              placeholder={undefined}
              options={Array.from({ length: 12 }, (_, i) => ({
                value: i + 1,
                label: new Date(2000, i, 1).toLocaleString('en', { month: 'long' }),
              }))}
            />
          </Field>
          <Field label="Name" className="sm:col-span-2" hint="Defaults to YYYY-MM.">
            <Input value={form.name || ''} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} />
          </Field>
        </form>
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing ? `Payslip — ${editing.full_name}` : ''}
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button type="button" className="btn-secondary" onClick={() => savePayslip('draft')}>Save draft</button>
            <button type="button" className="btn-primary" onClick={() => savePayslip('approved')}>Approve</button>
          </>
        )}
      >
        {editing && (
          <div className="grid gap-4">
            <Field label="Basic salary">
              <Input type="number" step="0.01" value={basic} onChange={(e) => setBasic(e.target.value)} />
            </Field>
            {rowEditor(allowances, setAllowances, 'Allowances')}
            {rowEditor(deductions, setDeductions, 'Deductions')}
            <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-ink-850">
              Net pay is recomputed on save; deductions greater than gross pay are rejected.
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}

export function MyPayslips() {
  const { data, loading, error, refetch } = useFetch('/hr/payroll/mine');

  return (
    <>
      <PageHeader title="My payslips" subtitle="Issued payslips for your account." />
      <Card bodyClass="">
        {error ? <ErrorState error={error} onRetry={refetch} /> : (
          <Table
            loading={loading}
            columns={[
              { key: 'period_name', header: 'Period', render: (r) => <span className="font-medium">{r.period_name}</span> },
              { key: 'days_present', header: 'Days present', className: 'tabular-nums' },
              { key: 'basic', header: 'Basic', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.basic) },
              { key: 'gross', header: 'Gross', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.gross) },
              { key: 'total_deductions', header: 'Deductions', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.total_deductions) },
              { key: 'net', header: 'Net pay', className: 'text-right tabular-nums font-semibold', render: (r) => fmtMoney(r.net) },
              { key: 'paid_at', header: 'Paid', render: (r) => (r.paid_at ? fmtDate(r.paid_at) : '—') },
              { key: '_pdf', header: '', className: 'text-right', render: (r) => <a className="btn-secondary btn-sm" href={api.docUrl('payslip', r.id)} target="_blank" rel="noreferrer">PDF</a> },
            ]}
            rows={data}
            empty={<EmptyState icon={FileSpreadsheet} title="No payslips yet" message="They appear here once payroll is closed for a month." />}
          />
        )}
      </Card>
    </>
  );
}
