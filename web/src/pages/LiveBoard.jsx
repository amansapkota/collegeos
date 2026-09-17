import { useEffect, useRef, useState } from 'react';
import api from '../lib/api';
import {
  PageHeader, Card, Stat, EmptyState, ErrorState, Badge,
} from '../components/ui';
import { initials } from '../lib/format';

import {
  Activity, Users, UserCheck, LogIn, LogOut, TriangleAlert, ClipboardCheck, Building2, Pause, Play,
} from 'lucide-react';

const RESULT = {
  present: { label: 'present', tone: 'green', icon: ClipboardCheck },
  late: { label: 'late', tone: 'amber', icon: ClipboardCheck },
  checked_in: { label: 'checked in', tone: 'green', icon: LogIn },
  checked_out: { label: 'checked out', tone: 'blue', icon: LogOut },
  duplicate: { label: 'already in', tone: 'gray', icon: ClipboardCheck },
  no_session: { label: 'no class', tone: 'gray', icon: TriangleAlert },
  not_enrolled: { label: 'not enrolled', tone: 'red', icon: TriangleAlert },
  unknown_card: { label: 'unknown card', tone: 'red', icon: TriangleAlert },
  inactive_card: { label: 'inactive card', tone: 'red', icon: TriangleAlert },
};

const time = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// Today's check-ins as they land. Polling, not sockets: one small query every
// few seconds costs this box almost nothing and survives a dropped connection
// without any reconnect logic.
export default function LiveBoard() {
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState(null);
  const [error, setError] = useState(null);
  const [live, setLive] = useState(true);
  const [flash, setFlash] = useState([]);
  const lastId = useRef(0);

  useEffect(() => {
    let alive = true;
    let timer = 0;

    const poll = async () => {
      try {
        const res = await api.get('/cards/live', lastId.current ? { since: lastId.current } : undefined);
        if (!alive) return;
        setError(null);
        setTotals(res.totals);
        if (res.data.length) {
          // Only rows newer than the last one seen come back, so they are
          // prepended and briefly highlighted rather than redrawing the list.
          lastId.current = Math.max(lastId.current, res.lastId || 0);
          setRows((prev) => [...res.data, ...prev].slice(0, 60));
          setFlash(res.data.map((r) => r.id));
          setTimeout(() => { if (alive) setFlash([]); }, 1600);
        }
      } catch (err) {
        if (alive) setError(err);
      } finally {
        if (alive && live) timer = setTimeout(poll, 5000);
      }
    };

    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [live]);

  return (
    <>
      <PageHeader
        title="Live check-in board"
        icon={Activity}
        subtitle="Every card tap across the college today, as it happens"
        actions={(
          <button type="button" className="btn-secondary btn-sm" onClick={() => setLive((v) => !v)}>
            {live ? <><Pause /> Pause</> : <><Play /> Resume</>}
          </button>
        )}
      />

      {error && <ErrorState error={error} onRetry={() => setLive(true)} />}

      <div className="stagger mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Students marked today" value={totals ? totals.studentsMarked : 0} icon={Users} tone="brand" />
        <Stat label="Staff on site now" value={totals ? totals.staffOnSite : 0} icon={UserCheck} tone="good" />
        <Stat label="Staff arrivals" value={totals ? totals.staffIn : 0} icon={LogIn} />
        <Stat label="Refused taps" value={totals ? totals.refused : 0} icon={TriangleAlert} tone={totals && totals.refused > 0 ? 'warn' : 'default'} />
      </div>

      <Card
        title="Recent taps"
        icon={Activity}
        bodyClass=""
        subtitle={live ? 'Updating every few seconds' : 'Paused'}
        actions={(
          <span className={`flex items-center gap-2 text-xs ${live ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink-400'}`}>
            <span className="relative flex h-2 w-2">
              {live && <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 animate-pulse-ring" />}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${live ? 'bg-emerald-500' : 'bg-ink-400'}`} />
            </span>
            {live ? 'Live' : 'Paused'}
          </span>
        )}
      >
        {rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Activity}
              title="No check-ins yet today"
              message="Taps at any door device or from a teacher's phone will appear here within seconds."
            />
          </div>
        ) : (
          <ul className="divide-y divide-ink-100 dark:divide-white/[0.06]">
            {rows.map((r) => {
              const meta = RESULT[r.result] || { label: r.result, tone: 'gray', icon: Activity };
              const Icon = meta.icon;
              return (
                <li
                  key={r.id}
                  className={`flex items-center gap-3 px-4 py-3 transition-colors duration-700 sm:px-5 ${
                    flash.includes(r.id) ? 'bg-brand-50 dark:bg-brand-500/10' : ''
                  }`}
                >
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                    r.who === 'staff'
                      ? 'bg-ai-500/10 text-ai-600 dark:text-ai-400'
                      : 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300'
                  }`}
                  >
                    {r.name ? initials(r.name) : '??'}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink-900 dark:text-white">
                      {r.name || 'Unrecognised card'}
                      {r.who === 'staff' && <span className="ml-2 text-[11px] font-normal text-ink-400">staff</span>}
                    </p>
                    <p className="truncate text-xs text-ink-500">
                      {[r.ref, r.course_code, r.room_name || r.device_name, r.source === 'teacher' ? 'scanned by teacher' : null]
                        .filter(Boolean).join(' · ')}
                    </p>
                  </div>

                  <Badge tone={meta.tone} dot>
                    <Icon className="h-3 w-3" /> {meta.label}
                  </Badge>
                  <span className="w-16 shrink-0 text-right text-xs tabular text-ink-400">{time(r.created_at)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <p className="mt-4 flex items-center gap-2 text-xs text-ink-500">
        <Building2 className="h-3.5 w-3.5" />
        Students are marked against the class timetabled at that moment; staff taps clock them in and out for the day.
      </p>
    </>
  );
}
