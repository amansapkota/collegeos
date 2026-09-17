import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useWard } from '../context/WardContext';
import { useFetch } from '../lib/hooks';
import Qr from './Qr';
import { Card, Badge, Spinner } from './ui';
import { fmtDate, fmtDateTime } from '../lib/format';

import {
  IdCard, Printer, ScanLine, Maximize2, X,
} from 'lucide-react';

// A student's own card, in their portal. Showing the code on the phone screen
// works at a check-in point exactly like the printed card does, which matters
// on the day someone leaves the plastic one at home.
export default function MyIdCard() {
  const { user, hasRole } = useAuth();
  const { wardQuery, wardId } = useWard();
  const relevant = hasRole('student') || hasRole('guardian');
  const { data, loading } = useFetch(relevant ? '/cards/mine' : null, wardQuery, [wardId]);
  const [big, setBig] = useState(false);

  if (!relevant) return null;
  if (loading) {
    return <Card title="My ID card" icon={IdCard} className="mb-4"><Spinner /></Card>;
  }
  if (!data) return null;

  if (!data.card) {
    return (
      <Card title="ID card" icon={IdCard} className="mb-4">
        <p className="text-sm text-ink-600 dark:text-ink-300">
          No card has been issued yet. The college office issues these — ask them if you need one.
        </p>
      </Card>
    );
  }

  const c = data.card;

  return (
    <>
      <Card
        title={hasRole('guardian') ? 'Student ID card' : 'My ID card'}
        icon={IdCard}
        className="mb-4"
        subtitle="Show this code at a check-in point to be marked present"
        actions={(
          <a className="btn-secondary btn-sm" href={`/api/files/doc/idcard/${c.id}.pdf`} target="_blank" rel="noreferrer">
            <Printer /> Print
          </a>
        )}
      >
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          <button
            type="button"
            onClick={() => setBig(true)}
            className="group relative shrink-0 rounded-2xl border border-ink-200 p-2.5 transition hover:-translate-y-0.5 hover:shadow-card dark:border-white/10"
            title="Show the code full screen"
          >
            <Qr code={c.qr} size={148} />
            <span className="absolute bottom-3 right-3 grid h-7 w-7 place-items-center rounded-lg bg-ink-900/80 text-white opacity-0 transition group-hover:opacity-100">
              <Maximize2 className="h-3.5 w-3.5" />
            </span>
          </button>

          <div className="min-w-0 flex-1 text-center sm:text-left">
            <p className="font-semibold text-ink-900 dark:text-white">{user.fullName}</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3 sm:justify-start sm:gap-6">
                <dt className="text-ink-500">Card serial</dt>
                <dd className="font-mono text-xs">{c.serial}</dd>
              </div>
              <div className="flex justify-between gap-3 sm:justify-start sm:gap-6">
                <dt className="text-ink-500">Status</dt>
                <dd><Badge tone={c.status === 'active' ? 'green' : 'amber'} dot>{c.status}</Badge></dd>
              </div>
              <div className="flex justify-between gap-3 sm:justify-start sm:gap-6">
                <dt className="text-ink-500">Valid</dt>
                <dd>{c.valid_until ? `until ${fmtDate(c.valid_until)}` : 'while enrolled'}</dd>
              </div>
              {c.last_used_at && (
                <div className="flex justify-between gap-3 sm:justify-start sm:gap-6">
                  <dt className="text-ink-500">Last check-in</dt>
                  <dd className="text-xs text-ink-500">{fmtDateTime(c.last_used_at)}</dd>
                </div>
              )}
            </dl>
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-ink-50 px-3 py-2 text-left text-[11px] leading-relaxed text-ink-500 dark:bg-white/[0.04]">
              <ScanLine className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Lost your card? Tell the office — they can issue a new one, and the old code stops working straight away.
            </p>
          </div>
        </div>
      </Card>

      {big && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-white p-6 animate-fade-in dark:bg-ink-950">
          <button
            type="button"
            className="absolute right-4 top-4 btn-icon"
            onClick={() => setBig(false)}
            aria-label="Close"
          >
            <X />
          </button>
          <div className="text-center">
            <Qr code={c.qr} size={Math.min(360, typeof window !== 'undefined' ? window.innerWidth - 80 : 320)} />
            <p className="mt-4 font-semibold text-ink-900 dark:text-white">{user.fullName}</p>
            <p className="font-mono text-xs text-ink-500">{c.serial}</p>
          </div>
        </div>
      )}
    </>
  );
}
