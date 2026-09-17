import { useState } from 'react';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select,
  Textarea, Badge, StatusBadge, ErrorState, EmptyState, Spinner, useToast, Stat,
  ConfirmButton, Checkbox,
} from '../components/ui';
import { fmtDate, fmtMoney, todayISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';

import {
  Bookmark, Library, Plus,
} from 'lucide-react';

export function LibraryCatalogue() {
  const { can } = useAuth();
  const toast = useToast();
  const categories = useFetch('/library/categories', { limit: 100 });
  const books = useList('/library/books');
  const issues = useList('/library/issues', { status: 'issued' });
  const [tab, setTab] = useState('catalogue');

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ total_copies: 1 });
  const [cover, setCover] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const [issuing, setIssuing] = useState(null);
  const [returning, setReturning] = useState(null);

  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const addBook = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== '' && v !== undefined) fd.append(k, v); });
      if (cover) fd.append('cover', cover);
      await api.upload('/library/books', fd);
      toast.success('Book added');
      setAdding(false);
      setForm({ total_copies: 1 });
      setCover(null);
      books.refetch();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const TABS = [
    { key: 'catalogue', label: 'Catalogue' },
    ...(can('library.issue') ? [{ key: 'issues', label: 'Loans' }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Library"
        subtitle="Catalogue, loans, returns and fines."
        actions={(
          <>
            {can('library.manage') && (
              <button
                type="button"
                className="btn-secondary"
                onClick={async () => {
                  try {
                    const res = await api.post('/library/mark-overdue', {});
                    toast.success(`${res.marked} loan(s) marked overdue`);
                    issues.refetch();
                  } catch (err) { toast.error(err.message); }
                }}
              >
                Flag overdue
              </button>
            )}
            {can('library.manage') && (
              <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
                <Plus /> Add book
              </button>
            )}
          </>
        )}
      />

      {TABS.length > 1 && (
        <div className="mb-4 flex gap-1 border-b border-ink-200 dark:border-ink-800">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`border-b-2 px-3 py-2 text-sm transition ${
                tab === t.key
                  ? 'border-brand-600 font-medium text-brand-700 dark:border-brand-400 dark:text-brand-300'
                  : 'border-transparent text-ink-500 hover:text-ink-800 dark:hover:text-ink-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {tab === 'catalogue' && (
        <Card bodyClass="">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
            <SearchInput value={books.q} onChange={books.setQ} placeholder="Title, author, ISBN…" className="w-full sm:w-72" />
            <Select value={books.filters.category_id || ''} onChange={(e) => books.setFilter('category_id', e.target.value)}
              options={((categories.data && categories.data.data) || []).map((c) => ({ value: c.id, label: c.name }))}
              placeholder="All categories" className="w-auto" />
            <Checkbox
              label="On the shelf only"
              checked={books.filters.available === 'true'}
              onChange={(e) => books.setFilter('available', e.target.checked ? 'true' : '')}
            />
            <div className="flex-1" />
            <span className="text-xs text-ink-500 tabular-nums">{books.total} titles</span>
          </div>

          {books.error ? <ErrorState error={books.error} onRetry={books.refetch} /> : (
            <>
              <Table
                loading={books.loading}
                columns={[
                  {
                    key: 'title',
                    header: 'Book',
                    render: (r) => (
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink-900 dark:text-white">{r.title}</span>
                        <span className="block truncate text-xs text-ink-500">{r.author || 'Unknown author'}</span>
                      </span>
                    ),
                  },
                  { key: 'accession_no', header: 'Accession', render: (r) => <span className="font-mono text-xs">{r.accession_no || '—'}</span> },
                  { key: 'category_name', header: 'Category', render: (r) => r.category_name || '—' },
                  { key: 'shelf', header: 'Shelf', render: (r) => r.shelf || '—' },
                  {
                    key: 'available_copies',
                    header: 'Available',
                    render: (r) => (
                      <Badge tone={Number(r.available_copies) > 0 ? 'green' : 'red'}>
                        {r.available_copies} of {r.total_copies}
                      </Badge>
                    ),
                  },
                  {
                    key: '_a',
                    header: '',
                    className: 'text-right whitespace-nowrap',
                    render: (r) => (
                      <span className="flex justify-end gap-1.5">
                        {can('library.issue') && Number(r.available_copies) > 0 && (
                          <button type="button" className="btn-secondary btn-sm" onClick={() => setIssuing(r)}>Issue</button>
                        )}
                        {!can('library.issue') && Number(r.available_copies) === 0 && (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={async () => {
                              try {
                                await api.post(`/library/books/${r.id}/reserve`, {});
                                toast.success('Reserved — you will be told when a copy is free');
                              } catch (err) { toast.error(err.message); }
                            }}
                          >
                            Reserve
                          </button>
                        )}
                      </span>
                    ),
                  },
                ]}
                rows={books.rows}
                empty={(
                  <EmptyState
                    icon={Library}
                    title="The catalogue is empty"
                    message="Add the first title to start issuing books."
                    action={can('library.manage') && (
                      <button type="button" className="btn-primary" onClick={() => setAdding(true)}>Add book</button>
                    )}
                  />
                )}
              />
              <Pagination page={books.page} limit={books.limit} total={books.total} onPage={books.setPage} />
            </>
          )}
        </Card>
      )}

      {tab === 'issues' && (
        <Card bodyClass="">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
            <SearchInput value={issues.q} onChange={issues.setQ} placeholder="Book or borrower…" className="w-full sm:w-64" />
            <Select value={issues.filters.status || ''} onChange={(e) => issues.setFilter('status', e.target.value)}
              options={['issued', 'returned', 'overdue', 'lost'].map((v) => ({ value: v, label: v }))}
              placeholder="All statuses" className="w-auto" />
            <div className="flex-1" />
            <span className="text-xs text-ink-500 tabular-nums">{issues.total} loans</span>
          </div>

          <Table
            loading={issues.loading}
            columns={[
              { key: 'title', header: 'Book', render: (r) => <span className="font-medium">{r.title}</span> },
              { key: 'borrower_name', header: 'Borrower' },
              { key: 'issued_at', header: 'Issued', render: (r) => fmtDate(r.issued_at) },
              {
                key: 'due_at',
                header: 'Due',
                render: (r) => (
                  <span className={Number(r.days_overdue) > 0 && !r.returned_at ? 'text-red-600 dark:text-red-400' : ''}>
                    {fmtDate(r.due_at)}
                    {Number(r.days_overdue) > 0 && !r.returned_at && ` (${r.days_overdue}d late)`}
                  </span>
                ),
              },
              { key: 'returned_at', header: 'Returned', render: (r) => (r.returned_at ? fmtDate(r.returned_at) : '—') },
              {
                key: 'fine',
                header: 'Fine',
                className: 'text-right tabular-nums',
                render: (r) => (Number(r.fine) > 0
                  ? <Badge tone={r.fine_paid ? 'green' : 'red'}>{fmtMoney(r.fine)}</Badge>
                  : '—'),
              },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              {
                key: '_a',
                header: '',
                className: 'text-right whitespace-nowrap',
                render: (r) => (
                  <span className="flex justify-end gap-1.5">
                    {!r.returned_at && <button type="button" className="btn-secondary btn-sm" onClick={() => setReturning(r)}>Return</button>}
                    {Number(r.fine) > 0 && !r.fine_paid && (
                      <ConfirmButton
                        className="btn-secondary btn-sm"
                        message="Mark fine paid?"
                        onConfirm={async () => {
                          await api.post(`/library/issues/${r.id}/pay-fine`, {});
                          toast.success('Fine cleared');
                          issues.refetch();
                        }}
                      >
                        Clear fine
                      </ConfirmButton>
                    )}
                  </span>
                ),
              },
            ]}
            rows={issues.rows}
            empty={<EmptyState icon={Bookmark} title="No loans" />}
          />
          <Pagination page={issues.page} limit={issues.limit} total={issues.total} onPage={issues.setPage} />
        </Card>
      )}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        size="lg"
        title="Add a book"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
            <button type="submit" form="book-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Add
            </button>
          </>
        )}
      >
        <form id="book-form" onSubmit={addBook} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Title" required className="sm:col-span-2"><Input value={form.title || ''} onChange={set('title')} required /></Field>
          <Field label="Author"><Input value={form.author || ''} onChange={set('author')} /></Field>
          <Field label="Publisher"><Input value={form.publisher || ''} onChange={set('publisher')} /></Field>
          <Field label="ISBN"><Input value={form.isbn || ''} onChange={set('isbn')} /></Field>
          <Field label="Accession number" hint="Must be unique if given."><Input value={form.accession_no || ''} onChange={set('accession_no')} /></Field>
          <Field label="Category">
            <Select value={form.category_id || ''} onChange={set('category_id')}
              options={((categories.data && categories.data.data) || []).map((c) => ({ value: c.id, label: c.name }))}
              placeholder="Choose…" />
          </Field>
          <Field label="Edition"><Input value={form.edition || ''} onChange={set('edition')} /></Field>
          <Field label="Shelf"><Input value={form.shelf || ''} onChange={set('shelf')} /></Field>
          <Field label="Copies"><Input type="number" min="1" value={form.total_copies} onChange={set('total_copies')} /></Field>
          <Field label="Price"><Input type="number" step="0.01" value={form.price || ''} onChange={set('price')} /></Field>
          <Field label="Cover image">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setCover(e.target.files && e.target.files[0])}
              className="input file:mr-3 file:rounded file:border-0 file:bg-brand-600 file:px-3 file:py-1 file:text-white"
            />
          </Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={form.description || ''} onChange={set('description')} rows={2} /></Field>
        </form>
      </Modal>

      <IssueModal book={issuing} onClose={() => setIssuing(null)} onDone={() => { books.refetch(); issues.refetch(); }} />
      <ReturnModal loan={returning} onClose={() => setReturning(null)} onDone={() => { books.refetch(); issues.refetch(); }} />
    </>
  );
}

function IssueModal({ book, onClose, onDone }) {
  const toast = useToast();
  const users = useFetch(book ? '/people/users' : null, { limit: 500, status: 'active' });
  const [form, setForm] = useState({ issued_at: todayISO() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/library/issues', { ...form, book_id: book.id });
      toast.success('Book issued');
      setForm({ issued_at: todayISO() });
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
      open={!!book}
      onClose={onClose}
      title="Issue a book"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="issue-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Issue
          </button>
        </>
      )}
    >
      {book && (
        <form id="issue-form" onSubmit={submit} className="grid gap-4">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
              {error}
            </div>
          )}
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-ink-850">
            <strong>{book.title}</strong>
            {book.author && ` — ${book.author}`} · {book.available_copies} on the shelf
          </p>
          <Field label="Borrower" required>
            <Select
              value={form.user_id || ''}
              onChange={(e) => setForm((s) => ({ ...s, user_id: e.target.value }))}
              options={((users.data && users.data.data) || []).map((u) => ({ value: u.id, label: `${u.full_name} (${u.username})` }))}
              placeholder="Choose a borrower…"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Issued on"><Input type="date" value={form.issued_at} onChange={(e) => setForm((s) => ({ ...s, issued_at: e.target.value }))} /></Field>
            <Field label="Due back" hint="Defaults to the library loan period.">
              <Input type="date" value={form.due_at || ''} onChange={(e) => setForm((s) => ({ ...s, due_at: e.target.value }))} />
            </Field>
          </div>
          <Checkbox
            label="Issue even if they owe a fine"
            checked={!!form.ignore_fines}
            onChange={(e) => setForm((s) => ({ ...s, ignore_fines: e.target.checked }))}
          />
        </form>
      )}
    </Modal>
  );
}

function ReturnModal({ loan, onClose, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState({ returned_at: todayISO(), status: 'returned' });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post(`/library/issues/${loan.id}/return`, form);
      toast.success(res.fine > 0 ? `Returned — fine of ${fmtMoney(res.fine)} (${res.overdueDays} days late)` : 'Returned');
      onDone();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={!!loan}
      onClose={onClose}
      title="Return a book"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="ret-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Record return
          </button>
        </>
      )}
    >
      {loan && (
        <form id="ret-form" onSubmit={submit} className="grid gap-4">
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-ink-850">
            <strong>{loan.title}</strong> · {loan.borrower_name} · due {fmtDate(loan.due_at)}
          </p>
          <Field label="Returned on">
            <Input type="date" value={form.returned_at} onChange={(e) => setForm((s) => ({ ...s, returned_at: e.target.value }))} />
          </Field>
          <Field label="Condition">
            <Select
              value={form.status}
              onChange={(e) => setForm((s) => ({ ...s, status: e.target.value }))}
              placeholder={undefined}
              options={[{ value: 'returned', label: 'Returned' }, { value: 'lost', label: 'Lost' }]}
            />
          </Field>
          <Field label="Fine" hint="Leave blank to calculate it from the overdue days.">
            <Input type="number" step="0.01" value={form.fine ?? ''} onChange={(e) => setForm((s) => ({ ...s, fine: e.target.value }))} />
          </Field>
          <Field label="Remarks"><Input value={form.remarks || ''} onChange={(e) => setForm((s) => ({ ...s, remarks: e.target.value }))} /></Field>
        </form>
      )}
    </Modal>
  );
}

export function MyBooks() {
  const { data, loading, error, refetch } = useFetch('/library/my-books');
  const reservations = useFetch('/library/reservations');

  const outstanding = (data || []).filter((b) => !b.returned_at);
  const fines = (data || []).reduce((s, b) => s + (b.fine_paid ? 0 : Number(b.fine || 0)), 0);

  return (
    <>
      <PageHeader title="My books" subtitle="What you have on loan, what is due, and any fines." />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="On loan" value={outstanding.length} />
        <Stat
          label="Overdue"
          value={outstanding.filter((b) => Number(b.days_overdue) > 0).length}
          tone={outstanding.some((b) => Number(b.days_overdue) > 0) ? 'bad' : 'good'}
        />
        <Stat label="Unpaid fines" value={fmtMoney(fines)} tone={fines > 0 ? 'bad' : 'good'} />
        <Stat label="Reservations" value={(reservations.data || []).length} />
      </div>

      <Card title="Loan history" bodyClass="">
        {error ? <ErrorState error={error} onRetry={refetch} /> : (
          <Table
            loading={loading}
            columns={[
              { key: 'title', header: 'Book', render: (r) => <span className="font-medium">{r.title}</span> },
              { key: 'author', header: 'Author', render: (r) => r.author || '—' },
              { key: 'issued_at', header: 'Issued', render: (r) => fmtDate(r.issued_at) },
              {
                key: 'due_at',
                header: 'Due',
                render: (r) => (
                  <span className={Number(r.days_overdue) > 0 && !r.returned_at ? 'text-red-600 dark:text-red-400' : ''}>
                    {fmtDate(r.due_at)}
                  </span>
                ),
              },
              { key: 'returned_at', header: 'Returned', render: (r) => (r.returned_at ? fmtDate(r.returned_at) : '—') },
              {
                key: 'fine',
                header: 'Fine',
                className: 'text-right tabular-nums',
                render: (r) => (Number(r.fine) > 0 ? <Badge tone={r.fine_paid ? 'green' : 'red'}>{fmtMoney(r.fine)}</Badge> : '—'),
              },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            rows={data}
            empty={<EmptyState icon={Library} title="You have not borrowed anything yet" message="Browse the catalogue and ask the library to issue a book." />}
          />
        )}
      </Card>
    </>
  );
}
