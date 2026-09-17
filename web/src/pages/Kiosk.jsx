import { useCallback, useEffect, useRef, useState } from 'react';
import CardScanner from '../components/CardScanner';
import { Spinner } from '../components/ui';

import {
  CircleCheck, CircleAlert, Clock, DoorOpen, Wifi, WifiOff, LogOut, ScanLine,
} from 'lucide-react';

// The screen that sits at a classroom door. It has no user session: the device
// authenticates with its own token, which an administrator pastes in once and
// which lives only in this browser's storage.
const TOKEN_KEY = 'aco.device_token';

const OUTCOME = {
  present: { tone: 'good', icon: CircleCheck, title: 'Marked present' },
  late: { tone: 'warn', icon: Clock, title: 'Marked late' },
  duplicate: { tone: 'info', icon: CircleCheck, title: 'Already checked in' },
  no_session: { tone: 'bad', icon: CircleAlert, title: 'No class right now' },
  not_enrolled: { tone: 'bad', icon: CircleAlert, title: 'Not on this class list' },
  unknown_card: { tone: 'bad', icon: CircleAlert, title: 'Card not recognised' },
  inactive_card: { tone: 'bad', icon: CircleAlert, title: 'Card not usable' },
};
const TONES = {
  good: 'from-emerald-500 to-emerald-700',
  warn: 'from-amber-500 to-amber-700',
  info: 'from-brand-500 to-brand-700',
  bad: 'from-red-500 to-red-700',
};

function Clock24() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="text-right">
      <p className="text-3xl font-semibold tabular-nums text-white sm:text-4xl">
        {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
      </p>
      <p className="text-xs text-white/60">
        {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
      </p>
    </div>
  );
}

export default function Kiosk() {
  const [token, setToken] = useState(() => {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  });
  const [tokenInput, setTokenInput] = useState('');
  const [hello, setHello] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [recent, setRecent] = useState([]);
  const timerRef = useRef(null);

  const call = useCallback(async (path, options = {}) => {
    const res = await fetch(`/api/kiosk${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', 'X-Device-Token': token, ...(options.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }, [token]);

  useEffect(() => {
    if (!token) { setHello(null); return undefined; }
    let alive = true;
    const ping = () => call('/hello')
      .then((d) => { if (alive) { setHello(d); setError(null); } })
      .catch((err) => { if (alive) { setError(err.message); setHello(null); } });
    ping();
    // Keeps "last seen" fresh in the admin screen and shows when the network drops.
    const t = setInterval(ping, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [token, call]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const onCode = async (code) => {
    setBusy(true);
    try {
      const out = await call('/checkin', { method: 'POST', body: JSON.stringify({ code }) });
      setResult(out);
      if (out.ok && out.result !== 'duplicate' && out.student) {
        setRecent((r) => [{ ...out.student, at: new Date(), status: out.result }, ...r].slice(0, 6));
        setHello((h) => (h ? { ...h, checkedInToday: h.checkedInToday + 1 } : h));
      }
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setResult(null), out.ok ? 3500 : 5000);
    } catch (err) {
      setResult({ ok: false, result: 'error', message: err.message });
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setResult(null), 5000);
    } finally {
      setBusy(false);
    }
  };

  // --- Not set up yet -------------------------------------------------------
  if (!token) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink-950 px-5 text-white">
        <div className="w-full max-w-sm">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-600">
            <ScanLine className="h-7 w-7" />
          </span>
          <h1 className="mt-5 text-center text-2xl font-semibold">Set up this check-in point</h1>
          <p className="mt-2 text-center text-sm text-white/60">
            Paste the device token from Settings → Check-in devices. It is stored only on this device.
          </p>
          <form
            className="mt-6 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const v = tokenInput.trim();
              if (!v) return;
              try { localStorage.setItem(TOKEN_KEY, v); } catch (err) { /* private mode */ }
              setToken(v);
            }}
          >
            <input
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              className="input h-12 font-mono text-sm"
              placeholder="acd_…"
              aria-label="Device token"
              autoFocus
            />
            <button type="submit" className="btn-primary h-12 w-full">Connect this device</button>
          </form>
          {error && <p className="mt-3 text-center text-sm text-red-300">{error}</p>}
        </div>
      </div>
    );
  }

  const outcome = result && (OUTCOME[result.result] || { tone: 'bad', icon: CircleAlert, title: 'Could not check in' });

  return (
    <div className="flex min-h-screen flex-col bg-ink-950 text-white">
      <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-8">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium">
            {hello ? <Wifi className="h-4 w-4 text-emerald-400" /> : <WifiOff className="h-4 w-4 text-red-400" />}
            {hello ? hello.device.name : 'Connecting…'}
          </p>
          {hello && hello.room && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-white/60">
              <DoorOpen className="h-3.5 w-3.5" /> {hello.room}
            </p>
          )}
          {hello && (
            <p className="mt-2 text-xs text-white/50">{hello.checkedInToday} checked in today</p>
          )}
        </div>
        <Clock24 />
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
        <div className="w-full max-w-lg">
          {result ? (
            <div className={`animate-pop-in rounded-3xl bg-gradient-to-br ${TONES[outcome.tone]} p-8 text-center shadow-pop`}>
              <outcome.icon className="mx-auto h-16 w-16" strokeWidth={1.6} />
              <p className="mt-4 text-2xl font-semibold">{outcome.title}</p>
              {result.student && (
                <>
                  <p className="mt-3 text-3xl font-bold tracking-tight">{result.student.name}</p>
                  <p className="mt-1 text-sm text-white/80">
                    {result.student.admission_no}
                    {result.student.program ? ` · ${result.student.program}` : ''}
                  </p>
                </>
              )}
              {result.session && (
                <p className="mt-4 inline-block rounded-full bg-white/15 px-4 py-1.5 text-sm">
                  {result.session.course_code} · {result.session.period}
                  {result.session.room ? ` · ${result.session.room}` : ''}
                </p>
              )}
              <p className="mt-4 text-sm text-white/85">{result.message}</p>
            </div>
          ) : (
            <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur">
              <div className="[&_.input]:bg-white/10 [&_.input]:text-white [&_label]:border-white/20 [&_label]:text-white">
                <CardScanner onCode={onCode} busy={busy} />
              </div>
              {busy && (
                <p className="mt-4 flex items-center justify-center gap-2 text-sm text-white/70">
                  <Spinner className="h-4 w-4" /> Checking…
                </p>
              )}
              {error && <p className="mt-4 text-center text-sm text-red-300">{error}</p>}
            </div>
          )}

          {recent.length > 0 && !result && (
            <div className="mt-6">
              <p className="mb-2 text-xs uppercase tracking-wider text-white/40">Just now</p>
              <ul className="stagger space-y-1.5">
                {recent.map((r, i) => (
                  <li key={`${r.admission_no}-${i}`} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-3 py-2 text-sm">
                    <span className="truncate">{r.name}</span>
                    <span className={`shrink-0 text-xs ${r.status === 'late' ? 'text-amber-300' : 'text-emerald-300'}`}>
                      {r.status} · {r.at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </main>

      <footer className="flex items-center justify-between px-5 pb-5 text-[11px] text-white/35 sm:px-8">
        <span>Astra College OS · check-in point</span>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-white/10 hover:text-white/70"
          onClick={() => {
            try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
            setToken('');
            setHello(null);
          }}
        >
          <LogOut className="h-3.5 w-3.5" /> Disconnect
        </button>
      </footer>
    </div>
  );
}
