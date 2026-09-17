import { useState, useEffect, useMemo, useRef } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Sun, Moon, Bell, BellRing, CheckCheck, Menu, Search, LogOut, UserRound, ChevronsUpDown,
  X, CornerDownLeft, ChevronDown, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { useFetch, useLocalState } from '../lib/hooks';
import { visibleNav, flatNav } from '../lib/nav';
import { initials, fmtRelative } from '../lib/format';
import api from '../lib/api';
import { Spinner } from './ui';
import { useWard } from '../context/WardContext';

function useClickOutside(ref, onOutside, active) {
  useEffect(() => {
    if (!active) return undefined;
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) onOutside(); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [ref, onOutside, active]);
}

function Avatar({ user, size = 'h-8 w-8', text = 'text-[11px]' }) {
  return (
    <span className={`grid ${size} shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-brand-500 to-cyanstar-600 ${text} font-semibold text-white ring-2 ring-white/10`}>
      {user && user.avatar
        ? <img src={api.fileUrl(user.avatar)} alt="" className="h-full w-full object-cover" />
        : initials(user && user.fullName)}
    </span>
  );
}

// Most college logos are drawn for one background. Ours is white-on-dark, so
// dropping it onto a white sidebar makes it vanish - which is exactly what
// happened. A light variant is used when the college has supplied one; with no
// light variant, the name lockup is shown instead of an invisible image.
function Logo({ branding, compact = false, theme = 'dark' }) {
  const [broken, setBroken] = useState(false);
  const name = (branding && branding.name) || 'Astra College';
  const light = theme === 'light';
  const src = light
    ? (branding && (branding.logoLightUrl || null))
    : (branding && (branding.logoUrl || null));

  const mark = (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 text-sm font-bold text-white">
      {initials(name)}
    </span>
  );
  if (compact) return mark;

  if (src && !broken) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setBroken(true)}
        className="h-8 w-auto max-w-[160px] object-contain object-left"
      />
    );
  }
  return (
    <span className="flex items-center gap-2.5">
      {mark}
      <span className="truncate text-sm font-semibold text-ink-900 dark:text-white">{name}</span>
    </span>
  );
}

function useTheme() {
  const [theme, setTheme] = useLocalState('aco.theme', 'dark');
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);
  return [theme, setTheme];
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const { data, refetch } = useFetch('/comms/notifications', { limit: 12 });
  const ref = useRef(null);
  const navigate = useNavigate();
  useClickOutside(ref, () => setOpen(false), open);

  // One small query a minute is well within budget on this box and avoids a
  // websocket for something this low-stakes; push covers the urgent cases.
  useEffect(() => {
    const id = setInterval(refetch, 60000);
    return () => clearInterval(id);
  }, [refetch]);

  const unread = (data && data.unread) || 0;
  const items = (data && data.data) || [];

  const markAll = async () => {
    await api.post('/comms/notifications/read', { all: true }).catch(() => {});
    refetch();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="btn-icon relative"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
      >
        {unread > 0 ? <BellRing /> : <Bell />}
        {unread > 0 && (
          <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white ring-2 ring-white dark:ring-ink-950">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[22rem] overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop animate-page dark:border-white/10 dark:bg-ink-900">
          <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3 dark:border-white/[0.06]">
            <span className="text-sm font-semibold text-ink-900 dark:text-white">Notifications</span>
            {unread > 0 && (
              <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300" onClick={markAll}>
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[26rem] overflow-y-auto">
            {items.length === 0 && (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <Bell className="h-6 w-6 text-ink-300" />
                <p className="text-xs text-ink-500">You’re all caught up.</p>
              </div>
            )}
            {items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => { setOpen(false); if (n.link) navigate(n.link === '/' ? '/dashboard' : n.link); }}
                className="flex w-full gap-3 border-b border-ink-100 px-4 py-3 text-left transition last:border-0 hover:bg-ink-50 dark:border-white/[0.05] dark:hover:bg-white/[0.03]"
              >
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.is_read ? 'bg-transparent' : 'bg-brand-500'}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-ink-900 dark:text-ink-100">{n.title}</span>
                  {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-ink-500">{n.body}</span>}
                  <span className="mt-1 block text-[11px] text-ink-400">{fmtRelative(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu({ theme, setTheme }) {
  const { user, signOut, roles } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false), open);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-xl py-1 pl-1 pr-2 transition hover:bg-ink-100 dark:hover:bg-white/[0.06]"
        aria-label="Account menu"
      >
        <Avatar user={user} />
        <span className="hidden max-w-[9rem] truncate text-sm font-medium text-ink-800 dark:text-ink-100 md:block">{user && user.fullName}</span>
        <ChevronDown className="hidden h-4 w-4 text-ink-400 md:block" />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-2xl border border-ink-200 bg-white p-1.5 shadow-pop animate-page dark:border-white/10 dark:bg-ink-900">
          <div className="flex items-center gap-3 px-3 py-2.5">
            <Avatar user={user} size="h-10 w-10" text="text-sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{user && user.fullName}</p>
              <p className="truncate text-xs capitalize text-ink-500">{roles.map((r) => r.replace(/_/g, ' ')).join(', ')}</p>
            </div>
          </div>
          <div className="my-1 h-px bg-ink-100 dark:bg-white/[0.06]" />
          <Link to="/account" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-700 hover:bg-ink-100 dark:text-ink-200 dark:hover:bg-white/[0.06]">
            <UserRound className="h-4 w-4 text-ink-400" /> My account
          </Link>
          <button type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-700 hover:bg-ink-100 dark:text-ink-200 dark:hover:bg-white/[0.06]">
            {theme === 'dark' ? <Sun className="h-4 w-4 text-ink-400" /> : <Moon className="h-4 w-4 text-ink-400" />}
            {theme === 'dark' ? 'Light appearance' : 'Dark appearance'}
          </button>
          <div className="my-1 h-px bg-ink-100 dark:bg-white/[0.06]" />
          <button type="button" onClick={signOut} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function WardSwitcher() {
  const { wards, wardId, setWardId } = useWard();
  if (!wards || wards.length === 0) return null;
  if (wards.length === 1) {
    return <span className="hidden truncate text-xs text-ink-500 sm:inline">Viewing {wards[0].full_name}</span>;
  }
  return (
    <label className="relative flex items-center">
      <span className="sr-only">Choose which child to view</span>
      <select
        value={wardId || ''}
        onChange={(e) => setWardId(Number(e.target.value))}
        className="input w-auto appearance-none py-1.5 pl-3 pr-8 text-sm font-medium"
        aria-label="Choose which child to view"
      >
        {wards.map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
      </select>
      <ChevronsUpDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-ink-400" />
    </label>
  );
}

function CommandPalette({ open, onClose }) {
  const access = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const items = useMemo(() => flatNav(access), [access]);

  const matches = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return items.slice(0, 12);
    return items.filter((i) => i.label.toLowerCase().includes(term) || i.section.toLowerCase().includes(term)).slice(0, 12);
  }, [q, items]);

  useEffect(() => { if (open) { setQ(''); setActive(0); } }, [open]);
  useEffect(() => { setActive(0); }, [q]);
  if (!open) return null;

  const go = (m) => { navigate(m.to); onClose(); };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-ink-950/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop animate-page dark:border-white/10 dark:bg-ink-900">
        <div className="flex items-center gap-3 border-b border-ink-100 px-4 dark:border-white/[0.06]">
          <Search className="h-5 w-5 text-ink-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, matches.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === 'Enter' && matches[active]) go(matches[active]);
              if (e.key === 'Escape') onClose();
            }}
            placeholder="Search screens…"
            className="w-full border-0 bg-transparent py-4 text-[15px] outline-none placeholder:text-ink-400 dark:text-white"
          />
          <kbd className="rounded-md border border-ink-200 px-1.5 py-0.5 text-[10px] text-ink-500 dark:border-white/10">ESC</kbd>
        </div>
        <div className="max-h-[22rem] overflow-y-auto p-2">
          {matches.length === 0 && <p className="px-4 py-8 text-center text-sm text-ink-500">No matching screen.</p>}
          {matches.map((m, idx) => {
            const Icon = m.icon;
            return (
              <button
                key={m.to}
                type="button"
                onMouseEnter={() => setActive(idx)}
                onClick={() => go(m)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                  idx === active ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-200' : 'text-ink-700 dark:text-ink-200'
                }`}
              >
                <span className={`grid h-8 w-8 place-items-center rounded-lg ${idx === active ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-500 dark:bg-white/[0.06]'}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="flex-1 text-sm font-medium">{m.label}</span>
                <span className="text-[11px] text-ink-400">{m.section}</span>
                {idx === active && <CornerDownLeft className="h-3.5 w-3.5 text-ink-400" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Sidebar({ open, onClose, collapsed, onToggleCollapsed, theme }) {
  const access = useAuth();
  const { branding } = access;
  const groups = useMemo(() => visibleNav(access), [access]);

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-ink-950/60 backdrop-blur-sm lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={`group/side fixed inset-y-0 left-0 z-40 flex flex-col border-r transition-[transform,width] duration-300 lg:translate-x-0
          ${collapsed ? 'w-[76px]' : 'w-[272px]'}
          border-ink-200 bg-white
          dark:border-white/[0.07] dark:bg-ink-950
          ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >

        <div className={`relative flex h-16 shrink-0 items-center gap-2 border-b border-ink-200/70 dark:border-white/[0.06] ${collapsed ? 'justify-center px-2' : 'justify-between px-5'}`}>
          <Link to="/dashboard" className={collapsed ? 'grid place-items-center' : ''} title="Dashboard">
            <Logo branding={branding} compact={collapsed} theme={theme} />
          </Link>
          <div className="flex items-center gap-1">
            {!collapsed && (
              <button
                type="button"
                className="hidden rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:text-white/50 dark:hover:bg-white/10 dark:hover:text-white lg:inline-flex"
                onClick={onToggleCollapsed}
                title="Minimise the menu"
                aria-label="Minimise the menu"
              >
                <PanelLeftClose className="h-[18px] w-[18px]" />
              </button>
            )}
            <button
              type="button"
              className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white lg:hidden"
              onClick={onClose}
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <nav className={`relative flex-1 overflow-y-auto pb-6 pt-2 [scrollbar-width:thin] ${collapsed ? 'px-2' : 'px-3'}`}>
          {groups.map((group) => (
            <div key={group.section} className="mb-5">
              {collapsed ? (
                <div className="mx-auto mb-2 h-px w-8 bg-ink-200 dark:bg-white/10" aria-hidden />
              ) : (
                <p className="px-3 pb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-400 dark:text-ink-500">
                  {group.section}
                </p>
              )}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        onClick={onClose}
                        title={collapsed ? item.label : undefined}
                        className={({ isActive }) => `group relative flex items-center rounded-xl text-[13.5px] transition
                          ${collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2'}
                          ${isActive
                          ? 'bg-brand-50 font-medium text-brand-700 dark:bg-white/[0.08] dark:text-white'
                          : 'text-ink-600 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-white/[0.05] dark:hover:text-white'}`}
                      >
                        {({ isActive }) => (
                          <>
                            {isActive && (
                              <span
                                className={`absolute top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-brand-600 dark:bg-brand-400 ${collapsed ? '-left-2' : '-left-3'}`}
                                aria-hidden
                              />
                            )}
                            <Icon
                              className={`h-[18px] w-[18px] shrink-0 ${
                                isActive
                                  ? 'text-brand-600 dark:text-brand-300'
                                  : 'text-ink-400 group-hover:text-ink-700 dark:text-ink-500 dark:group-hover:text-ink-200'
                              }`}
                              strokeWidth={1.8}
                            />
                            {!collapsed && <span className="truncate">{item.label}</span>}
                            {/* Collapsed rail: the label follows the pointer as a tooltip. */}
                            {collapsed && (
                              <span className="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-lg bg-ink-900 px-2.5 py-1.5 text-xs text-white opacity-0 shadow-pop transition-opacity group-hover:opacity-100 lg:block dark:bg-ink-800">
                                {item.label}
                              </span>
                            )}
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {!collapsed && (
          <div className="relative shrink-0 border-t border-ink-200 px-5 py-3.5 text-[11px] text-ink-400 dark:border-white/[0.06] dark:text-ink-500">
            Astra College OS · by Astra Cloud
          </div>
        )}
      </aside>
    </>
  );
}

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // One copy of the theme for the whole shell: useLocalState does not sync
  // between components, so the sidebar would otherwise keep the old colours
  // until a reload.
  const [theme, setTheme] = useTheme();
  // Remembered per browser: someone who works in the narrow rail wants it
  // narrow the next morning too.
  const [collapsed, setCollapsed] = useLocalState('aco.sidebar_collapsed', false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { user, loading } = useAuth();
  const location = useLocation();
  useTheme();

  useEffect(() => { setSidebarOpen(false); }, [location.pathname]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (loading) {
    return <div className="grid h-full place-items-center text-brand-500"><Spinner className="h-7 w-7" /></div>;
  }

  return (
    <div className={`min-h-full transition-[padding] duration-300 ${collapsed ? 'lg:pl-[76px]' : 'lg:pl-[272px]'}`}>
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed(!collapsed)}
        theme={theme}
      />

      <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-ink-200/70 bg-white/75 px-3 backdrop-blur-xl dark:border-white/[0.06] dark:bg-ink-950/70 sm:px-6">
        <button
          type="button"
          className="btn-icon lg:hidden"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open menu"
          title="Menu"
        >
          <Menu />
        </button>
        <button
          type="button"
          className="btn-icon hidden lg:inline-flex"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? 'Show the full menu' : 'Minimise the menu'}
          aria-label={collapsed ? 'Show the full menu' : 'Minimise the menu'}
          aria-expanded={!collapsed}
        >
          <Menu />
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="group hidden w-full max-w-sm items-center gap-2.5 rounded-xl border border-ink-200 bg-ink-50/70 px-3 py-2 text-sm text-ink-400 transition hover:border-ink-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-white/20 sm:flex"
        >
          <Search className="h-4 w-4" />
          <span className="flex-1 text-left">Search screens…</span>
          <kbd className="rounded-md border border-ink-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-medium text-ink-500 dark:border-white/10 dark:bg-transparent">Ctrl K</kbd>
        </button>
        <button type="button" className="btn-icon sm:hidden" onClick={() => setPaletteOpen(true)} aria-label="Search">
          <Search />
        </button>

        <div className="flex-1" />
        <WardSwitcher />
        <NotificationBell />
        <div className="mx-1 hidden h-6 w-px bg-ink-200 dark:bg-white/10 sm:block" />
        <UserMenu theme={theme} setTheme={setTheme} />
      </header>

      <main className="brand-wash min-h-[calc(100vh-4rem)]">
        <div key={location.pathname} className="mx-auto w-full max-w-[1440px] px-4 py-6 animate-page sm:px-6 sm:py-8">
          {user && user.mustChangePassword && location.pathname !== '/account' && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100">
              <span>You are still using a temporary password.</span>
              <Link to="/account" className="btn-secondary btn-sm">Choose your own now</Link>
            </div>
          )}
          <Outlet />
        </div>
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
