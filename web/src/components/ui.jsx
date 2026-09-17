import {
  createContext, useContext, useState, useCallback, useEffect, useRef,
} from 'react';
import { createPortal } from 'react-dom';
import {
  CircleCheck, CircleAlert, Info, X, Inbox, TriangleAlert, Loader2, Search, ChevronLeft, ChevronRight,
} from 'lucide-react';

// Icons are passed around as components (`icon={GraduationCap}`), never as
// strings, so every glyph in the product comes from one consistent set.
function renderIcon(icon, className) {
  if (!icon) return null;
  if (typeof icon === 'function' || (typeof icon === 'object' && icon.$$typeof)) {
    const Icon = icon;
    return <Icon className={className} strokeWidth={1.75} aria-hidden />;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

const ToastContext = createContext(null);

const TOAST_STYLE = {
  success: { icon: CircleCheck, ring: 'ring-emerald-500/25', iconClass: 'text-emerald-500' },
  error: { icon: CircleAlert, ring: 'ring-red-500/25', iconClass: 'text-red-500' },
  info: { icon: Info, ring: 'ring-brand-500/25', iconClass: 'text-brand-500' },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const push = useCallback((message, tone = 'info', ttl = 4500) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone }]);
    if (ttl) setTimeout(() => dismiss(id), ttl);
    return id;
  }, [dismiss]);

  const value = {
    push,
    success: (m) => push(m, 'success'),
    error: (m) => push(m, 'error', 7000),
    info: (m) => push(m, 'info'),
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center gap-2 p-4 sm:left-auto sm:right-0 sm:items-end">
        {toasts.map((t) => {
          const style = TOAST_STYLE[t.tone] || TOAST_STYLE.info;
          const Icon = style.icon;
          return (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl bg-white px-4 py-3 text-sm text-ink-800 shadow-pop ring-1 ${style.ring} animate-slide-in-right dark:bg-ink-850 dark:text-ink-100`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconClass}`} strokeWidth={2} aria-hidden />
              <span className="flex-1 leading-snug">{t.message}</span>
              <button type="button" onClick={() => dismiss(t.id)} className="-mr-1 rounded-md p-0.5 text-ink-400 hover:text-ink-700 dark:hover:text-ink-200" aria-label="Dismiss">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

// ---------------------------------------------------------------------------
// Layout primitives
// ---------------------------------------------------------------------------

export function PageHeader({ title, subtitle, actions, breadcrumb, icon }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 items-start gap-3.5">
        {icon && (
          <span className="mt-0.5 hidden h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-[0_8px_20px_-8px_rgba(11,88,224,0.7)] sm:grid">
            {renderIcon(icon, 'h-5 w-5')}
          </span>
        )}
        <div className="min-w-0">
          {breadcrumb && <div className="mb-1.5 text-xs font-medium text-ink-500">{breadcrumb}</div>}
          <h1 className="truncate text-2xl font-semibold tracking-tight text-ink-900 dark:text-white sm:text-[1.7rem]">
            {title}
          </h1>
          {subtitle && <p className="mt-1 max-w-3xl text-sm text-ink-500 dark:text-ink-400">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// A back link for detail pages, used as a PageHeader breadcrumb.
export function BackLink({ to, children, LinkComponent }) {
  const L = LinkComponent;
  return (
    <L to={to} className="inline-flex items-center gap-1 text-ink-500 transition hover:text-brand-600 dark:hover:text-brand-300">
      <ChevronLeft className="h-3.5 w-3.5" /> {children}
    </L>
  );
}

export function Card({ title, subtitle, actions, children, className = '', bodyClass = 'card-pad', icon }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 dark:border-white/[0.06] sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                {renderIcon(icon, 'h-4 w-4')}
              </span>
            )}
            <div className="min-w-0">
              {title && <h2 className="truncate text-[15px] font-semibold text-ink-900 dark:text-white">{title}</h2>}
              {subtitle && <p className="mt-0.5 truncate text-xs text-ink-500">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

const STAT_TONES = {
  default: { value: 'text-ink-900 dark:text-white', chip: 'bg-ink-100 text-ink-600 dark:bg-white/[0.06] dark:text-ink-300' },
  good: { value: 'text-emerald-600 dark:text-emerald-400', chip: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' },
  warn: { value: 'text-amber-600 dark:text-amber-400', chip: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400' },
  bad: { value: 'text-red-600 dark:text-red-400', chip: 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400' },
  brand: { value: 'text-brand-600 dark:text-brand-300', chip: 'bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300' },
};

// Counts a number up when it first appears. Anything that is not a plain
// number (money, percentages, dashes) is rendered as given, and a visitor who
// asked for reduced motion just gets the final value.
export function CountUp({ value, duration = 900, className = '' }) {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const [shown, setShown] = useState(numeric ? value : null);
  const fromRef = useRef(0);

  useEffect(() => {
    if (!numeric) return undefined;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || value === fromRef.current) { setShown(value); return undefined; }
    const from = fromRef.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - p) ** 3;
      setShown(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, numeric, duration]);

  if (!numeric) return <span className={className}>{value}</span>;
  return <span className={`tabular ${className}`}>{Number(shown ?? 0).toLocaleString('en-IN')}</span>;
}

export function Stat({ label, value, hint, tone = 'default', icon, countUp = true }) {
  const t = STAT_TONES[tone] || STAT_TONES.default;
  return (
    <div className="card group relative overflow-hidden p-5 lift">
      <span
        className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-current opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-[0.07]"
        aria-hidden
      />
      <div className="relative flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-ink-500 dark:text-ink-400">{label}</p>
        {icon && (
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-transform duration-300 group-hover:scale-110 ${t.chip}`}>
            {renderIcon(icon, 'h-[18px] w-[18px]')}
          </span>
        )}
      </div>
      <p className={`relative mt-2 text-[1.65rem] font-semibold leading-tight tracking-tight tabular-nums ${t.value}`}>
        {value === null || value === undefined || value === ''
          ? '—'
          : (countUp ? <CountUp value={value} /> : value)}
      </p>
      {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}

const BADGE_TONES = {
  gray: 'bg-ink-100 text-ink-700 ring-ink-200/60 dark:bg-white/[0.06] dark:text-ink-300 dark:ring-white/10',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  red: 'bg-red-50 text-red-700 ring-red-600/15 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  blue: 'bg-brand-50 text-brand-700 ring-brand-600/15 dark:bg-brand-500/10 dark:text-brand-200 dark:ring-brand-400/20',
  cyan: 'bg-cyan-50 text-cyan-800 ring-cyan-600/15 dark:bg-cyan-500/10 dark:text-cyan-300 dark:ring-cyan-400/20',
};
const DOT = {
  gray: 'bg-ink-400', green: 'bg-emerald-500', red: 'bg-red-500', amber: 'bg-amber-500', blue: 'bg-brand-500', cyan: 'bg-cyan-500',
};

export function Badge({ children, tone = 'gray', dot = false }) {
  return (
    <span className={`badge ${BADGE_TONES[tone] || BADGE_TONES.gray}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${DOT[tone] || DOT.gray}`} aria-hidden />}
      {children}
    </span>
  );
}

const STATUS_TONES = {
  active: 'green', published: 'green', paid: 'green', approved: 'green', present: 'green',
  returned: 'green', confirmed: 'green', resolved: 'green', graded: 'green', completed: 'green',
  running: 'blue', enrolled: 'blue', submitted: 'blue', issued: 'blue', in_progress: 'blue',
  ongoing: 'blue', processing: 'blue', scheduled: 'blue', partial: 'amber',
  draft: 'gray', planned: 'gray', pending: 'amber', unpaid: 'amber', late: 'amber',
  open: 'amber', waiting: 'amber', on_leave: 'amber', excused: 'cyan',
  overdue: 'red', absent: 'red', failed: 'red', rejected: 'red', cancelled: 'red',
  suspended: 'red', inactive: 'gray', dropped: 'red', lost: 'red', expired: 'gray', refunded: 'gray',
};

export function StatusBadge({ status }) {
  if (!status) return null;
  const label = String(status).replace(/_/g, ' ');
  return <Badge tone={STATUS_TONES[status] || 'gray'} dot>{label}</Badge>;
}

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden />;
}

export function Loading({ label = 'Loading', rows = 3 }) {
  return (
    <div className="space-y-3 py-2" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-10 w-full" style={{ opacity: 1 - i * 0.14 }} />
      ))}
    </div>
  );
}

export function EmptyState({ title, message, action, icon = Inbox }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="relative mb-4">
        <div className="absolute inset-0 rounded-2xl bg-brand-500/20 blur-xl" aria-hidden />
        <div className="relative grid h-14 w-14 place-items-center rounded-2xl border border-ink-200 bg-gradient-to-b from-white to-ink-50 text-brand-600 shadow-card dark:border-white/10 dark:from-ink-800 dark:to-ink-900 dark:text-brand-300">
          {renderIcon(icon, 'h-6 w-6') || <Inbox className="h-6 w-6" aria-hidden />}
        </div>
      </div>
      <p className="text-[15px] font-semibold text-ink-900 dark:text-ink-100">{title}</p>
      {message && <p className="mt-1 max-w-sm text-sm text-ink-500">{message}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400">
        <TriangleAlert className="h-6 w-6" aria-hidden />
      </div>
      <p className="text-[15px] font-semibold text-ink-900 dark:text-ink-100">Could not load this</p>
      <p className="mt-1 max-w-md text-sm text-ink-500">
        {error && error.message ? error.message : String(error || 'Unknown error')}
      </p>
      {onRetry && (
        <button type="button" className="btn-secondary mt-5" onClick={onRetry}>Try again</button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  const sizes = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };

  // Rendered into <body>, not where it was written. A `fixed` element is
  // positioned against the nearest ancestor that has a transform, filter or
  // containment - and an animated page wrapper leaves an identity transform
  // behind - which is what made dialogs open off-screen down the page.
  return createPortal(
    (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto p-0 sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-ink-950/50 backdrop-blur-sm animate-fade-in" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={`relative z-10 flex max-h-[92vh] w-full ${sizes[size]} flex-col overflow-hidden rounded-t-3xl border border-ink-200 bg-white shadow-pop animate-pop-in dark:border-white/10 dark:bg-ink-900 sm:rounded-3xl`}
      >
        <header className="flex items-center justify-between gap-3 border-b border-ink-100 px-6 py-4 dark:border-white/[0.06]">
          <h2 className="text-base font-semibold text-ink-900 dark:text-white">{title}</h2>
          <button type="button" onClick={onClose} className="btn-icon -mr-2" aria-label="Close">
            <X />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 bg-ink-50/60 px-6 py-3.5 dark:border-white/[0.06] dark:bg-white/[0.02]">
            {footer}
          </footer>
        )}
      </div>
    </div>
    ),
    document.body,
  );
}

export function ConfirmButton({ onConfirm, children, message, className = 'btn-danger btn-sm' }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!asking) {
    return (
      <button type="button" className={className} onClick={() => setAsking(true)}>{children}</button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span className="text-ink-500">{message || 'Are you sure?'}</span>
      <button
        type="button"
        className="btn-danger btn-sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try { await onConfirm(); } finally { setBusy(false); setAsking(false); }
        }}
      >
        {busy ? 'Working…' : 'Yes'}
      </button>
      <button type="button" className="btn-ghost btn-sm" onClick={() => setAsking(false)}>No</button>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Form fields
// ---------------------------------------------------------------------------

export function Field({ label, children, hint, error, required, className = '' }) {
  return (
    <div className={className}>
      {label && (
        <span className="label">
          {label}
          {required && <span className="ml-0.5 text-red-500">*</span>}
        </span>
      )}
      {children}
      {error
        ? <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>
        : hint && <p className="mt-1.5 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}

export function Input(props) {
  return <input {...props} className={`input ${props.className || ''}`} />;
}

export function Textarea(props) {
  return <textarea {...props} className={`input ${props.className || ''}`} rows={props.rows || 4} />;
}

export function Select({ options = [], placeholder, children, ...props }) {
  return (
    <select {...props} className={`input appearance-auto pr-8 ${props.className || ''}`}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value ?? o.id} value={o.value ?? o.id}>{o.label ?? o.name}</option>
      ))}
      {children}
    </select>
  );
}

export function Checkbox({ label, ...props }) {
  return (
    <label className="inline-flex cursor-pointer select-none items-center gap-2.5 text-sm">
      <input
        type="checkbox"
        {...props}
        className="h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800"
      />
      <span className="text-ink-700 dark:text-ink-300">{label}</span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Table + pagination
// ---------------------------------------------------------------------------

export function Table({ columns, rows, keyField = 'id', empty, loading, onRowClick, footer }) {
  if (loading) return <div className="p-5"><Loading rows={5} /></div>;
  if (!rows || !rows.length) {
    return empty || <EmptyState title="Nothing here yet" message="Records will appear once they are added." />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse">
        <thead>
          <tr className="border-b border-ink-100 dark:border-white/[0.06]">
            {columns.map((c) => (
              <th key={c.key} className={`th ${c.className || ''}`} style={c.width ? { width: c.width } : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100 dark:divide-white/[0.05]">
          {rows.map((row) => (
            <tr
              key={row[keyField]}
              className={`row-hover ${onRowClick ? 'cursor-pointer' : ''}`}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} className={`td ${c.className || ''}`}>
                  {c.render ? c.render(row) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot className="border-t border-ink-200 dark:border-white/[0.06]">{footer}</tfoot>}
      </table>
    </div>
  );
}

export function Pagination({ page, limit, total, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / (limit || 25)));
  if (pages <= 1) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-ink-100 px-5 py-3 text-sm dark:border-white/[0.06]">
      <p className="text-xs text-ink-500">
        Showing <span className="font-medium text-ink-700 dark:text-ink-300">{from}–{to}</span> of {total}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft /> Previous
        </button>
        <span className="px-2 text-xs tabular-nums text-ink-500">{page} / {pages}</span>
        <button type="button" className="btn-secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next <ChevronRight />
        </button>
      </div>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input pl-9"
      />
    </div>
  );
}
