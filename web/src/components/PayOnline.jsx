import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import api from '../lib/api';
import { useFetch } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { fmtMoney } from '../lib/format';
import {
  Modal, Field, Input, Spinner, useToast,
} from './ui';
import { Info, Settings } from 'lucide-react';

// eSewa only accepts a real browser form POST, so a hidden form is built and
// submitted. The fields come straight from the server, signature included.
function postToGateway(action, fields) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action;
  form.style.display = 'none';
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

const GATEWAYS = [
  { key: 'esewa', name: 'eSewa', tone: 'from-[#60BB46] to-[#3f8f2c]', letter: 'e' },
  { key: 'khalti', name: 'Khalti', tone: 'from-[#5C2D91] to-[#3d1d63]', letter: 'K' },
];

export function PayOnlineButton({ invoice, className = 'btn-primary', compact = false }) {
  const { data: cfg } = useFetch('/pay/config');
  const [open, setOpen] = useState(false);
  const available = cfg && (cfg.esewa || cfg.khalti);

  // Nothing to pay: no button is the right answer.
  if (!invoice || Number(invoice.balance) <= 0 || ['paid', 'cancelled', 'draft'].includes(invoice.status)) {
    return null;
  }
  // Something IS owed but online payment is switched off. Rendering nothing
  // here is what made the screen look broken - there was money due and no
  // way to act on it and no reason given - so say what is going on instead.
  if (cfg && !available) return <PaymentUnavailable compact={compact} />;
  if (!cfg) return null; // still loading

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>Pay online</button>
      <PayOnlineModal open={open} onClose={() => setOpen(false)} invoice={invoice} cfg={cfg} />
    </>
  );
}

// Shown wherever a payment could have been started but the college has not
// switched a gateway on yet. Students get told how to pay instead; staff who
// can change it get a link to the screen that changes it.
export function PaymentUnavailable({ compact = false }) {
  const { branding, can } = useAuth();
  const office = [branding && branding.phone, branding && branding.email].filter(Boolean).join(' · ');

  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-ink-500">
        <Info className="h-3.5 w-3.5" /> Pay at the office
      </span>
    );
  }

  return (
    <div className="rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100">
      <p className="flex items-start gap-2">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <strong>Online payment is not switched on yet.</strong>{' '}
          Please pay at the college office{office ? <> or contact <span className="whitespace-nowrap">{office}</span></> : ''}.
        </span>
      </p>
      {can('settings.manage') && (
        <Link to="/settings/integrations" className="btn-secondary btn-sm mt-3">
          <Settings /> Set up eSewa or Khalti
        </Link>
      )}
    </div>
  );
}

function PayOnlineModal({ open, onClose, invoice, cfg }) {
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(null);

  useEffect(() => { if (open) setAmount(String(Number(invoice.balance))); }, [open, invoice.balance]);

  const pay = async (gateway) => {
    setBusy(gateway);
    try {
      const res = await api.post('/pay/initiate', { invoice_id: invoice.id, gateway, amount: Number(amount) });
      if (res.method === 'form') postToGateway(res.action, res.fields);
      else window.location.href = res.url;
    } catch (err) {
      toast.error(err.message);
      setBusy(null);
    }
  };

  const testMode = (cfg.esewa && cfg.esewaEnvironment === 'test') || (cfg.khalti && cfg.khaltiEnvironment === 'test');

  return (
    <Modal open={open} onClose={onClose} title={`Pay invoice ${invoice.invoice_no}`}>
      <div className="space-y-4">
        <div className="rounded-lg bg-ink-50 px-4 py-3 text-sm dark:bg-ink-850">
          Outstanding balance: <strong className="tabular-nums">{fmtMoney(invoice.balance)}</strong>
        </div>
        <Field label="Amount to pay (NPR)" hint="You can pay part of the balance now and the rest later.">
          <Input type="number" min="10" max={invoice.balance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {GATEWAYS.filter((g) => cfg[g.key]).map((g) => (
            <button
              key={g.key}
              type="button"
              disabled={!!busy || !(Number(amount) >= 10)}
              onClick={() => pay(g.key)}
              className={`flex items-center justify-center gap-3 rounded-xl bg-gradient-to-br ${g.tone} px-4 py-4 font-semibold text-white shadow-card transition hover:brightness-110 disabled:opacity-60`}
            >
              {busy === g.key ? <Spinner className="h-5 w-5" /> : <span className="grid h-7 w-7 place-items-center rounded-full bg-white/20 text-sm">{g.letter}</span>}
              Pay with {g.name}
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-500">
          You will be taken to the payment provider to confirm, then returned here. The payment is recorded only after the
          provider confirms it with us directly.
        </p>
        {testMode && (
          <p className="rounded-lg border border-amber-400/50 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            Test mode: no real money moves. Use the provider&apos;s test account to complete the flow.
          </p>
        )}
      </div>
    </Modal>
  );
}

// Reads ?payment=... after a gateway sends the browser back, shows the
// outcome once, and removes the parameter so a refresh does not repeat it.
export function usePaymentOutcome(onSettled) {
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const outcome = params.get('payment');

  useEffect(() => {
    if (!outcome) return;
    const messages = {
      success: ['success', 'Payment received. Thank you!'],
      pending: ['info', 'Your payment is being confirmed. It will appear here shortly.'],
      cancelled: ['info', 'The payment was cancelled. Nothing was charged.'],
      invalid: ['error', 'We could not verify that payment response. If money was deducted, contact the accounts office.'],
    };
    const [tone, text] = messages[outcome] || messages.pending;
    toast[tone](text);
    const next = new URLSearchParams(params);
    next.delete('payment');
    setParams(next, { replace: true });
    if (onSettled) onSettled(outcome);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome]);
}
