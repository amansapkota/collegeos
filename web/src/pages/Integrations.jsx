import { useEffect, useState } from 'react';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { pushState, enablePush, disablePush } from '../lib/push';
import {
  PageHeader, Card, Field, Input, Select, Checkbox, Badge, Spinner, Table, EmptyState, Loading, ErrorState, useToast, StatusBadge,
} from '../components/ui';
import { fmtDateTime, fmtNumber } from '../lib/format';

import {
  CreditCard, Mail,
} from 'lucide-react';

// A secret field never shows the stored value. It says whether one is saved;
// typing replaces it, leaving it empty keeps it.
function SecretInput({ saved, value, onChange, placeholder }) {
  return (
    <div className="relative">
      <Input
        type="password"
        autoComplete="new-password"
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={saved ? '•••••••• saved — type to replace' : placeholder}
      />
      {saved && !value && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"><Badge tone="green">saved</Badge></span>}
    </div>
  );
}

export function PushToggle() {
  const toast = useToast();
  const [state, setState] = useState('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => { pushState().then(setState).catch(() => setState('unsupported')); }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (state === 'on') {
        setState(await disablePush());
        toast.info('Notifications turned off on this device');
      } else {
        setState(await enablePush());
        await api.post('/push/test').catch(() => {});
        toast.success('Notifications are on for this device');
      }
    } catch (err) {
      toast.error(err.message);
      pushState().then(setState).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  if (state === 'unsupported') return <p className="text-sm text-ink-500">This browser does not support notifications.</p>;
  if (state === 'blocked') {
    return <p className="text-sm text-amber-700 dark:text-amber-400">Notifications are blocked for this site. Allow them in the browser’s site settings, then reload.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Badge tone={state === 'on' ? 'green' : 'gray'}>{state === 'on' ? 'On for this device' : 'Off'}</Badge>
      <button type="button" className={state === 'on' ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'} onClick={toggle} disabled={busy || state === 'loading'}>
        {busy && <Spinner className="h-3.5 w-3.5" />} {state === 'on' ? 'Turn off' : 'Turn on notifications'}
      </button>
    </div>
  );
}

export default function Integrations() {
  const { can } = useAuth();
  const toast = useToast();
  const settings = useFetch('/admin/settings');
  const smsLog = useFetch('/admin/settings/sms-log', { limit: 10 });
  const intents = useFetch(can('payments.view') ? '/pay/intents' : null, { limit: 10 });
  const aiUsage = useFetch('/admin/settings/ai-usage');
  const [v, setV] = useState({});
  const [secrets, setSecrets] = useState({});
  const [saving, setSaving] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testingSms, setTestingSms] = useState(false);
  const manage = can('settings.manage');

  useEffect(() => {
    if (!settings.data) return;
    const flat = {};
    for (const [group, entries] of Object.entries(settings.data)) {
      if (group !== '_secrets') Object.assign(flat, entries);
    }
    setV(flat);
  }, [settings.data]);

  const saved = (settings.data && settings.data._secrets) || {};
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        'payments.esewa.enabled': !!v['payments.esewa.enabled'],
        'payments.esewa.environment': v['payments.esewa.environment'] || 'test',
        'payments.esewa.product_code': v['payments.esewa.product_code'] || '',
        'payments.khalti.enabled': !!v['payments.khalti.enabled'],
        'payments.khalti.environment': v['payments.khalti.environment'] || 'test',
        'sms.enabled': !!v['sms.enabled'],
        'sms.provider': v['sms.provider'] || 'sparrow',
        'sms.sender_id': v['sms.sender_id'] || '',
        'sms.absence_alerts': !!v['sms.absence_alerts'],
        'ai.enabled': !!v['ai.enabled'],
        'ai.model': v['ai.model'] || 'claude-opus-5',
        'ai.effort': v['ai.effort'] || 'high',
        'ai.daily_limit': Number(v['ai.daily_limit'] ?? 40),
        'push.enabled': v['push.enabled'] !== false,
      };
      for (const [k, val] of Object.entries(secrets)) payload[k] = val;
      await api.put('/admin/settings', payload);
      setSecrets({});
      toast.success('Integration settings saved');
      settings.refetch();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const testSms = async () => {
    setTestingSms(true);
    try {
      const res = await api.post('/admin/settings/test-sms', { to: testPhone });
      toast.success(res.message);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTestingSms(false);
      smsLog.refetch();
    }
  };

  const verifyIntent = async (id) => {
    try {
      const res = await api.post(`/pay/intents/${id}/verify`);
      toast.info(res.status === 'completed' ? `Confirmed — receipt ${res.receipt_no || 'issued'}` : `Gateway status: ${res.status}`);
      intents.refetch();
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (settings.loading) return <Loading rows={8} />;
  if (settings.error) return <ErrorState error={settings.error} onRetry={settings.refetch} />;

  const esewaTest = (v['payments.esewa.environment'] || 'test') === 'test';

  return (
    <>
      <PageHeader
        title="Integrations"
        subtitle="Online payments, SMS, AI and notifications. Keys are stored on the server and never shown again after saving."
        actions={manage && (
          <button type="button" className="btn-primary" onClick={save} disabled={saving}>
            {saving && <Spinner className="h-4 w-4" />} Save changes
          </button>
        )}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Payments ------------------------------------------------------ */}
        <Card title="eSewa" subtitle="ePay v2 — students and parents pay invoices online">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Checkbox label="Accept payments through eSewa" checked={!!v['payments.esewa.enabled']} onChange={set('payments.esewa.enabled')} disabled={!manage} /></div>
            <Field label="Environment">
              <Select value={v['payments.esewa.environment'] || 'test'} onChange={set('payments.esewa.environment')} placeholder={undefined} disabled={!manage}
                options={[{ value: 'test', label: 'Test (sandbox)' }, { value: 'live', label: 'Live' }]} />
            </Field>
            <Field label="Merchant / product code" hint={esewaTest ? 'Leave empty to use eSewa’s public test merchant.' : 'Issued by eSewa when your merchant account is approved.'}>
              <Input value={v['payments.esewa.product_code'] || ''} onChange={set('payments.esewa.product_code')} placeholder={esewaTest ? 'EPAYTEST' : ''} disabled={!manage} />
            </Field>
            <Field label="Secret key" className="sm:col-span-2">
              <SecretInput saved={saved['secret.payments.esewa.secret_key']} value={secrets['secret.payments.esewa.secret_key']}
                onChange={(val) => setSecrets((s) => ({ ...s, 'secret.payments.esewa.secret_key': val }))}
                placeholder={esewaTest ? 'Optional in test mode' : 'Required for live payments'} />
            </Field>
            {v['payments.esewa.enabled'] && esewaTest && (
              <p className="rounded-lg border border-amber-400/50 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100 sm:col-span-2">
                Test mode marks invoices paid with sandbox money. Switch to Live before real students use it.
              </p>
            )}
          </div>
        </Card>

        <Card title="Khalti" subtitle="KPG-2 web checkout">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Checkbox label="Accept payments through Khalti" checked={!!v['payments.khalti.enabled']} onChange={set('payments.khalti.enabled')} disabled={!manage} /></div>
            <Field label="Environment">
              <Select value={v['payments.khalti.environment'] || 'test'} onChange={set('payments.khalti.environment')} placeholder={undefined} disabled={!manage}
                options={[{ value: 'test', label: 'Test (dev.khalti.com)' }, { value: 'live', label: 'Live' }]} />
            </Field>
            <Field label="Live secret key" hint="From the Khalti merchant dashboard (test and live keys differ).">
              <SecretInput saved={saved['secret.payments.khalti.secret_key']} value={secrets['secret.payments.khalti.secret_key']}
                onChange={(val) => setSecrets((s) => ({ ...s, 'secret.payments.khalti.secret_key': val }))} placeholder="Required" />
            </Field>
          </div>
        </Card>

        {/* SMS ---------------------------------------------------------- */}
        <Card title="SMS" subtitle="Notices, fee reminders, absence alerts and results by text message">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Checkbox label="Send SMS" checked={!!v['sms.enabled']} onChange={set('sms.enabled')} disabled={!manage} /></div>
            <Field label="Provider">
              <Select value={v['sms.provider'] || 'sparrow'} onChange={set('sms.provider')} placeholder={undefined} disabled={!manage}
                options={[{ value: 'sparrow', label: 'Sparrow SMS' }, { value: 'aakash', label: 'Aakash SMS' }]} />
            </Field>
            <Field label="Sender ID" hint="Sparrow only — the approved identity messages come from.">
              <Input value={v['sms.sender_id'] || ''} onChange={set('sms.sender_id')} disabled={!manage || v['sms.provider'] === 'aakash'} />
            </Field>
            <Field label="API token" className="sm:col-span-2">
              <SecretInput saved={saved['secret.sms.token']} value={secrets['secret.sms.token']}
                onChange={(val) => setSecrets((s) => ({ ...s, 'secret.sms.token': val }))} placeholder="From your SMS provider" />
            </Field>
            <div className="sm:col-span-2">
              <Checkbox label="Text guardians when a student is marked absent" checked={!!v['sms.absence_alerts']} onChange={set('sms.absence_alerts')} disabled={!manage} />
            </div>
            {manage && (
              <div className="flex gap-2 sm:col-span-2">
                <Input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="98XXXXXXXX" className="max-w-[12rem]" />
                <button type="button" className="btn-secondary" onClick={testSms} disabled={testingSms || !testPhone}>
                  {testingSms && <Spinner className="h-4 w-4" />} Send test SMS
                </button>
              </div>
            )}
          </div>
          <p className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wide text-ink-500">Recent messages</p>
          <div className="-mx-4 sm:-mx-5">
            <Table
              loading={smsLog.loading}
              rows={(smsLog.data && smsLog.data.data) || []}
              columns={[
                { key: 'created_at', header: 'When', render: (r) => <span className="text-xs">{fmtDateTime(r.created_at)}</span> },
                { key: 'to_phone', header: 'To', render: (r) => <span className="font-mono text-xs">{r.to_phone}</span> },
                { key: 'template', header: 'Type', render: (r) => <span className="text-xs">{(r.template || '').replace(/_/g, ' ')}</span> },
                { key: 'status', header: 'Status', render: (r) => <Badge tone={r.status === 'sent' ? 'green' : r.status === 'failed' ? 'red' : 'gray'}>{r.status}</Badge> },
                { key: 'error', header: '', render: (r) => <span className="block max-w-[12rem] truncate text-xs text-ink-500" title={r.error}>{r.error || ''}</span> },
              ]}
              empty={<EmptyState icon={Mail} title="No SMS sent yet" />}
            />
          </div>
        </Card>

        {/* AI ------------------------------------------------------------ */}
        <Card title="Astra AI" subtitle="Assistant, question generation, student insights and report summaries (Claude by Anthropic)">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Checkbox label="Turn on AI features" checked={!!v['ai.enabled']} onChange={set('ai.enabled')} disabled={!manage} /></div>
            <Field label="Anthropic API key" className="sm:col-span-2" hint="Create one at console.anthropic.com. Usage is billed to that account.">
              <SecretInput saved={saved['secret.ai.anthropic_api_key']} value={secrets['secret.ai.anthropic_api_key']}
                onChange={(val) => setSecrets((s) => ({ ...s, 'secret.ai.anthropic_api_key': val }))} placeholder="sk-ant-…" />
            </Field>
            <Field label="Model">
              <Select value={v['ai.model'] || 'claude-opus-5'} onChange={set('ai.model')} placeholder={undefined} disabled={!manage}
                options={[
                  { value: 'claude-opus-5', label: 'Claude Opus 5 (recommended)' },
                  { value: 'claude-sonnet-5', label: 'Claude Sonnet 5 (lower cost)' },
                  { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 (lowest cost)' },
                ]} />
            </Field>
            <Field label="Effort" hint="Lower is faster and cheaper; higher is more thorough.">
              <Select value={v['ai.effort'] || 'high'} onChange={set('ai.effort')} placeholder={undefined} disabled={!manage}
                options={['low', 'medium', 'high', 'xhigh'].map((e) => ({ value: e, label: e }))} />
            </Field>
            <Field label="Requests per person per day" hint="0 means no limit. Super administrators are never limited.">
              <Input type="number" min="0" value={v['ai.daily_limit'] ?? 40} onChange={set('ai.daily_limit')} disabled={!manage} />
            </Field>
          </div>
          {aiUsage.data && aiUsage.data.byFeature.length > 0 && (
            <>
              <p className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wide text-ink-500">Last 30 days</p>
              <ul className="space-y-1 text-sm">
                {aiUsage.data.byFeature.map((f) => (
                  <li key={f.feature} className="flex justify-between">
                    <span>{f.feature.replace(/_/g, ' ')}</span>
                    <span className="tabular-nums text-ink-500">{fmtNumber(f.requests)} requests · {fmtNumber(f.output_tokens)} output tokens</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        {/* Notifications ------------------------------------------------ */}
        <Card title="Browser notifications" subtitle="Instant alerts on phones and computers — no provider account needed">
          <div className="space-y-4">
            <Checkbox
              label="Send push notifications (everyone can turn them on from My account)"
              checked={v['push.enabled'] !== false}
              onChange={(e) => setV((s) => ({ ...s, 'push.enabled': e.target.checked }))}
              disabled={!manage}
            />
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">This device</p>
              <PushToggle />
            </div>
          </div>
        </Card>

        {can('payments.view') && (
          <Card title="Recent online payment attempts" bodyClass="" className="lg:col-span-2">
            <Table
              loading={intents.loading}
              rows={(intents.data && intents.data.data) || []}
              columns={[
                { key: 'created_at', header: 'Started', render: (r) => <span className="text-xs">{fmtDateTime(r.created_at)}</span> },
                { key: 'student_name', header: 'Student' },
                { key: 'invoice_no', header: 'Invoice', render: (r) => <span className="font-mono text-xs">{r.invoice_no}</span> },
                { key: 'gateway', header: 'Gateway', render: (r) => <Badge tone="cyan">{r.gateway}</Badge> },
                { key: 'amount', header: 'Amount', className: 'text-right tabular-nums', render: (r) => `NPR ${Number(r.amount).toLocaleString('en-IN')}` },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status === 'initiated' ? 'pending' : r.status} /> },
                { key: 'receipt_no', header: 'Receipt', render: (r) => <span className="font-mono text-xs">{r.receipt_no || '—'}</span> },
                {
                  key: '_a',
                  header: '',
                  className: 'text-right',
                  render: (r) => (r.status === 'initiated' && can('payments.manage')
                    ? <button type="button" className="btn-secondary btn-sm" onClick={() => verifyIntent(r.id)}>Check with gateway</button>
                    : null),
                },
              ]}
              empty={<EmptyState icon={CreditCard} title="No online payments yet" />}
            />
          </Card>
        )}
      </div>
    </>
  );
}
