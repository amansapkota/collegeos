import { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../lib/api';
import { useList, useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Select,
  Checkbox, StatusBadge, Badge, Loading, ErrorState, EmptyState, Spinner,
  useToast, ConfirmButton,
} from '../components/ui';
import { fmtDate, fmtMoney, initials } from '../lib/format';
import { useAuth } from '../context/AuthContext';

import {
  ChevronLeft, GraduationCap, Plus, UserCog,
} from 'lucide-react';

const opts = (rows) => (rows || []).map((r) => ({ value: r.id, label: r.name }));

const ROLE_CHOICES = [
  ['faculty', 'Faculty'], ['hod', 'Head of Department'], ['admin', 'Administrator'],
  ['exam_officer', 'Examination Officer'], ['accountant', 'Accountant'],
  ['hr', 'HR Manager'], ['librarian', 'Librarian'], ['super_admin', 'Super Administrator'],
];

function StaffModal({ open, onClose, onDone, lookups, existing }) {
  const toast = useToast();
  const isEdit = !!(existing && existing.id);
  const [form, setForm] = useState({});
  const [roles, setRoles] = useState(['faculty']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);

  // Seed the form whenever the modal opens for a different record. Doing this
  // in an effect rather than during render keeps React from re-entering the
  // component mid-paint.
  useEffect(() => {
    if (!open) return;
    setCreated(null);
    setError(null);
    setForm(isEdit
      ? {
        ...existing,
        join_date: existing.join_date ? String(existing.join_date).slice(0, 10) : '',
        dob: existing.dob ? String(existing.dob).slice(0, 10) : '',
        user_status: existing.user_status,
      }
      : { staff_type: 'faculty', employment_type: 'full_time', status: 'active', send_welcome_email: true });
    setRoles(isEdit && existing.role_slugs ? String(existing.role_slugs).split(',') : ['faculty']);
    // `existing` is a row object that is stable while the modal is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existing && existing.id]);

  const close = () => { setCreated(null); setError(null); onClose(); };

  const set = (k) => (e) => setForm((s) => ({
    ...s,
    [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
  }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = { ...form, roles };
      if (isEdit) {
        await api.put(`/people/staff/${existing.id}`, payload);
        toast.success('Staff record updated');
        onDone();
        close();
      } else {
        const result = await api.post('/people/staff', payload);
        if (result.generatedPassword) setCreated(result);
        else { toast.success('Staff member added'); onDone(); close(); }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <Modal
        open={open}
        onClose={() => { onDone(); close(); }}
        title="Staff member added"
        footer={<button type="button" className="btn-primary" onClick={() => { onDone(); close(); }}>Done</button>}
      >
        <p className="text-sm text-ink-600 dark:text-ink-300">
          <strong>{created.full_name}</strong> can now sign in.
        </p>
        <div className="mt-4 rounded-lg border border-amber-400/50 bg-amber-50 p-4 dark:bg-amber-950/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200">
            Temporary sign-in details
          </p>
          <dl className="mt-2 space-y-1 font-mono text-sm text-amber-900 dark:text-amber-100">
            <div className="flex gap-2"><dt className="w-20 opacity-70">Username</dt><dd>{created.username}</dd></div>
            <div className="flex gap-2"><dt className="w-20 opacity-70">Password</dt><dd>{created.generatedPassword}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
            Shown once only. It has also been emailed to {created.email}.
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={isEdit ? 'Edit staff member' : 'Add a staff member'}
      footer={(
        <>
          <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
          <button type="submit" form="staff-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="h-4 w-4" />} Save
          </button>
        </>
      )}
    >
      <form id="staff-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
            {error}
          </div>
        )}

        <Field label="Full name" required><Input value={form.full_name || ''} onChange={set('full_name')} required /></Field>
        <Field label="Email" required><Input type="email" value={form.email || ''} onChange={set('email')} required /></Field>
        <Field label="Employee ID" required><Input value={form.employee_id || ''} onChange={set('employee_id')} required /></Field>
        <Field label="Phone"><Input value={form.phone || ''} onChange={set('phone')} /></Field>

        <Field label="Department">
          <Select value={form.department_id || ''} onChange={set('department_id')} options={opts(lookups.departments)} placeholder="Choose…" />
        </Field>
        <Field label="Designation"><Input value={form.designation || ''} onChange={set('designation')} placeholder="Assistant Professor" /></Field>

        <Field label="Staff type">
          <Select value={form.staff_type || 'faculty'} onChange={set('staff_type')}
            options={['faculty', 'admin', 'support', 'management'].map((v) => ({ value: v, label: v }))} />
        </Field>
        <Field label="Employment type">
          <Select value={form.employment_type || 'full_time'} onChange={set('employment_type')}
            options={['full_time', 'part_time', 'contract', 'visiting'].map((v) => ({ value: v, label: v.replace('_', ' ') }))} />
        </Field>

        <Field label="Joined on"><Input type="date" value={form.join_date || ''} onChange={set('join_date')} /></Field>
        <Field label="Basic salary" hint="Used as the starting point for payroll.">
          <Input type="number" step="0.01" value={form.basic_salary || ''} onChange={set('basic_salary')} />
        </Field>

        <Field label="Qualification" className="sm:col-span-2"><Input value={form.qualification || ''} onChange={set('qualification')} /></Field>
        <Field label="Specialisation" className="sm:col-span-2"><Input value={form.specialization || ''} onChange={set('specialization')} /></Field>

        <Field label="Record status">
          <Select value={form.status || 'active'} onChange={set('status')}
            options={['active', 'on_leave', 'resigned', 'terminated'].map((v) => ({ value: v, label: v.replace('_', ' ') }))} />
        </Field>
        {isEdit && (
          <Field label="Account status" hint="Suspending signs them out everywhere.">
            <Select value={form.user_status || 'active'} onChange={set('user_status')}
              options={['active', 'inactive', 'suspended'].map((v) => ({ value: v, label: v }))} />
          </Field>
        )}

        <Field label="Roles" className="sm:col-span-2" hint="What they can reach in the portal.">
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-ink-200 p-3 dark:border-ink-700 sm:grid-cols-4">
            {ROLE_CHOICES.map(([slug, label]) => (
              <Checkbox
                key={slug}
                label={label}
                checked={roles.includes(slug)}
                onChange={(e) => setRoles((r) => (e.target.checked ? [...r, slug] : r.filter((x) => x !== slug)))}
              />
            ))}
          </div>
        </Field>

        {!isEdit && (
          <div className="sm:col-span-2">
            <Checkbox
              label="Email them their sign-in details"
              checked={form.send_welcome_email !== false}
              onChange={set('send_welcome_email')}
            />
          </div>
        )}
      </form>
    </Modal>
  );
}

export function StaffList() {
  const { can } = useAuth();
  const toast = useToast();
  const { data: lookups } = useFetch('/academics/lookups');
  const list = useList('/people/staff');
  const [editing, setEditing] = useState(null);

  const remove = async (row) => {
    try {
      await api.del(`/people/staff/${row.id}`);
      toast.success('Staff record deleted');
      list.refetch();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <>
      <PageHeader
        title="Staff & faculty"
        subtitle="Teaching and non-teaching staff, their departments and portal access."
        actions={can('staff.manage') && (
          <button type="button" className="btn-primary" onClick={() => setEditing({})}>
            <Plus /> Add staff
          </button>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput value={list.q} onChange={list.setQ} placeholder="Name, employee ID, designation…" className="w-full sm:w-72" />
          <Select value={list.filters.department_id || ''} onChange={(e) => list.setFilter('department_id', e.target.value)}
            options={opts(lookups && lookups.departments)} placeholder="All departments" className="w-auto" />
          <Select value={list.filters.staff_type || ''} onChange={(e) => list.setFilter('staff_type', e.target.value)}
            options={['faculty', 'admin', 'support', 'management'].map((v) => ({ value: v, label: v }))}
            placeholder="All types" className="w-auto" />
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">{list.total} people</span>
        </div>

        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : (
          <>
            <Table
              columns={[
                {
                  key: 'full_name',
                  header: 'Name',
                  render: (r) => (
                    <span className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-cyanstar-500/15 text-[11px] font-semibold text-cyanstar-600 dark:text-cyanstar-400">
                        {r.avatar_path
                          ? <img src={api.fileUrl(r.avatar_path)} alt="" className="h-full w-full object-cover" />
                          : initials(r.full_name)}
                      </span>
                      <span className="min-w-0">
                        <Link to={`/staff/${r.id}`} className="block truncate font-medium text-ink-900 hover:underline dark:text-white">
                          {r.full_name}
                        </Link>
                        <span className="block truncate text-xs text-ink-500">{r.email}</span>
                      </span>
                    </span>
                  ),
                },
                { key: 'employee_id', header: 'Employee ID', render: (r) => <span className="font-mono text-xs">{r.employee_id}</span> },
                { key: 'designation', header: 'Designation', render: (r) => r.designation || '—' },
                { key: 'department_name', header: 'Department', render: (r) => r.department_name || '—' },
                {
                  key: 'role_slugs',
                  header: 'Roles',
                  render: (r) => (
                    <span className="flex flex-wrap gap-1">
                      {String(r.role_slugs || '').split(',').filter(Boolean).map((s) => (
                        <Badge key={s} tone="blue">{s.replace(/_/g, ' ')}</Badge>
                      ))}
                    </span>
                  ),
                },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                ...(can('staff.manage') ? [{
                  key: '_a',
                  header: '',
                  className: 'text-right whitespace-nowrap',
                  render: (r) => (
                    <span className="flex justify-end gap-1.5">
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(r)}>Edit</button>
                      {can('staff.delete') && <ConfirmButton onConfirm={() => remove(r)} message="Delete?">Delete</ConfirmButton>}
                    </span>
                  ),
                }] : []),
              ]}
              rows={list.rows}
              loading={list.loading}
              empty={(
                <EmptyState
                  icon={UserCog}
                  title="No staff yet"
                  message="Add faculty so classes can be assigned to them."
                  action={can('staff.manage') && (
                    <button type="button" className="btn-primary" onClick={() => setEditing({})}>Add staff</button>
                  )}
                />
              )}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <StaffModal
        open={editing !== null}
        existing={editing}
        onClose={() => setEditing(null)}
        onDone={list.refetch}
        lookups={lookups || {}}
      />
    </>
  );
}

export function StaffDetail() {
  const { id } = useParams();
  const { data, loading, error, refetch } = useFetch(`/people/staff/${id}`);

  if (loading) return <Loading rows={8} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return null;

  return (
    <>
      <PageHeader
        breadcrumb={<Link to="/staff" className="link inline-flex items-center gap-1"><ChevronLeft className="h-3.5 w-3.5" />All staff</Link>}
        title={data.full_name}
        subtitle={`${data.employee_id}${data.designation ? ` · ${data.designation}` : ''}${data.department_name ? ` · ${data.department_name}` : ''}`}
        actions={<StatusBadge status={data.status} />}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-1">
          <dl className="space-y-3 text-sm">
            {[
              ['Email', data.email],
              ['Phone', data.phone],
              ['Staff type', data.staff_type],
              ['Employment', String(data.employment_type || '').replace('_', ' ')],
              ['Joined', data.join_date ? fmtDate(data.join_date) : null],
              ['Qualification', data.qualification],
              ['Specialisation', data.specialization],
              ['Basic salary', data.basic_salary ? fmtMoney(data.basic_salary) : null],
              ['Last sign-in', data.last_login_at ? fmtDate(data.last_login_at) : 'never'],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-ink-500">{k}</dt>
                <dd className="text-right">{v || <span className="text-ink-400">—</span>}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card title="Classes taught" className="lg:col-span-2" bodyClass="">
          <Table
            columns={[
              { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
              {
                key: 'title',
                header: 'Course',
                render: (r) => <Link to={`/classes/${r.id}`} className="font-medium hover:underline">{r.title}</Link>,
              },
              { key: 'term_name', header: 'Term' },
              { key: 'section_name', header: 'Section', render: (r) => r.section_name || '—' },
              { key: 'student_count', header: 'Students', className: 'tabular-nums' },
            ]}
            rows={data.teaching}
            empty={<EmptyState icon={GraduationCap} title="No classes assigned" />}
          />
        </Card>
      </div>
    </>
  );
}
