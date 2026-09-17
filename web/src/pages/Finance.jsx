import { useState, useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import ResourcePage from '../components/ResourcePage';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select, Badge, StatusBadge, Loading, ErrorState, EmptyState, Spinner, useToast, Stat, ConfirmButton, Checkbox,
} from '../components/ui';
import { fmtDate, fmtDateTime, fmtMoney, todayISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useWard } from '../context/WardContext';
import { PayOnlineButton, PaymentUnavailable, usePaymentOutcome } from '../components/PayOnline';

import {
  ChevronLeft, CircleCheck, CreditCard, Plus, Receipt, Tags, Wallet, X,
} from 'lucide-react';

const opts = (rows) => (rows || []).map((r) => ({ value: r.id, label: r.name }));

const METHODS = ['cash', 'bank', 'cheque', 'esewa', 'khalti', 'fonepay', 'card', 'online', 'other']
  .map((v) => ({ value: v, label: v }));

// =========================================================================
// Invoices
// =========================================================================

export function Invoices() {
  const { can, hasRole } = useAuth();
  const [params] = useSearchParams();
  const { data: lookups } = useFetch('/academics/lookups');
  const { wardQuery, wardId } = useWard();
  const list = useList('/finance/invoices', { ...(params.get('status') ? { status: params.get('status') } : {}), ...wardQuery });
  const isOwner = hasRole('student', 'guardian');
  usePaymentOutcome(() => list.refetch());
  const toast = useToast();
  const [reminding, setReminding] = useState(false);
  useEffect(() => { if (wardId) list.setFilter('student_id', wardId); }, [wardId]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendReminders = async () => {
    setReminding(true);
    try {
      const res = await api.post('/finance/reminders', { channels: ['app', 'sms', 'email'], overdue_only: true });
      toast.success(`Reminders going out to ${res.students} student(s) with overdue fees`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReminding(false);
    }
  };

  const [creating, setCreating] = useState(false);
  const [bulk, setBulk] = useState(false);

  const totals = (list.data && list.data.totals) || {};

  return (
    <>
      <PageHeader
        title="Invoices"
        subtitle={isOwner ? 'Fees billed to you, and what is still outstanding.' : 'Fee bills issued to students.'}
        actions={can('invoices.manage') && (
          <>
            <button type="button" className="btn-secondary" onClick={sendReminders} disabled={reminding}>
              {reminding && <Spinner className="h-4 w-4" />} Remind overdue
            </button>
            <button type="button" className="btn-secondary" onClick={() => setBulk(true)}>Bill a batch</button>
            <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
              <Plus /> New invoice
            </button>
          </>
        )}
      />

      {!isOwner && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Billed" value={fmtMoney(totals.billed)} />
          <Stat label="Collected" value={fmtMoney(totals.collected)} tone="good" />
          <Stat label="Outstanding" value={fmtMoney(totals.outstanding)} tone={Number(totals.outstanding) > 0 ? 'warn' : 'good'} />
        </div>
      )}

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Invoice number or student…" className="w-full sm:w-64" />
          <Select value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}
            options={['draft', 'unpaid', 'partial', 'paid', 'overdue', 'cancelled'].map((v) => ({ value: v, label: v }))}
            placeholder="All statuses" className="w-auto" />
          <Select value={list.filters.term_id || ''} onChange={(e) => list.setFilter('term_id', e.target.value)}
            options={opts(lookups && lookups.terms)} placeholder="All terms" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} invoices</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                {
                  key: 'invoice_no',
                  header: 'Invoice',
                  render: (r) => <Link to={`/finance/invoices/${r.id}`} className="font-mono text-xs hover:underline">{r.invoice_no}</Link>,
                },
                ...(isOwner ? [] : [{
                  key: 'student_name',
                  header: 'Student',
                  render: (r) => (
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.student_name}</span>
                      <span className="block truncate font-mono text-[11px] text-ink-500">{r.admission_no}</span>
                    </span>
                  ),
                }]),
                { key: 'title', header: 'For', render: (r) => r.title || r.term_name || '—' },
                { key: 'issue_date', header: 'Issued', render: (r) => fmtDate(r.issue_date) },
                {
                  key: 'due_date',
                  header: 'Due',
                  render: (r) => (r.due_date
                    ? <span className={r.status === 'overdue' ? 'text-red-600 dark:text-red-400' : ''}>{fmtDate(r.due_date)}</span>
                    : '—'),
                },
                { key: 'total', header: 'Total', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.total) },
                { key: 'paid', header: 'Paid', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.paid) },
                {
                  key: 'balance',
                  header: 'Balance',
                  className: 'text-right tabular-nums font-medium',
                  render: (r) => fmtMoney(r.balance),
                },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: '_pay',
                  header: '',
                  className: 'text-right',
                  // Paying from the list, without opening the invoice first.
                  render: (r) => <PayOnlineButton invoice={r} className="btn-primary btn-sm" compact />,
                },
              ]}
              rows={list.rows}
              empty={(
                <EmptyState
                  icon={Receipt}
                  title="No invoices"
                  message={isOwner
                    ? 'The college has not billed you for anything yet. Invoices appear here as soon as they are issued.'
                    : 'Issue an invoice, or bill a whole batch at once.'}
                />
              )}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <InvoiceModal open={creating} onClose={() => setCreating(false)} onDone={list.refetch} lookups={lookups || {}} />
      <BulkInvoiceModal open={bulk} onClose={() => setBulk(false)} onDone={list.refetch} lookups={lookups || {}} />
    </>
  );
}

function InvoiceModal({ open, onClose, onDone, lookups }) {
  const toast = useToast();
  const [form, setForm] = useState({ issue_date: todayISO() });
  const [items, setItems] = useState([{ description: '', amount: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const students = useFetch(open ? '/people/students' : null, { limit: 500 });
  const feeHeads = useFetch(open ? '/finance/fee-heads' : null, { limit: 100 });

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/finance/invoices', { ...form, items: items.filter((i) => i.description && i.amount) });
      toast.success('Invoice issued');
      setForm({ issue_date: todayISO() });
      setItems([{ description: '', amount: '' }]);
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const total = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="New invoice"
      footer={(
        <>
          <span className="mr-auto text-sm font-medium tabular-nums">Total: {fmtMoney(total)}</span>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="inv-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Issue
          </button>
        </>
      )}
    >
      <form id="inv-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
            {error}
          </div>
        )}
        <Field label="Student" required className="sm:col-span-2">
          <Select
            value={form.student_id || ''}
            onChange={set('student_id')}
            options={((students.data && students.data.data) || []).map((s) => ({
              value: s.id, label: `${s.full_name} (${s.admission_no})`,
            }))}
            placeholder="Choose a student…"
          />
        </Field>
        <Field label="Title"><Input value={form.title || ''} onChange={set('title')} placeholder="Semester I fees" /></Field>
        <Field label="Term">
          <Select value={form.term_id || ''} onChange={set('term_id')} options={opts(lookups.terms)} placeholder="Not term-specific" />
        </Field>
        <Field label="Issue date"><Input type="date" value={form.issue_date} onChange={set('issue_date')} /></Field>
        <Field label="Due date"><Input type="date" value={form.due_date || ''} onChange={set('due_date')} /></Field>

        <Field label="Lines" className="sm:col-span-2">
          <div className="space-y-2">
            {items.map((it, i) => (
              <div key={i} className="flex gap-2">
                <Select
                  value={it.fee_head_id || ''}
                  className="w-40"
                  placeholder="Head"
                  onChange={(e) => {
                    const head = ((feeHeads.data && feeHeads.data.data) || []).find((h) => String(h.id) === e.target.value);
                    setItems((s) => s.map((x, j) => (j === i
                      ? { ...x, fee_head_id: e.target.value, description: x.description || (head ? head.name : '') }
                      : x)));
                  }}
                  options={((feeHeads.data && feeHeads.data.data) || []).map((h) => ({ value: h.id, label: h.name }))}
                />
                <Input
                  value={it.description}
                  onChange={(e) => setItems((s) => s.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
                  placeholder="Description"
                />
                <Input
                  type="number"
                  step="0.01"
                  className="w-32 text-right tabular-nums"
                  value={it.amount}
                  onChange={(e) => setItems((s) => s.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                  placeholder="0.00"
                />
                {items.length > 1 && (
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setItems((s) => s.filter((_, j) => j !== i))} aria-label="Remove line"><X className="h-4 w-4" /></button>
                )}
              </div>
            ))}
            <button type="button" className="btn-secondary btn-sm" onClick={() => setItems((s) => [...s, { description: '', amount: '' }])}>
              Add line
            </button>
          </div>
        </Field>

        <Field label="Discount"><Input type="number" step="0.01" value={form.discount || ''} onChange={set('discount')} /></Field>
        <Field label="Notes"><Input value={form.notes || ''} onChange={set('notes')} /></Field>
      </form>
    </Modal>
  );
}

function BulkInvoiceModal({ open, onClose, onDone, lookups }) {
  const toast = useToast();
  const structures = useFetch(open ? '/finance/structures' : null);
  const [form, setForm] = useState({ issue_date: todayISO() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post('/finance/invoices/bulk', form);
      toast.success(`${res.created} invoice(s) issued`);
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bill a batch"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="bulk-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Issue invoices
          </button>
        </>
      )}
    >
      <form id="bulk-form" onSubmit={submit} className="grid gap-4">
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}
        <p className="text-sm text-ink-600 dark:text-ink-300">
          Issues one invoice per active student from a fee structure. Each invoice is written
          separately, so one bad record cannot undo the rest.
        </p>
        <Field label="Fee structure" required>
          <Select
            value={form.fee_structure_id || ''}
            onChange={set('fee_structure_id')}
            options={(structures.data || []).map((s) => ({ value: s.id, label: `${s.name} — ${fmtMoney(s.total)}` }))}
            placeholder="Choose a fee structure…"
          />
        </Field>
        <Field label="Batch" hint="Leave blank to use whatever the structure targets.">
          <Select value={form.batch_id || ''} onChange={set('batch_id')} options={opts(lookups.batches)} placeholder="From the structure" />
        </Field>
        <Field label="Section">
          <Select value={form.section_id || ''} onChange={set('section_id')} options={opts(lookups.sections)} placeholder="All sections" />
        </Field>
        <Field label="Term">
          <Select value={form.term_id || ''} onChange={set('term_id')} options={opts(lookups.terms)} placeholder="Not term-specific" />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Issue date"><Input type="date" value={form.issue_date} onChange={set('issue_date')} /></Field>
          <Field label="Due date"><Input type="date" value={form.due_date || ''} onChange={set('due_date')} /></Field>
        </div>
      </form>
    </Modal>
  );
}

export function InvoiceDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useFetch(`/finance/invoices/${id}`);
  const [paying, setPaying] = useState(false);
  usePaymentOutcome(() => refetch());

  if (loading) return <Loading rows={8} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return null;

  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/finance/invoices" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All invoices</Link>}
        title={data.invoice_no}
        subtitle={`${data.student_name} · ${data.admission_no}${data.program_name ? ` · ${data.program_name}` : ''}`}
        actions={(
          <>
            <StatusBadge status={data.status} />
            <a className="btn-secondary" href={api.docUrl('invoice', data.id)} target="_blank" rel="noreferrer">PDF</a>
            <PayOnlineButton invoice={data} />
            {can('payments.manage') && Number(data.balance) > 0 && (
              <button type="button" className="btn-primary" onClick={() => setPaying(true)}>Record payment</button>
            )}
          </>
        )}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total" value={fmtMoney(data.total)} />
        <Stat label="Paid" value={fmtMoney(data.paid)} tone="good" />
        <Stat label="Balance" value={fmtMoney(data.balance)} tone={Number(data.balance) > 0 ? 'bad' : 'good'} />
        <Stat label="Due" value={data.due_date ? fmtDate(data.due_date) : 'On receipt'} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Lines" className="lg:col-span-2" bodyClass="">
          <Table
            columns={[
              { key: 'description', header: 'Description', render: (r) => <span className="font-medium">{r.description}</span> },
              { key: 'fee_head_name', header: 'Head', render: (r) => r.fee_head_name || '—' },
              { key: 'quantity', header: 'Qty', className: 'text-right tabular-nums' },
              { key: 'amount', header: 'Amount', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.amount) },
            ]}
            rows={data.items}
            empty={<EmptyState title="No lines on this invoice" />}
            footer={(
              <>
                <tr>
                  <td className="td text-right text-ink-500" colSpan={3}>Subtotal</td>
                  <td className="td text-right tabular-nums">{fmtMoney(data.subtotal)}</td>
                </tr>
                {Number(data.discount) > 0 && (
                  <tr>
                    <td className="td text-right text-ink-500" colSpan={3}>Discount</td>
                    <td className="td text-right tabular-nums">−{fmtMoney(data.discount)}</td>
                  </tr>
                )}
                <tr>
                  <td className="td text-right font-medium" colSpan={3}>Total</td>
                  <td className="td text-right font-semibold tabular-nums">{fmtMoney(data.total)}</td>
                </tr>
              </>
            )}
          />
        </Card>

        <Card title="Payments" bodyClass="">
          <Table
            columns={[
              { key: 'receipt_no', header: 'Receipt', render: (r) => <span className="font-mono text-xs">{r.receipt_no}</span> },
              { key: 'paid_at', header: 'Date', render: (r) => fmtDate(r.paid_at) },
              { key: 'method', header: 'Method', render: (r) => <Badge>{r.method}</Badge> },
              { key: 'amount', header: 'Amount', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.amount) },
              { key: '_r', header: '', className: 'text-right', render: (r) => <a className="link text-xs" href={api.docUrl('receipt', r.id)} target="_blank" rel="noreferrer">Receipt</a> },
            ]}
            rows={data.payments}
            empty={<EmptyState icon={CreditCard} title="No payments recorded" />}
          />
        </Card>
      </div>

      <PaymentModal
        open={paying}
        onClose={() => setPaying(false)}
        onDone={refetch}
        invoice={data}
      />
    </>
  );
}

function PaymentModal({ open, onClose, onDone, invoice }) {
  const toast = useToast();
  const [form, setForm] = useState({ method: 'cash' });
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
      await api.post('/finance/payments', {
        ...form,
        invoice_id: invoice ? invoice.id : undefined,
        student_id: invoice ? invoice.student_id : form.student_id,
      });
      toast.success('Payment recorded');
      setForm({ method: 'cash' });
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a payment"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="pay-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Record
          </button>
        </>
      )}
    >
      <form id="pay-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
            {error}
          </div>
        )}
        {invoice && (
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-ink-850 sm:col-span-2">
            {invoice.invoice_no} · {invoice.student_name} · outstanding{' '}
            <strong className="tabular-nums">{fmtMoney(invoice.balance)}</strong>
          </p>
        )}
        <Field label="Amount" required>
          <Input type="number" step="0.01" min="0.01" value={form.amount || ''} onChange={set('amount')} required />
        </Field>
        <Field label="Method">
          <Select value={form.method} onChange={set('method')} options={METHODS} placeholder={undefined} />
        </Field>
        <Field label="Paid at"><Input type="datetime-local" value={form.paid_at || ''} onChange={set('paid_at')} /></Field>
        <Field label="Reference" hint="Cheque number, transaction id, etc.">
          <Input value={form.reference || ''} onChange={set('reference')} />
        </Field>
        <Field label="Notes" className="sm:col-span-2"><Input value={form.notes || ''} onChange={set('notes')} /></Field>
        <div className="sm:col-span-2">
          <Checkbox
            label="Allow this to exceed the outstanding balance"
            checked={!!form.allow_overpayment}
            onChange={set('allow_overpayment')}
          />
        </div>
      </form>
    </Modal>
  );
}

// =========================================================================
// Payments
// =========================================================================

// What a student or guardian actually comes to this screen for: what is owed
// and a way to pay it. Receipts are the history underneath, not the point.
function FeesDue() {
  const { wardQuery, wardId } = useWard();
  const invoices = useFetch('/finance/invoices', { ...wardQuery, limit: 100 }, [wardId]);
  const { data: cfg } = useFetch('/pay/config');
  usePaymentOutcome(() => invoices.refetch());

  if (invoices.loading) return <Loading rows={3} />;
  if (invoices.error) return <ErrorState error={invoices.error} onRetry={invoices.refetch} />;

  const rows = (invoices.data && invoices.data.data) || [];
  const totals = (invoices.data && invoices.data.totals) || { billed: 0, collected: 0, outstanding: 0 };
  const due = rows.filter((r) => Number(r.balance) > 0 && !['cancelled', 'draft'].includes(r.status));
  const online = cfg && (cfg.esewa || cfg.khalti);

  return (
    <>
      <div className="stagger mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Billed to date" value={fmtMoney(totals.billed)} icon={Receipt} countUp={false} />
        <Stat label="Paid" value={fmtMoney(totals.collected)} tone="good" icon={CircleCheck} countUp={false} />
        <Stat
          label="Outstanding"
          value={fmtMoney(totals.outstanding)}
          tone={Number(totals.outstanding) > 0 ? 'warn' : 'good'}
          icon={Wallet}
          countUp={false}
        />
      </div>

      <Card
        className="mb-5"
        title="Fees due"
        icon={Wallet}
        subtitle={due.length ? 'Pay the whole balance or part of it.' : undefined}
        bodyClass={due.length ? '' : 'card-pad'}
      >
        {rows.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No fee invoices yet"
            message="The college has not billed you for anything so far. Invoices appear here as soon as they are issued."
          />
        ) : due.length === 0 ? (
          <EmptyState
            icon={CircleCheck}
            title="Nothing outstanding"
            message="Every invoice issued to you has been paid in full."
          />
        ) : (
          <ul className="divide-y divide-ink-100 dark:divide-white/[0.06]">
            {due.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link to={`/finance/invoices/${inv.id}`} className="font-medium text-ink-900 hover:underline dark:text-white">
                      {inv.title || inv.term_name || 'College fees'}
                    </Link>
                    <StatusBadge status={inv.status} />
                  </p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {inv.invoice_no}
                    {inv.due_date && <> · due {fmtDate(inv.due_date)}</>}
                    {Number(inv.paid) > 0 && <> · {fmtMoney(inv.paid)} already paid</>}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold tabular-nums text-ink-900 dark:text-white">{fmtMoney(inv.balance)}</p>
                  <p className="text-[11px] text-ink-500">to pay</p>
                </div>
                <div className="flex items-center gap-2">
                  <a className="btn-secondary btn-sm" href={api.docUrl('invoice', inv.id)} target="_blank" rel="noreferrer">Invoice</a>
                  <PayOnlineButton invoice={inv} className="btn-primary btn-sm" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {due.length > 0 && !online && (
        <div className="mb-5"><PaymentUnavailable /></div>
      )}
    </>
  );
}

export function Payments() {
  const { can, hasRole } = useAuth();
  const toast = useToast();
  const { wardQuery } = useWard();
  const list = useList('/finance/payments', wardQuery);
  const [paying, setPaying] = useState(false);
  const isOwner = hasRole('student', 'guardian');

  return (
    <>
      <PageHeader
        title={isOwner ? 'Fees & payments' : 'Payments'}
        icon={CreditCard}
        subtitle={isOwner ? 'What you owe, how to pay it, and every receipt.' : 'Every receipt issued, with the collection total for the current filter.'}
        actions={can('payments.manage') && (
          <button type="button" className="btn-primary" onClick={() => setPaying(true)}>
            <Plus /> Record payment
          </button>
        )}
      />

      {isOwner && <FeesDue />}

      {!isOwner && list.data && (
        <div className="mb-4">
          <Stat label="Collected (current filter)" value={fmtMoney(list.data.collected)} tone="good" countUp={false} />
        </div>
      )}

      <Card title={isOwner ? 'Receipts' : undefined} icon={isOwner ? Receipt : undefined} bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Receipt, student or reference…" className="w-full sm:w-64" />
          <Select value={list.filters.method || ''} onChange={(e) => list.setFilter('method', e.target.value)}
            options={METHODS} placeholder="All methods" className="w-auto" />
          <Input type="date" value={list.filters.from || ''} onChange={(e) => list.setFilter('from', e.target.value)} className="w-auto" />
          <Input type="date" value={list.filters.to || ''} onChange={(e) => list.setFilter('to', e.target.value)} className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} payments</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              loading={list.loading}
              columns={[
                { key: 'receipt_no', header: 'Receipt', render: (r) => <span className="font-mono text-xs">{r.receipt_no}</span> },
                ...(isOwner ? [] : [{
                  key: 'student_name',
                  header: 'Student',
                  render: (r) => <span className="font-medium">{r.student_name}</span>,
                }]),
                {
                  key: 'invoice_no',
                  header: 'Invoice',
                  render: (r) => (r.invoice_no
                    ? <Link to={`/finance/invoices/${r.invoice_id}`} className="font-mono text-xs link">{r.invoice_no}</Link>
                    : <span className="text-ink-400">—</span>),
                },
                { key: 'paid_at', header: 'Paid at', render: (r) => fmtDateTime(r.paid_at) },
                { key: 'method', header: 'Method', render: (r) => <Badge>{r.method}</Badge> },
                { key: 'reference', header: 'Reference', render: (r) => r.reference || '—' },
                { key: 'amount', header: 'Amount', className: 'text-right tabular-nums font-medium', render: (r) => fmtMoney(r.amount) },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                { key: '_pdf', header: '', className: 'text-right', render: (r) => <a className="btn-secondary btn-sm" href={api.docUrl('receipt', r.id)} target="_blank" rel="noreferrer">Receipt</a> },
                ...(can('payments.manage') ? [{
                  key: '_a',
                  header: '',
                  className: 'text-right',
                  render: (r) => (r.status === 'confirmed' ? (
                    <ConfirmButton
                      message="Refund?"
                      onConfirm={async () => {
                        try {
                          await api.post(`/finance/payments/${r.id}/refund`, {});
                          toast.success('Refunded');
                          list.refetch();
                        } catch (err) { toast.error(err.message); }
                      }}
                    >
                      Refund
                    </ConfirmButton>
                  ) : null),
                }] : []),
              ]}
              rows={list.rows}
              empty={(
                <EmptyState
                  icon={CreditCard}
                  title="No payments yet"
                  message={isOwner ? 'Receipts appear here once a payment has been made.' : 'Receipts appear here as payments are recorded.'}
                />
              )}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <PaymentModalStandalone open={paying} onClose={() => setPaying(false)} onDone={list.refetch} />
    </>
  );
}

function PaymentModalStandalone({ open, onClose, onDone }) {
  const invoices = useFetch(open ? '/finance/invoices' : null, { status: 'unpaid', limit: 300 });
  const [invoice, setInvoice] = useState(null);

  return (
    <Modal open={open && !invoice} onClose={onClose} title="Record a payment" size="lg">
      <p className="mb-3 text-sm text-ink-600 dark:text-ink-300">
        Choose the invoice being paid. Balances and status update automatically.
      </p>
      <Table
        loading={invoices.loading}
        columns={[
          { key: 'invoice_no', header: 'Invoice', render: (r) => <span className="font-mono text-xs">{r.invoice_no}</span> },
          { key: 'student_name', header: 'Student', render: (r) => <span className="font-medium">{r.student_name}</span> },
          { key: 'due_date', header: 'Due', render: (r) => fmtDate(r.due_date) },
          { key: 'balance', header: 'Balance', className: 'text-right tabular-nums', render: (r) => fmtMoney(r.balance) },
          {
            key: '_a',
            header: '',
            className: 'text-right',
            render: (r) => <button type="button" className="btn-primary btn-sm" onClick={() => setInvoice(r)}>Pay</button>,
          },
        ]}
        rows={(invoices.data && invoices.data.data) || []}
        empty={<EmptyState icon={CircleCheck} title="No unpaid invoices" />}
      />
      {invoice && (
        <PaymentModal
          open
          invoice={invoice}
          onClose={() => { setInvoice(null); onClose(); }}
          onDone={() => { onDone(); setInvoice(null); onClose(); }}
        />
      )}
    </Modal>
  );
}

// =========================================================================
// Fee structures, expenses, scholarships
// =========================================================================

export function FeeStructures() {
  const { can } = useAuth();
  const toast = useToast();
  const { data: lookups } = useFetch('/academics/lookups');
  const structures = useFetch('/finance/structures');
  const feeHeads = useFetch('/finance/fee-heads', { limit: 100 });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({});
  const [items, setItems] = useState([{ fee_head_id: '', amount: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/finance/structures', { ...form, items: items.filter((i) => i.fee_head_id && i.amount) });
      toast.success('Fee structure created');
      setOpen(false);
      setForm({});
      setItems([{ fee_head_id: '', amount: '' }]);
      structures.refetch();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const total = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);

  return (
    <>
      <PageHeader
        title="Fee structures"
        subtitle="A reusable set of charges you can bill a whole batch from."
        actions={can('fees.manage') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> New structure
          </button>
        )}
      />

      <div className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {structures.loading && <Loading rows={3} />}
        {(structures.data || []).map((s) => (
          <Card
            key={s.id}
            title={s.name}
            subtitle={`${s.program_name || 'Any programme'}${s.batch_name ? ` · ${s.batch_name}` : ''}${s.term_number ? ` · term ${s.term_number}` : ''}`}
            actions={can('fees.manage') && (
              <ConfirmButton
                message="Delete?"
                onConfirm={async () => {
                  try {
                    await api.del(`/finance/structures/${s.id}`);
                    toast.success('Deleted');
                    structures.refetch();
                  } catch (err) { toast.error(err.message); }
                }}
              >
                Delete
              </ConfirmButton>
            )}
          >
            <ul className="space-y-1.5 text-sm">
              {(s.items || []).map((i) => (
                <li key={i.id} className="flex justify-between gap-3">
                  <span className="text-ink-600 dark:text-ink-300">{i.fee_head_name}</span>
                  <span className="tabular-nums">{fmtMoney(i.amount)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between border-t border-ink-200 pt-2 text-sm font-semibold dark:border-ink-800">
              <span>Total</span>
              <span className="tabular-nums">{fmtMoney(s.total)}</span>
            </div>
          </Card>
        ))}
        {structures.data && structures.data.length === 0 && (
          <Card className="md:col-span-2 xl:col-span-3">
            <EmptyState
              icon={Tags}
              title="No fee structures yet"
              message="Build one, then bill a whole batch from it in a single action."
              action={can('fees.manage') && <button type="button" className="btn-primary" onClick={() => setOpen(true)}>New structure</button>}
            />
          </Card>
        )}
      </div>

      <div className="mt-8">
        <ResourcePage
          title="Fee heads"
          subtitle="The individual charges a structure or invoice is built from."
          endpoint="/finance/fee-heads"
          createLabel="Add fee head"
          emptyTitle="No fee heads"
          columns={[
            { key: 'name', header: 'Name', render: (r) => <span className="font-medium">{r.name}</span> },
            { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code || '—'}</span> },
            { key: 'is_recurring', header: 'Recurring', render: (r) => (r.is_recurring ? <Badge tone="blue">every term</Badge> : <Badge>one-off</Badge>) },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]}
          fields={[
            { name: 'name', label: 'Name', type: 'text', required: true },
            { name: 'code', label: 'Code', type: 'text' },
            { name: 'description', label: 'Description', type: 'text', colSpan: 2 },
            { name: 'is_recurring', label: 'Recurring', type: 'checkbox', checkboxLabel: 'Charged every term' },
            { name: 'status', label: 'Status', type: 'select', default: 'active', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] },
          ]}
        />
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="New fee structure"
        footer={(
          <>
            <span className="mr-auto text-sm font-medium tabular-nums">Total: {fmtMoney(total)}</span>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="fs-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Create
            </button>
          </>
        )}
      >
        <form id="fs-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Name" required className="sm:col-span-2">
            <Input value={form.name || ''} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} required placeholder="BSc CSIT — Semester I" />
          </Field>
          <Field label="Programme">
            <Select value={form.program_id || ''} onChange={(e) => setForm((s) => ({ ...s, program_id: e.target.value }))}
              options={opts(lookups && lookups.programs)} placeholder="Any" />
          </Field>
          <Field label="Batch">
            <Select value={form.batch_id || ''} onChange={(e) => setForm((s) => ({ ...s, batch_id: e.target.value }))}
              options={opts(lookups && lookups.batches)} placeholder="Any" />
          </Field>
          <Field label="Term number">
            <Input type="number" min="1" value={form.term_number || ''} onChange={(e) => setForm((s) => ({ ...s, term_number: e.target.value }))} />
          </Field>

          <Field label="Charges" className="sm:col-span-2">
            <div className="space-y-2">
              {items.map((it, i) => (
                <div key={i} className="flex gap-2">
                  <Select
                    value={it.fee_head_id}
                    className="flex-1"
                    placeholder="Choose a fee head…"
                    onChange={(e) => setItems((s) => s.map((x, j) => (j === i ? { ...x, fee_head_id: e.target.value } : x)))}
                    options={((feeHeads.data && feeHeads.data.data) || []).map((h) => ({ value: h.id, label: h.name }))}
                  />
                  <Input
                    type="number"
                    step="0.01"
                    className="w-36 text-right tabular-nums"
                    value={it.amount}
                    onChange={(e) => setItems((s) => s.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    placeholder="0.00"
                  />
                  {items.length > 1 && (
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setItems((s) => s.filter((_, j) => j !== i))} aria-label="Remove"><X className="h-4 w-4" /></button>
                  )}
                </div>
              ))}
              <button type="button" className="btn-secondary btn-sm" onClick={() => setItems((s) => [...s, { fee_head_id: '', amount: '' }])}>
                Add charge
              </button>
            </div>
          </Field>
        </form>
      </Modal>
    </>
  );
}

export function Expenses() {
  const categories = useFetch('/finance/expense-categories', { limit: 100 });
  return (
    <ResourcePage
      title="Expenses"
      subtitle="What the institution spends, by category."
      endpoint="/finance/expenses"
      createLabel="Record expense"
      emptyTitle="No expenses recorded"
      emptyMessage="Recording spending here feeds the finance report."
      searchPlaceholder="Title, payee or voucher…"
      filters={[{
        name: 'category_id',
        label: 'categories',
        options: () => ((categories.data && categories.data.data) || []).map((c) => ({ value: c.id, label: c.name })),
      }]}
      columns={[
        { key: 'spent_on', header: 'Date', render: (r) => fmtDate(r.spent_on) },
        { key: 'title', header: 'Expense', render: (r) => <span className="font-medium">{r.title}</span> },
        { key: 'category_name', header: 'Category', render: (r) => r.category_name || '—' },
        { key: 'paid_to', header: 'Paid to', render: (r) => r.paid_to || '—' },
        { key: 'voucher_no', header: 'Voucher', render: (r) => <span className="font-mono text-xs">{r.voucher_no || '—'}</span> },
        { key: 'amount', header: 'Amount', className: 'text-right tabular-nums font-medium', render: (r) => fmtMoney(r.amount) },
      ]}
      fields={[
        { name: 'title', label: 'Title', type: 'text', required: true, colSpan: 2 },
        {
          name: 'category_id',
          label: 'Category',
          type: 'select',
          options: () => ((categories.data && categories.data.data) || []).map((c) => ({ value: c.id, label: c.name })),
        },
        { name: 'amount', label: 'Amount', type: 'number', required: true, step: '0.01' },
        { name: 'spent_on', label: 'Date', type: 'date', required: true, default: todayISO() },
        { name: 'paid_to', label: 'Paid to', type: 'text' },
        { name: 'voucher_no', label: 'Voucher number', type: 'text' },
        { name: 'description', label: 'Description', type: 'textarea', colSpan: 2 },
      ]}
    />
  );
}

export function Scholarships() {
  const students = useFetch('/people/students', { limit: 500 });
  return (
    <ResourcePage
      title="Scholarships & discounts"
      subtitle="Concessions granted to individual students."
      endpoint="/finance/scholarships"
      createLabel="Grant scholarship"
      emptyTitle="No scholarships granted"
      searchPlaceholder="Scholarship or student name…"
      filters={[{
        name: 'status',
        label: 'statuses',
        options: ['pending', 'approved', 'rejected', 'expired'].map((v) => ({ value: v, label: v })),
      }]}
      columns={[
        { key: 'student_name', header: 'Student', render: (r) => <span className="font-medium">{r.student_name}</span> },
        { key: 'admission_no', header: 'Admission no.', render: (r) => <span className="font-mono text-xs">{r.admission_no}</span> },
        { key: 'name', header: 'Scholarship' },
        {
          key: 'value',
          header: 'Value',
          className: 'text-right tabular-nums',
          render: (r) => (r.kind === 'percent' ? `${r.value}%` : fmtMoney(r.value)),
        },
        { key: 'reason', header: 'Reason', render: (r) => r.reason || '—' },
        { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      fields={[
        {
          name: 'student_id',
          label: 'Student',
          type: 'select',
          required: true,
          colSpan: 2,
          options: () => ((students.data && students.data.data) || []).map((s) => ({
            value: s.id, label: `${s.full_name} (${s.admission_no})`,
          })),
        },
        { name: 'name', label: 'Scholarship name', type: 'text', required: true, colSpan: 2 },
        {
          name: 'kind',
          label: 'Type',
          type: 'select',
          default: 'percent',
          options: [{ value: 'percent', label: 'Percentage' }, { value: 'fixed', label: 'Fixed amount' }],
        },
        { name: 'value', label: 'Value', type: 'number', step: '0.01', required: true },
        { name: 'valid_from', label: 'Valid from', type: 'date' },
        { name: 'valid_to', label: 'Valid to', type: 'date' },
        { name: 'reason', label: 'Reason', type: 'textarea', colSpan: 2 },
        {
          name: 'status',
          label: 'Status',
          type: 'select',
          default: 'approved',
          options: ['pending', 'approved', 'rejected', 'expired'].map((v) => ({ value: v, label: v })),
        },
      ]}
    />
  );
}
