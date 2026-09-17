import { useState, useEffect, useMemo, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useFetch, useLocalState } from '../lib/hooks';
import { visibleNav, flatNav } from '../lib/nav';
import { initials, fmtRelative } from '../lib/format';
import api from '../lib/api';
import { Spinner } from './ui';
import { useWard } from '../context/WardContext';

function Logo({ branding, compact }) {
  const [broken, setBroken] = useState(false);
  const name = (branding && branding.name) || 'Astra College';

  if (branding && branding.logoUrl && !broken) {
    return (
      <img
        src={branding.logoUrl}
        alt={name}
        onError={() => setBroken(true)}
        className={compact ? 'h-7 w-auto' : 'h-8 w-auto max-w-[170px] object-contain object-left'}
      />
    );
  }
  // The mark is hosted off-site; if it cannot be reached the wordmark still
  // identifies the institution rather than leaving a broken image.
  return (
    <span className="flex items-center gap-2">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-800 text-sm font-bold text-white">
        {initials(name)}
      </span>
      {!compact && <span className="truncate text-sm font-semibold text-white">{name}</span>}
    </span>
  );
}

function WardSwitcher() {
  const { wards, wardId, setWardId } = useWard();
  if (!wards || wards.length === 0) return null;
  if (wards.length === 1) {
    return <span className="hidden truncate text-xs text-ink-500 sm:inline">Viewing {wards[0].full_name}</span>;
  }
  return (
    <label className="flex items-center gap-2 text-xs text-ink-500">
      <span className="hidden sm:inline">Viewing</span>
      <select
        value={wardId || ''}
        onChange={(e) => setWardId(Number(e.target.value))}
        className="input w-auto py-1.5 text-sm"
        aria-label="Choose which child to view"
      >
        {wards.map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
      </select>
    </label>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useLocalState('aco.theme', 'dark');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  return (
    <button
      type="button"
      className="btn-ghost btn-sm"
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      title={theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
      aria-label="Toggle colour theme"
    >
      {theme === 'dark' ? '☀' : '☾'}
    </button>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const { data, refetch } = useFetch('/comms/notifications', { limit: 12 });
  const ref = useRef(null);

  // Cheap polling: one small query a minute is well within budget on this box
  // and avoids running a websocket for something this low-stakes.
  useEffect(() => {
    const id = setInterval(refetch, 60000);
    return () => clearInterval(id);
  }, [refetch]);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const unread = (data && data.unread) || 0;
  const items = (data && data.data) || [];
  const navigate = useNavigate();

  const markAll = async () => {
    await api.post('/comms/notifications/read', { all: true }).catch(() => {});
    refetch();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="btn-ghost btn-sm relative"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
      >
        🔔
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-ink-200 bg-white shadow-pop animate-fade-in dark:border-ink-800 dark:bg-ink-900">
          <div className="flex items-center justify-between border-b border-ink-200 px-3 py-2 dark:border-ink-800">
            <span className="text-xs font-semibold text-ink-700 dark:text-ink-200">Notifications</span>
            {unread > 0 && (
              <button type="button" className="text-xs link" onClick={markAll}>Mark all read</button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 && (
              <p className="px-3 py-6 text-center text-xs text-ink-500">Nothing new.</p>
            )}
            {items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (n.link) navigate(n.link);
                }}
                className={`flex w-full flex-col gap-0.5 border-b border-ink-100 px-3 py-2.5 text-left last:border-0 hover:bg-ink-50 dark:border-ink-800/60 dark:hover:bg-ink-850 ${n.is_read ? '' : 'bg-brand-50/60 dark:bg-brand-950/30'}`}
              >
                <span className="text-[13px] font-medium text-ink-800 dark:text-ink-100">{n.title}</span>
                {n.body && <span className="line-clamp-2 text-xs text-ink-500">{n.body}</span>}
                <span className="text-[11px] text-ink-400">{fmtRelative(n.created_at)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CommandPalette({ open, onClose }) {
  const access = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const items = useMemo(() => flatNav(access), [access]);

  const matches = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return items.slice(0, 10);
    return items.filter((i) => i.label.toLowerCase().includes(term)
      || i.section.toLowerCase().includes(term)).slice(0, 12);
  }, [q, items]);

  useEffect(() => { if (open) setQ(''); }, [open]);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-ink-950/60 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop animate-fade-in dark:border-ink-800 dark:bg-ink-900">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches[0]) { navigate(matches[0].to); onClose(); }
            if (e.key === 'Escape') onClose();
          }}
          placeholder="Jump to…"
          className="w-full border-0 bg-transparent px-4 py-3.5 text-sm outline-none placeholder:text-ink-400 dark:text-white"
        />
        <div className="max-h-80 overflow-y-auto border-t border-ink-200 dark:border-ink-800">
          {matches.length === 0 && <p className="px-4 py-6 text-center text-xs text-ink-500">No matching screen.</p>}
          {matches.map((m) => (
            <button
              key={m.to}
              type="button"
              onClick={() => { navigate(m.to); onClose(); }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-ink-50 dark:hover:bg-ink-850"
            >
              <span aria-hidden className="w-5 text-center opacity-70">{m.icon}</span>
              <span className="flex-1 text-sm text-ink-800 dark:text-ink-100">{m.label}</span>
              <span className="text-[11px] text-ink-400">{m.section}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Sidebar({ open, onClose }) {
  const access = useAuth();
  const { branding, user, signOut } = access;
  const groups = useMemo(() => visibleNav(access), [access]);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 bg-ink-950/60 backdrop-blur-sm lg:hidden" onClick={onClose} aria-hidden />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col bg-gradient-to-b from-[#123C96] via-[#082459] to-[#010817] transition-transform duration-200 lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4">
          <Logo branding={branding} />
          <button type="button" className="text-white/70 hover:text-white lg:hidden" onClick={onClose} aria-label="Close menu">
            &times;
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          {groups.map((group) => (
            <div key={group.section} className="mb-4">
              <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/40">
                {group.section}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onClose}
                      className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition ${
                        isActive
                          ? 'bg-white/15 font-medium text-white'
                          : 'text-white/70 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span aria-hidden className="w-4 shrink-0 text-center text-[13px] opacity-90">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-white/10 p-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-white/15 text-[11px] font-semibold text-white">
              {user && user.avatar
                ? <img src={api.fileUrl(user.avatar)} alt="" className="h-full w-full object-cover" />
                : initials(user && user.fullName)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-white">{user && user.fullName}</p>
              <p className="truncate text-[11px] text-white/50">
                {(user && user.roles || []).map((r) => r.replace(/_/g, ' ')).join(', ')}
              </p>
            </div>
            <button
              type="button"
              onClick={signOut}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white"
            >
              ⏻
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { user, loading } = useAuth();
  const location = useLocation();

  useEffect(() => { setSidebarOpen(false); }, [location.pathname]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setPaletteOpen(true); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (loading) {
    return (
      <div className="grid h-full place-items-center text-ink-500">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  return (
    <div className="h-full lg:pl-[264px]">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-ink-200 bg-white/85 px-3 backdrop-blur dark:border-ink-800 dark:bg-ink-950/85 sm:px-5">
        <button
          type="button"
          className="btn-ghost btn-sm lg:hidden"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open menu"
        >
          ☰
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="hidden items-center gap-2 rounded-lg border border-ink-200 px-3 py-1.5 text-xs text-ink-500 transition hover:border-ink-300 dark:border-ink-800 dark:hover:border-ink-700 sm:flex"
        >
          <span aria-hidden>⌕</span>
          <span>Jump to…</span>
          <kbd className="rounded border border-ink-200 px-1 font-sans text-[10px] dark:border-ink-700">Ctrl K</kbd>
        </button>

        <div className="flex-1" />
        <WardSwitcher />
        <ThemeToggle />
        <NotificationBell />
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-3 py-5 sm:px-5 sm:py-6">
        {user && user.mustChangePassword && location.pathname !== '/account' && (
          <div className="mb-5 rounded-xl border border-amber-400/50 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-100">
            You are still using a temporary password.{' '}
            <NavLink to="/account" className="font-semibold underline underline-offset-2">Choose your own now</NavLink>.
          </div>
        )}
        <Outlet />
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
