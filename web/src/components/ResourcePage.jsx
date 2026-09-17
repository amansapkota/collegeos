import { useState } from 'react';
import { useList } from '../lib/hooks';
import api from '../lib/api';
import {
  PageHeader, Card, Table, Pagination, SearchInput, Modal, Field, Input, Textarea,
  Select, Checkbox, ErrorState, EmptyState, ConfirmButton, useToast, Spinner,
} from './ui';

import {
  Plus,
} from 'lucide-react';

// A complete list + create + edit + delete screen driven by a field schema.
// Every reference table in the product (departments, rooms, fee heads, leave
// types, categories, ...) is one of these, which is why they all behave the
// same way. Screens with real behaviour are written out by hand instead.
//
// fields: [{ name, label, type, options, required, hint, colSpan, when }]
//   type: text | textarea | number | select | date | time | datetime | checkbox | email
export default function ResourcePage({
  title,
  subtitle,
  endpoint,
  columns,
  fields = [],
  filters = [],
  initialFilters = {},
  canCreate = true,
  canEdit = true,
  canDelete = true,
  createLabel = 'Add',
  emptyTitle = 'Nothing here yet',
  emptyMessage,
  searchPlaceholder = 'Search…',
  onRowClick,
  transformSubmit,
  extraActions,
  modalSize = 'md',
}) {
  const list = useList(endpoint, initialFilters);
  const toast = useToast();

  const [editing, setEditing] = useState(null); // null = closed, {} = new
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);

  const openCreate = () => {
    const blank = {};
    for (const f of fields) if (f.default !== undefined) blank[f.name] = f.default;
    setForm(blank);
    setEditing({});
    setFormError(null);
  };

  const openEdit = (row) => {
    const values = {};
    for (const f of fields) {
      let v = row[f.name];
      if (v === null || v === undefined) v = '';
      // <input type="date"> refuses a full ISO timestamp.
      if (f.type === 'date' && v) v = String(v).slice(0, 10);
      if (f.type === 'datetime' && v) v = String(v).replace(' ', 'T').slice(0, 16);
      if (f.type === 'checkbox') v = !!row[f.name];
      values[f.name] = v;
    }
    setForm(values);
    setEditing(row);
    setFormError(null);
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      const payload = transformSubmit ? transformSubmit({ ...form }) : { ...form };
      if (editing && editing.id) await api.put(`${endpoint}/${editing.id}`, payload);
      else await api.post(endpoint, payload);

      toast.success(editing && editing.id ? `${title} updated` : `${title} added`);
      setEditing(null);
      list.refetch();
    } catch (err) {
      // The server sends a plain-language 4xx for anything the user can fix,
      // so showing it directly is more useful than a generic message.
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row) => {
    try {
      await api.del(`${endpoint}/${row.id}`);
      toast.success('Deleted');
      list.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const actionColumn = (canEdit || canDelete) ? [{
    key: '_actions',
    header: '',
    className: 'text-right w-px whitespace-nowrap',
    render: (row) => (
      <span className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
        {canEdit && (
          <button type="button" className="btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>
        )}
        {canDelete && (
          <ConfirmButton onConfirm={() => remove(row)} message="Delete?">Delete</ConfirmButton>
        )}
      </span>
    ),
  }] : [];

  const renderField = (f) => {
    if (f.when && !f.when(form)) return null;
    const value = form[f.name] ?? '';
    const set = (v) => setForm((s) => ({ ...s, [f.name]: v }));

    const control = (() => {
      switch (f.type) {
        case 'textarea':
          return <Textarea value={value} rows={f.rows || 3} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />;
        case 'select':
          return (
            <Select
              value={value}
              onChange={(e) => set(e.target.value)}
              options={typeof f.options === 'function' ? f.options(form) : f.options}
              placeholder={f.placeholder ?? `Choose ${f.label.toLowerCase()}…`}
            />
          );
        case 'checkbox':
          return <Checkbox label={f.checkboxLabel || f.label} checked={!!value} onChange={(e) => set(e.target.checked)} />;
        case 'number':
          return (
            <Input
              type="number"
              value={value}
              step={f.step || 'any'}
              min={f.min}
              max={f.max}
              onChange={(e) => set(e.target.value)}
              placeholder={f.placeholder}
            />
          );
        default:
          return (
            <Input
              type={f.type === 'text' ? 'text' : f.type}
              value={value}
              onChange={(e) => set(e.target.value)}
              placeholder={f.placeholder}
              required={f.required}
            />
          );
      }
    })();

    return (
      <Field
        key={f.name}
        label={f.type === 'checkbox' ? null : f.label}
        hint={f.hint}
        required={f.required}
        className={f.colSpan === 2 ? 'sm:col-span-2' : ''}
      >
        {control}
      </Field>
    );
  };

  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={(
          <>
            {extraActions}
            {canCreate && fields.length > 0 && (
              <button type="button" className="btn-primary" onClick={openCreate}>
                <Plus /> {createLabel}
              </button>
            )}
          </>
        )}
      />

      <Card bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <SearchInput
            value={list.q}
            onChange={list.setQ}
            placeholder={searchPlaceholder}
            className="w-full sm:w-64"
          />
          {filters.map((f) => (
            <Select
              key={f.name}
              value={list.filters[f.name] ?? ''}
              onChange={(e) => list.setFilter(f.name, e.target.value)}
              options={typeof f.options === 'function' ? f.options() : f.options}
              placeholder={f.placeholder || `All ${f.label.toLowerCase()}`}
              className="w-auto min-w-[9rem]"
            />
          ))}
          <div className="flex-1" />
          <span className="text-xs text-ink-500 tabular-nums">
            {list.loading ? <Spinner className="h-4 w-4" /> : `${list.total} record${list.total === 1 ? '' : 's'}`}
          </span>
        </div>

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.refetch} />
        ) : (
          <>
            <Table
              columns={[...columns, ...actionColumn]}
              rows={list.rows}
              loading={list.loading}
              onRowClick={onRowClick}
              empty={(
                <EmptyState
                  title={emptyTitle}
                  message={emptyMessage}
                  action={canCreate && fields.length > 0 && (
                    <button type="button" className="btn-primary" onClick={openCreate}>{createLabel}</button>
                  )}
                />
              )}
            />
            <Pagination page={list.page} limit={list.limit} total={list.total} onPage={list.setPage} />
          </>
        )}
      </Card>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        size={modalSize}
        title={editing && editing.id ? `Edit ${title.replace(/s$/, '').toLowerCase()}` : createLabel}
        footer={(
          <>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" form="resource-form" className="btn-primary" disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />} Save
            </button>
          </>
        )}
      >
        <form id="resource-form" onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {formError && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200 sm:col-span-2">
              {formError}
            </div>
          )}
          {fields.map(renderField)}
        </form>
      </Modal>
    </>
  );
}
