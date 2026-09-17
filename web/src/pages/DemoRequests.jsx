import { useState } from 'react';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import {
  PageHeader, Card, Table, Badge, Pagination, Select, Loading, ErrorState, EmptyState, useToast,
} from '../components/ui';
import { fmtDateTime } from '../lib/format';

import {
  Inbox, Mail, Phone, Building2,
} from 'lucide-react';

const STATUS_TONE = { new: 'blue', contacted: 'amber', closed: 'green' };

// Leads from the public product page. Platform operator only: these are Astra
// Cloud's own enquiries, not anything belonging to a college.
export default function DemoRequests() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, loading, error, refetch } = useFetch('/admin/demo-requests', { page, status: status || undefined }, [page, status]);

  const setRowStatus = async (row, next) => {
    try {
      await api.patch(`/admin/demo-requests/${row.id}`, { status: next });
      toast.success(`Marked as ${next}`);
      refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader
        title="Demo requests"
        icon={Inbox}
        subtitle={data ? `${data.total} request(s) · ${data.newCount} new` : 'Enquiries from the public product page'}
        actions={(
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'new', label: 'New' },
              { value: 'contacted', label: 'Contacted' },
              { value: 'closed', label: 'Closed' },
            ]}
          />
        )}
      />

      {loading && <Loading rows={6} />}
      {error && <ErrorState error={error} onRetry={refetch} />}

      {data && !loading && (
        <Card bodyClass="">
          <Table
            rows={data.data}
            empty={<EmptyState icon={Inbox} title="No demo requests yet" message="Requests from the product page will appear here." />}
            columns={[
              {
                key: 'full_name',
                header: 'Who',
                render: (r) => (
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink-900 dark:text-white">{r.full_name}</p>
                    {r.role_title && <p className="truncate text-xs text-ink-500">{r.role_title}</p>}
                  </div>
                ),
              },
              {
                key: 'institution',
                header: 'Institution',
                render: (r) => (
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate"><Building2 className="h-3.5 w-3.5 shrink-0 text-ink-400" />{r.institution}</p>
                    {r.student_count && <p className="text-xs text-ink-500">{r.student_count} students</p>}
                  </div>
                ),
              },
              {
                key: 'email',
                header: 'Contact',
                render: (r) => (
                  <div className="min-w-0 text-xs">
                    <a className="link flex items-center gap-1.5 truncate" href={`mailto:${r.email}`}><Mail className="h-3.5 w-3.5 shrink-0" />{r.email}</a>
                    {r.phone && <a className="mt-0.5 flex items-center gap-1.5 text-ink-500" href={`tel:${r.phone}`}><Phone className="h-3.5 w-3.5 shrink-0" />{r.phone}</a>}
                  </div>
                ),
              },
              {
                key: 'message',
                header: 'Message',
                render: (r) => (r.message
                  ? <p className="max-w-xs whitespace-pre-wrap text-xs text-ink-600 dark:text-ink-300">{r.message}</p>
                  : <span className="text-ink-400">—</span>),
              },
              { key: 'created_at', header: 'Received', render: (r) => <span className="whitespace-nowrap text-xs text-ink-500">{fmtDateTime(r.created_at)}</span> },
              {
                key: 'status',
                header: 'Status',
                render: (r) => (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={STATUS_TONE[r.status]} dot>{r.status}</Badge>
                    {r.status !== 'contacted' && <button type="button" className="btn-secondary btn-sm" onClick={() => setRowStatus(r, 'contacted')}>Contacted</button>}
                    {r.status !== 'closed' && <button type="button" className="btn-secondary btn-sm" onClick={() => setRowStatus(r, 'closed')}>Close</button>}
                  </div>
                ),
              },
            ]}
          />
          <Pagination page={data.page} limit={data.limit} total={data.total} onPage={setPage} />
        </Card>
      )}
    </>
  );
}
