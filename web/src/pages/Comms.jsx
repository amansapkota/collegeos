import { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import ResourcePage from '../components/ResourcePage';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select,
  Textarea, Checkbox, Badge, StatusBadge, Loading, ErrorState, EmptyState,
  Spinner, useToast, ConfirmButton,
} from '../components/ui';
import { fmtDate, fmtDateTime, fmtRelative, fmtTime, DAY_NAMES, initials } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useWard } from '../context/WardContext';

import {
  CalendarClock, ChevronLeft, ChevronRight, FileText, Megaphone, MessageSquareWarning, MessagesSquare, Paperclip, Pin, Plus, X,
} from 'lucide-react';

const opts = (rows) => (rows || []).map((r) => ({ value: r.id, label: r.name }));
const PRIORITY_TONE = { normal: 'gray', important: 'amber', urgent: 'red' };

// =========================================================================
// Notices
// =========================================================================

export function Notices() {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data: lookups } = useFetch('/academics/lookups');
  const list = useList('/comms/notices');

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ audience: 'all', priority: 'normal', status: 'published' });
  const [file, setFile] = useState(null);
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
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== '' && v !== undefined && v !== false) fd.append(k, v); });
      if (file) fd.append('file', file);
      await api.upload('/comms/notices', fd);
      toast.success(form.status === 'published' ? 'Notice published' : 'Draft saved');
      setOpen(false);
      setForm({ audience: 'all', priority: 'normal', status: 'published' });
      setFile(null);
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
        title="Notices"
        subtitle="Announcements for the college, a department, a batch or a single class."
        actions={can('notices.manage') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> New notice
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Search notices…" className="w-full sm:w-64" />
          <Select value={list.filters.priority || ''} onChange={(e) => list.setFilter('priority', e.target.value)}
            options={['normal', 'important', 'urgent'].map((v) => ({ value: v, label: v }))}
            placeholder="Any priority" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} notices</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : list.loading ? <div className="p-4"><Loading rows={5} /></div> : (
          <>
            {list.rows.length === 0 ? (
              <EmptyState icon={Megaphone} title="No notices" message="Announcements will appear here." />
            ) : (
              <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
                {list.rows.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/notices/${n.id}`)}
                      className="block w-full px-4 py-4 text-left row-hover sm:px-5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {!!n.is_pinned && <Pin className="h-3.5 w-3.5 text-brand-500" aria-label="Pinned" />}
                        <span className="font-medium text-ink-900 dark:text-white">{n.title}</span>
                        {n.priority !== 'normal' && <Badge tone={PRIORITY_TONE[n.priority]}>{n.priority}</Badge>}
                        {n.status !== 'published' && <StatusBadge status={n.status} />}
                        <Badge tone="blue">{n.audience}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm text-ink-600 dark:text-ink-300">{n.body}</p>
                      <p className="mt-1.5 text-xs text-ink-500">
                        {n.created_by_name || 'Administration'} · {fmtRelative(n.published_at || n.created_at)}
                        {n.attachment_path && <span className="inline-flex items-center gap-1"> · <Paperclip className="h-3 w-3" /> attachment</span>}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="New notice"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="notice-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} {form.status === 'published' ? 'Publish' : 'Save draft'}
            </button>
          </>
        )}
      >
        <form id="notice-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {error && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {error}
            </div>
          )}
          <Field label="Title" required className="sm:col-span-2"><Input value={form.title || ''} onChange={set('title')} required /></Field>
          <Field label="Message" required className="sm:col-span-2">
            <Textarea value={form.body || ''} onChange={set('body')} rows={6} required />
          </Field>
          <Field label="Audience">
            <Select value={form.audience} onChange={set('audience')} placeholder={undefined}
              options={[
                { value: 'all', label: 'Everyone' },
                { value: 'students', label: 'Students' },
                { value: 'staff', label: 'All staff' },
                { value: 'faculty', label: 'Faculty only' },
                { value: 'guardians', label: 'Parents / guardians' },
              ]} />
          </Field>
          <Field label="Priority">
            <Select value={form.priority} onChange={set('priority')} placeholder={undefined}
              options={['normal', 'important', 'urgent'].map((v) => ({ value: v, label: v }))} />
          </Field>
          <Field label="Limit to programme">
            <Select value={form.program_id || ''} onChange={set('program_id')} options={opts(lookups && lookups.programs)} placeholder="Any" />
          </Field>
          <Field label="Limit to batch">
            <Select value={form.batch_id || ''} onChange={set('batch_id')} options={opts(lookups && lookups.batches)} placeholder="Any" />
          </Field>
          <Field label="Limit to section">
            <Select value={form.section_id || ''} onChange={set('section_id')} options={opts(lookups && lookups.sections)} placeholder="Any" />
          </Field>
          <Field label="Limit to department" hint="Applies to staff notices.">
            <Select value={form.department_id || ''} onChange={set('department_id')} options={opts(lookups && lookups.departments)} placeholder="Any" />
          </Field>
          <Field label="Expires"><Input type="datetime-local" value={form.expires_at || ''} onChange={set('expires_at')} /></Field>
          <Field label="Attachment">
            <input
              type="file"
              onChange={(e) => setFile(e.target.files && e.target.files[0])}
              className="input file:mr-3 file:rounded file:border-0 file:bg-brand-600 file:px-3 file:py-1 file:text-white"
            />
          </Field>
          <div className="flex flex-wrap gap-4 sm:col-span-2">
            <Checkbox label="Pin to the top" checked={!!form.is_pinned} onChange={set('is_pinned')} />
            <Checkbox label="Also send by email" checked={!!form.send_email} onChange={set('send_email')} />
            <Checkbox label="Also send by SMS" checked={!!form.send_sms} onChange={set('send_sms')} />
            <Checkbox
              label="Save as draft"
              checked={form.status === 'draft'}
              onChange={(e) => setForm((s) => ({ ...s, status: e.target.checked ? 'draft' : 'published' }))}
            />
          </div>
        </form>
      </Modal>
    </>
  );
}

export function NoticeDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error, refetch } = useFetch(`/comms/notices/${id}`);

  if (loading) return <Loading rows={5} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return null;

  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/notices" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All notices</Link>}
        title={data.title}
        subtitle={`${data.created_by_name || 'Administration'} · ${fmtDateTime(data.published_at || data.created_at)}`}
        actions={(
          <>
            {data.priority !== 'normal' && <Badge tone={PRIORITY_TONE[data.priority]}>{data.priority}</Badge>}
            {can('notices.manage') && (
              <ConfirmButton
                message="Delete notice?"
                onConfirm={async () => {
                  try {
                    await api.del(`/comms/notices/${id}`);
                    toast.success('Deleted');
                    navigate('/notices');
                  } catch (err) { toast.error(err.message); }
                }}
              >
                Delete
              </ConfirmButton>
            )}
          </>
        )}
      />
      <Card>
        <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-800 dark:text-ink-100">{data.body}</div>
        {data.attachment_path && (
          <a className="btn-secondary mt-5" href={api.fileUrl(data.attachment_path, true)}>
            <Paperclip className="h-3.5 w-3.5" /> {data.attachment_name || 'Download attachment'}
          </a>
        )}
      </Card>
    </>
  );
}

// =========================================================================
// Messages
// =========================================================================

export function Messages() {
  const { threadId } = useParams();
  const { user, can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const threads = useFetch('/comms/threads');
  const thread = useFetch(threadId ? `/comms/threads/${threadId}` : null, null, [threadId]);

  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [composing, setComposing] = useState(false);

  const send = async (e) => {
    e.preventDefault();
    if (!reply.trim()) return;
    setSending(true);
    try {
      const fd = new FormData();
      fd.append('body', reply);
      await api.upload(`/comms/threads/${threadId}/reply`, fd);
      setReply('');
      thread.refetch();
      threads.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Messages"
        subtitle="Private conversations with students, parents and staff."
        actions={can('messages.send') && (
          <button type="button" className="btn-primary" onClick={() => setComposing(true)}>
            <Plus /> New message
          </button>
        )}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
        <Card bodyClass="" className={threadId ? 'hidden lg:block' : ''}>
          {threads.loading ? <div className="p-4"><Loading rows={4} /></div> : (threads.data || []).length === 0 ? (
            <EmptyState icon={MessagesSquare} title="No conversations" message="Start one with the New message button." />
          ) : (
            <ul className="max-h-[70vh] divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800/70">
              {threads.data.map((t) => (
                <li key={t.id}>
                  <Link
                    to={`/messages/${t.id}`}
                    className={`block px-4 py-3 row-hover ${String(t.id) === threadId ? 'bg-brand-50 dark:bg-brand-950/30' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-ink-900 dark:text-white">{t.subject}</span>
                      {Number(t.unread) > 0 && (
                        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white">
                          {t.unread}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-ink-500">{t.participants || 'Just you'}</p>
                    <p className="mt-0.5 truncate text-xs text-ink-400">{t.last_message}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card bodyClass="" className={!threadId ? 'hidden lg:block' : ''}>
          {!threadId ? (
            <EmptyState icon={MessagesSquare} title="Choose a conversation" />
          ) : thread.loading ? <div className="p-4"><Loading rows={5} /></div> : thread.error ? (
            <ErrorState error={thread.error} onRetry={thread.refetch} />
          ) : thread.data && (
            <div className="flex h-[70vh] flex-col">
              <div className="flex items-center gap-3 border-b border-ink-200 px-4 py-3 dark:border-ink-800">
                <button type="button" className="btn-ghost btn-sm lg:hidden" onClick={() => navigate('/messages')}><ChevronLeft /></button>
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink-900 dark:text-white">{thread.data.subject}</p>
                  <p className="truncate text-xs text-ink-500">{thread.data.participants.map((p) => p.full_name).join(', ')}</p>
                </div>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {thread.data.messages.map((m) => {
                  const mine = m.sender_id === user.id;
                  return (
                    <div key={m.id} className={`flex gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink-200 text-[10px] font-semibold text-ink-700 dark:bg-ink-800 dark:text-ink-200">
                        {initials(m.sender_name)}
                      </span>
                      <div className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-sm ${
                        mine ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-800 dark:bg-ink-850 dark:text-ink-100'
                      }`}
                      >
                        {!mine && <p className="mb-0.5 text-[11px] font-semibold opacity-70">{m.sender_name}</p>}
                        <p className="whitespace-pre-wrap">{m.body}</p>
                        {m.attachment_path && (
                          <a className="mt-1 block text-xs underline" href={api.fileUrl(m.attachment_path, true)}><Paperclip className="h-3.5 w-3.5" /> {m.attachment_name}</a>
                        )}
                        <p className="mt-1 text-[10px] opacity-60">{fmtRelative(m.created_at)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {can('messages.send') && (
                <form onSubmit={send} className="flex gap-2 border-t border-ink-200 p-3 dark:border-ink-800">
                  <Input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply…" />
                  <button type="submit" className="btn-primary" disabled={sending || !reply.trim()}>
                    {sending ? <Spinner className="h-4 w-4" /> : 'Send'}
                  </button>
                </form>
              )}
            </div>
          )}
        </Card>
      </div>

      <ComposeModal
        open={composing}
        onClose={() => setComposing(false)}
        onSent={(t) => { threads.refetch(); navigate(`/messages/${t.id}`); }}
      />
    </>
  );
}

function ComposeModal({ open, onClose, onSent }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const users = useFetch(open ? '/comms/recipients' : null, { q }, [q, open]);
  const [picked, setPicked] = useState([]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const t = await api.post('/comms/threads', {
        subject, body, participant_ids: picked.map((p) => p.id),
      });
      toast.success('Message sent');
      setPicked([]); setSubject(''); setBody(''); setQ('');
      onClose();
      onSent(t);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="New message"
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="compose-form" className="btn-primary" disabled={busy || !picked.length}>
            {busy && <Spinner className="h-4 w-4" />} Send
          </button>
        </>
      )}
    >
      <form id="compose-form" onSubmit={submit} className="space-y-4">
        <Field label="To">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {picked.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPicked((s) => s.filter((x) => x.id !== p.id))}
                className="badge bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200"
              >
                {p.full_name} <X className="h-3 w-3" />
              </button>
            ))}
          </div>
          <SearchInput value={q} onChange={setQ} placeholder="Search people by name…" />
          <ul className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-ink-200 dark:border-ink-700">
            {((users.data) || []).filter((u) => !picked.some((p) => p.id === u.id)).slice(0, 30).map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => setPicked((s) => [...s, u])}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-ink-50 dark:hover:bg-ink-850"
                >
                  <span>{u.full_name}</span>
                  <span className="text-xs text-ink-500">{String(u.role_slugs || '').replace(/_/g, ' ')}</span>
                </button>
              </li>
            ))}
          </ul>
        </Field>
        <Field label="Subject" required><Input value={subject} onChange={(e) => setSubject(e.target.value)} required /></Field>
        <Field label="Message" required><Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} required /></Field>
      </form>
    </Modal>
  );
}

// =========================================================================
// Calendar
// =========================================================================

const KIND_TONE = { holiday: 'green', exam: 'red', event: 'blue', deadline: 'amber', class: 'gray', meeting: 'cyan' };

export function Calendar() {
  const { can } = useAuth();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const events = useFetch('/comms/calendar', { limit: 200 });
  const [listView, setListView] = useState(false);

  const rows = (events.data && events.data.data) || [];
  const year = month.getFullYear();
  const m = month.getMonth();
  const firstDow = new Date(year, m, 1).getDay();
  const daysInMonth = new Date(year, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDow; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

  const iso = (d) => `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const onDay = (d) => {
    const day = iso(d);
    return rows.filter((e) => {
      const start = String(e.start_date).slice(0, 10);
      const end = e.end_date ? String(e.end_date).slice(0, 10) : start;
      return day >= start && day <= end;
    });
  };
  const today = new Date().toISOString().slice(0, 10);

  if (listView && can('calendar.manage')) {
    return (
      <>
        <div className="mb-3"><button type="button" className="btn-secondary btn-sm" onClick={() => setListView(false)}><ChevronLeft /> Month view</button></div>
        <ResourcePage
          title="Calendar events"
          subtitle="Holidays, exam windows, deadlines and events."
          endpoint="/comms/calendar"
          createLabel="Add event"
          emptyTitle="No events"
          columns={[
            { key: 'start_date', header: 'Date', render: (r) => `${fmtDate(r.start_date)}${r.end_date && r.end_date !== r.start_date ? ` → ${fmtDate(r.end_date)}` : ''}` },
            { key: 'title', header: 'Event', render: (r) => <span className="font-medium">{r.title}</span> },
            { key: 'kind', header: 'Kind', render: (r) => <Badge tone={KIND_TONE[r.kind]}>{r.kind}</Badge> },
            { key: 'location', header: 'Where', render: (r) => r.location || '—' },
          ]}
          fields={[
            { name: 'title', label: 'Title', type: 'text', required: true, colSpan: 2 },
            { name: 'kind', label: 'Kind', type: 'select', default: 'event', options: Object.keys(KIND_TONE).map((v) => ({ value: v, label: v })) },
            { name: 'location', label: 'Location', type: 'text' },
            { name: 'start_date', label: 'Starts', type: 'date', required: true },
            { name: 'end_date', label: 'Ends', type: 'date' },
            { name: 'start_time', label: 'Start time', type: 'time' },
            { name: 'end_time', label: 'End time', type: 'time' },
            { name: 'description', label: 'Description', type: 'textarea', colSpan: 2 },
          ]}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Academic calendar"
        subtitle="Holidays, exams, deadlines and events."
        actions={(
          <>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setMonth(new Date(year, m - 1, 1))}><ChevronLeft /></button>
            <span className="min-w-[9rem] text-center text-sm font-medium">
              {month.toLocaleString('en', { month: 'long', year: 'numeric' })}
            </span>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setMonth(new Date(year, m + 1, 1))}><ChevronRight /></button>
            {can('calendar.manage') && (
              <button type="button" className="btn-primary" onClick={() => setListView(true)}>Manage events</button>
            )}
          </>
        )}
      />

      <Card bodyClass="">
        {events.loading ? <div className="p-4"><Loading rows={5} /></div> : (
          <div className="overflow-x-auto">
            <div className="grid min-w-[640px] grid-cols-7">
              {DAY_NAMES.map((d) => (
                <div key={d} className="border-b border-ink-200 px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-ink-500 dark:border-ink-800">
                  {d.slice(0, 3)}
                </div>
              ))}
              {cells.map((d, i) => (
                <div
                  key={i}
                  className={`min-h-[96px] border-b border-r border-ink-100 p-1.5 dark:border-ink-800/60 ${
                    d && iso(d) === today ? 'bg-brand-50/70 dark:bg-brand-950/30' : ''
                  }`}
                >
                  {d && (
                    <>
                      <p className={`text-xs tabular-nums ${iso(d) === today ? 'font-bold text-brand-700 dark:text-brand-300' : 'text-ink-500'}`}>{d}</p>
                      <div className="mt-1 space-y-1">
                        {onDay(d).slice(0, 3).map((e) => (
                          <div key={e.id} title={e.title} className="truncate">
                            <Badge tone={KIND_TONE[e.kind]}>{e.title}</Badge>
                          </div>
                        ))}
                        {onDay(d).length > 3 && <p className="text-[10px] text-ink-500">+{onDay(d).length - 3} more</p>}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        {Object.entries(KIND_TONE).map(([k, t]) => <Badge key={k} tone={t}>{k}</Badge>)}
      </div>
    </>
  );
}

// =========================================================================
// Weekly timetable
// =========================================================================

export function Timetable() {
  const { wardQuery, wardId } = useWard();
  const { data, loading, error, refetch } = useFetch('/dashboard/timetable', wardQuery, [wardId]);
  const today = new Date().getDay();

  return (
    <>
      <PageHeader title="Timetable" subtitle="Your weekly schedule." />
      {loading && <Loading rows={6} />}
      {error && <ErrorState error={error} onRetry={refetch} />}
      {data && (
        data.every((d) => d.slots.length === 0) ? (
          <Card><EmptyState icon={CalendarClock} title="Nothing scheduled" message="Timetable slots are added from each class page." /></Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.filter((d) => d.slots.length > 0).map((d) => (
              <Card
                key={d.day}
                title={d.name}
                actions={d.day === today && <Badge tone="green">today</Badge>}
                bodyClass=""
                className={d.day === today ? 'ring-2 ring-brand-500/40' : ''}
              >
                <ul className="divide-y divide-ink-100 dark:divide-ink-800/70">
                  {d.slots.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="w-24 shrink-0 text-xs tabular-nums text-ink-500">
                        {fmtTime(s.start_time)}–{fmtTime(s.end_time)}
                      </span>
                      <Link to={`/classes/${s.offering_id}`} className="min-w-0 flex-1 hover:underline">
                        <span className="block truncate text-sm font-medium">{s.title}</span>
                        <span className="block truncate text-xs text-ink-500">
                          {s.code}{s.section_name && ` · ${s.section_name}`}{s.faculty_name && ` · ${s.faculty_name}`}{s.room_name && ` · ${s.room_name}`}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )
      )}
    </>
  );
}

// =========================================================================
// Complaints
// =========================================================================

export function Complaints() {
  const { can } = useAuth();
  const toast = useToast();
  const list = useList('/comms/complaints');
  const canHandle = can('complaints.manage');

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ category: 'general', priority: 'normal' });
  const [handling, setHandling] = useState(null);
  const [response, setResponse] = useState({ status: 'in_progress', response: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== '' && v !== undefined) fd.append(k, v); });
      await api.upload('/comms/complaints', fd);
      toast.success('Submitted — the office has been notified');
      setOpen(false);
      setForm({ category: 'general', priority: 'normal' });
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const respond = async () => {
    try {
      await api.put(`/comms/complaints/${handling.id}`, response);
      toast.success('Updated');
      setHandling(null);
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader
        title="Complaints & feedback"
        subtitle={canHandle ? 'Issues raised by students, parents and staff.' : 'Raise an issue or give feedback to the college.'}
        actions={can('complaints.submit') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            <Plus /> New
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <Select value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}
            options={['open', 'in_progress', 'resolved', 'closed', 'rejected'].map((v) => ({ value: v, label: v.replace('_', ' ') }))}
            placeholder="All statuses" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total}</span>
        </div>
        <Table
          loading={list.loading}
          columns={[
            {
              key: 'subject',
              header: 'Subject',
              render: (r) => (
                <span className="min-w-0">
                  <span className="block truncate font-medium">{r.subject}</span>
                  <span className="block max-w-md truncate text-xs text-ink-500">{r.body}</span>
                </span>
              ),
            },
            { key: 'category', header: 'Category', render: (r) => <Badge>{r.category}</Badge> },
            ...(canHandle ? [{ key: 'submitted_by', header: 'From', render: (r) => r.submitted_by || <span className="italic text-ink-400">anonymous</span> }] : []),
            { key: 'priority', header: 'Priority', render: (r) => <Badge tone={r.priority === 'high' ? 'red' : 'gray'}>{r.priority}</Badge> },
            { key: 'created_at', header: 'Raised', render: (r) => fmtDate(r.created_at) },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            {
              key: '_a',
              header: '',
              className: 'text-right',
              render: (r) => (canHandle
                ? <button type="button" className="btn-secondary btn-sm" onClick={() => { setHandling(r); setResponse({ status: r.status, response: r.response || '' }); }}>Respond</button>
                : r.response ? <button type="button" className="btn-secondary btn-sm" onClick={() => setHandling(r)}>View reply</button> : null),
            },
          ]}
          rows={list.rows}
          empty={<EmptyState icon={MessageSquareWarning} title="Nothing raised" />}
        />
        <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Raise a complaint or feedback"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="cmp-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Submit
            </button>
          </>
        )}
      >
        <form id="cmp-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Category">
            <Select value={form.category} onChange={(e) => setForm((s) => ({ ...s, category: e.target.value }))} placeholder={undefined}
              options={['general', 'academic', 'facilities', 'finance', 'transport', 'harassment', 'suggestion'].map((v) => ({ value: v, label: v }))} />
          </Field>
          <Field label="Priority">
            <Select value={form.priority} onChange={(e) => setForm((s) => ({ ...s, priority: e.target.value }))} placeholder={undefined}
              options={['low', 'normal', 'high'].map((v) => ({ value: v, label: v }))} />
          </Field>
          <Field label="Subject" required className="sm:col-span-2">
            <Input value={form.subject || ''} onChange={(e) => setForm((s) => ({ ...s, subject: e.target.value }))} required />
          </Field>
          <Field label="Details" required className="sm:col-span-2">
            <Textarea value={form.body || ''} onChange={(e) => setForm((s) => ({ ...s, body: e.target.value }))} rows={5} required />
          </Field>
          <div className="sm:col-span-2">
            <Checkbox
              label="Hide my name from the people handling this"
              checked={!!form.is_anonymous}
              onChange={(e) => setForm((s) => ({ ...s, is_anonymous: e.target.checked }))}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={!!handling}
        onClose={() => setHandling(null)}
        title={handling ? handling.subject : ''}
        footer={canHandle ? (
          <>
            <button type="button" className="btn-secondary" onClick={() => setHandling(null)}>Cancel</button>
            <button type="button" className="btn-primary" onClick={respond}>Save</button>
          </>
        ) : <button type="button" className="btn-secondary" onClick={() => setHandling(null)}>Close</button>}
      >
        {handling && (
          <div className="space-y-4">
            <p className="whitespace-pre-wrap rounded-lg bg-ink-50 px-3 py-2 text-sm dark:bg-ink-850">{handling.body}</p>
            {canHandle ? (
              <>
                <Field label="Status">
                  <Select value={response.status} onChange={(e) => setResponse((s) => ({ ...s, status: e.target.value }))} placeholder={undefined}
                    options={['open', 'in_progress', 'resolved', 'closed', 'rejected'].map((v) => ({ value: v, label: v.replace('_', ' ') }))} />
                </Field>
                <Field label="Response" hint="The person who raised it can read this.">
                  <Textarea value={response.response} onChange={(e) => setResponse((s) => ({ ...s, response: e.target.value }))} rows={4} />
                </Field>
              </>
            ) : (
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-500">Response</p>
                <p className="whitespace-pre-wrap text-sm">{handling.response}</p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}

// =========================================================================
// Documents
// =========================================================================

export function Documents() {
  const { can } = useAuth();
  const toast = useToast();
  const list = useList('/comms/documents');
  const students = useFetch(can('documents.manage') ? '/people/students' : null, { limit: 500 });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ kind: 'certificate' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== '' && v !== undefined) fd.append(k, v); });
      if (file) fd.append('file', file);
      await api.upload('/comms/documents', fd);
      toast.success('Document uploaded');
      setOpen(false);
      setForm({ kind: 'certificate' });
      setFile(null);
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Documents & certificates"
        subtitle="Certificates, transcripts and records issued by the college."
        actions={can('documents.manage') && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}><Plus /> Upload</button>
        )}
      />
      <Card bodyClass="">
        <Table
          loading={list.loading}
          columns={[
            { key: 'title', header: 'Document', render: (r) => <span className="font-medium">{r.title}</span> },
            { key: 'kind', header: 'Kind', render: (r) => <Badge tone="blue">{r.kind}</Badge> },
            { key: 'student_name', header: 'Student', render: (r) => r.student_name || '—' },
            { key: 'serial_no', header: 'Serial', render: (r) => <span className="font-mono text-xs">{r.serial_no || '—'}</span> },
            { key: 'issued_at', header: 'Issued', render: (r) => (r.issued_at ? fmtDate(r.issued_at) : '—') },
            { key: 'is_verified', header: '', render: (r) => (r.is_verified ? <Badge tone="green">verified</Badge> : null) },
            {
              key: '_a',
              header: '',
              className: 'text-right whitespace-nowrap',
              render: (r) => (
                <span className="flex justify-end gap-1.5">
                  {r.file_path && <a className="btn-secondary btn-sm" href={api.fileUrl(r.file_path, true)}>Download</a>}
                  {can('documents.manage') && (
                    <ConfirmButton message="Delete?" onConfirm={async () => { await api.del(`/comms/documents/${r.id}`); list.refetch(); }}>
                      Delete
                    </ConfirmButton>
                  )}
                </span>
              ),
            },
          ]}
          rows={list.rows}
          empty={<EmptyState icon={FileText} title="No documents" />}
        />
        <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Upload a document"
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" form="doc-form" className="btn-primary" disabled={busy || !file}>
              {busy && <Spinner className="h-4 w-4" />} Upload
            </button>
          </>
        )}
      >
        <form id="doc-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Title" required className="sm:col-span-2">
            <Input value={form.title || ''} onChange={(e) => setForm((s) => ({ ...s, title: e.target.value }))} required />
          </Field>
          <Field label="Kind">
            <Select value={form.kind} onChange={(e) => setForm((s) => ({ ...s, kind: e.target.value }))} placeholder={undefined}
              options={['certificate', 'transcript', 'character_certificate', 'migration', 'id_card', 'citizenship', 'marksheet', 'other']
                .map((v) => ({ value: v, label: v.replace(/_/g, ' ') }))} />
          </Field>
          <Field label="Serial number"><Input value={form.serial_no || ''} onChange={(e) => setForm((s) => ({ ...s, serial_no: e.target.value }))} /></Field>
          <Field label="Student" className="sm:col-span-2">
            <Select value={form.student_id || ''} onChange={(e) => setForm((s) => ({ ...s, student_id: e.target.value }))}
              options={((students.data && students.data.data) || []).map((s) => ({ value: s.id, label: `${s.full_name} (${s.admission_no})` }))}
              placeholder="Not tied to a student" />
          </Field>
          <Field label="Issued on"><Input type="date" value={form.issued_at || ''} onChange={(e) => setForm((s) => ({ ...s, issued_at: e.target.value }))} /></Field>
          <Field label="File" required>
            <input type="file" onChange={(e) => setFile(e.target.files && e.target.files[0])}
              className="input file:mr-3 file:rounded file:border-0 file:bg-brand-600 file:px-3 file:py-1 file:text-white" />
          </Field>
          <div className="sm:col-span-2">
            <Checkbox label="Verified original" checked={!!form.is_verified} onChange={(e) => setForm((s) => ({ ...s, is_verified: e.target.checked }))} />
          </div>
        </form>
      </Modal>
    </>
  );
}

// =========================================================================
// Internships & projects
// =========================================================================

export function Internships() {
  const { can } = useAuth();
  const students = useFetch(can('internships.manage') ? '/people/students' : null, { limit: 500 });
  const staff = useFetch(can('internships.manage') ? '/people/staff' : null, { limit: 200 });
  return (
    <ResourcePage
      title="Projects & internships"
      subtitle="Final-year projects, internships, research and theses."
      endpoint="/comms/internships"
      canCreate={can('internships.manage')}
      canEdit={can('internships.manage')}
      canDelete={can('internships.manage')}
      createLabel="Add project"
      emptyTitle="Nothing tracked yet"
      searchPlaceholder="Title, organisation or student…"
      filters={[
        { name: 'kind', label: 'kinds', options: ['internship', 'project', 'research', 'thesis'].map((v) => ({ value: v, label: v })) },
        { name: 'status', label: 'statuses', options: ['proposed', 'approved', 'ongoing', 'submitted', 'evaluated', 'rejected'].map((v) => ({ value: v, label: v })) },
      ]}
      columns={[
        { key: 'title', header: 'Title', render: (r) => <span className="font-medium">{r.title}</span> },
        { key: 'student_name', header: 'Student' },
        { key: 'kind', header: 'Kind', render: (r) => <Badge tone="blue">{r.kind}</Badge> },
        { key: 'organization', header: 'Organisation', render: (r) => r.organization || '—' },
        { key: 'supervisor_name', header: 'Supervisor', render: (r) => r.supervisor_name || r.external_supervisor || '—' },
        { key: 'marks', header: 'Marks', className: 'tabular-nums', render: (r) => r.marks ?? '—' },
        { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      fields={[
        {
          name: 'student_id', label: 'Student', type: 'select', required: true, colSpan: 2,
          options: () => ((students.data && students.data.data) || []).map((s) => ({ value: s.id, label: `${s.full_name} (${s.admission_no})` })),
        },
        { name: 'title', label: 'Title', type: 'text', required: true, colSpan: 2 },
        { name: 'kind', label: 'Kind', type: 'select', default: 'project', options: ['internship', 'project', 'research', 'thesis'].map((v) => ({ value: v, label: v })) },
        { name: 'organization', label: 'Organisation', type: 'text' },
        {
          name: 'supervisor_id', label: 'Supervisor', type: 'select',
          options: () => ((staff.data && staff.data.data) || []).map((s) => ({ value: s.user_id, label: s.full_name })),
        },
        { name: 'external_supervisor', label: 'External supervisor', type: 'text' },
        { name: 'start_date', label: 'Starts', type: 'date' },
        { name: 'end_date', label: 'Ends', type: 'date' },
        { name: 'marks', label: 'Marks', type: 'number' },
        { name: 'status', label: 'Status', type: 'select', default: 'proposed', options: ['proposed', 'approved', 'ongoing', 'submitted', 'evaluated', 'rejected'].map((v) => ({ value: v, label: v })) },
        { name: 'description', label: 'Description', type: 'textarea', colSpan: 2 },
      ]}
    />
  );
}

export function Guardians() {
  return (
    <ResourcePage
      title="Guardians"
      subtitle="Parents and guardians linked to students. Add them from a student's record."
      endpoint="/people/guardians"
      canCreate={false}
      canEdit={false}
      canDelete={false}
      searchPlaceholder="Name, phone or email…"
      emptyTitle="No guardians yet"
      emptyMessage="Guardians are added during admission or from the student's page."
      columns={[
        { key: 'full_name', header: 'Name', render: (r) => <span className="font-medium">{r.full_name}</span> },
        { key: 'relation', header: 'Relation' },
        { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
        { key: 'email', header: 'Email', render: (r) => r.email || '—' },
        { key: 'student_count', header: 'Students', className: 'tabular-nums' },
        { key: 'user_id', header: 'Portal', render: (r) => (r.user_id ? <Badge tone="green">has login</Badge> : <Badge>no login</Badge>) },
      ]}
    />
  );
}
