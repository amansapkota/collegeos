import {
  createContext, useContext, useState, useCallback, useEffect, useRef,
} from 'react';

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

const ToastContext = createContext(null);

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

  const tones = {
    success: 'border-emerald-500/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100',
    error: 'border-red-500/40 bg-red-50 text-red-900 dark:bg-red-950/60 dark:text-red-100',
    info: 'border-brand-500/40 bg-brand-50 text-brand-900 dark:bg-brand-950/70 dark:text-brand-50',
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:items-end">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-pop animate-fade-in ${tones[t.tone]}`}
          >
            <span className="flex-1 leading-snug">{t.message}</span>
            <button type="button" onClick={() => dismiss(t.id)} className="opacity-60 hover:opacity-100" aria-label="Dismiss">
              &times;
            </button>
          </div>
        ))}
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

export function PageHeader({ title, subtitle, actions, breadcrumb }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumb && <div className="mb-1 text-xs text-ink-500">{breadcrumb}</div>}
        <h1 className="truncate text-xl font-semibold tracking-tight text-ink-900 dark:text-white sm:text-2xl">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-ink-500 dark:text-ink-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className = '', bodyClass = 'card-pad' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-ink-200 px-4 py-3 dark:border-ink-800 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="truncate text-sm font-semibold text-ink-900 dark:text-white">{title}</h2>}
            {subtitle && <p className="mt-0.5 truncate text-xs text-ink-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = 'default', icon }) {
  const tones = {
    default: 'text-ink-900 dark:text-white',
    good: 'text-emerald-600 dark:text-emerald-400',
    warn: 'text-amber-600 dark:text-amber-400',
    bad: 'text-red-600 dark:text-red-400',
    brand: 'text-brand-600 dark:text-brand-300',
  };
  return (
    <div className="card card-pad">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12px] font-medium uppercase tracking-wide text-ink-500">{label}</p>
        {icon && <span className="text-ink-400" aria-hidden>{icon}</span>}
      </div>
      <p className={`mt-2 text-2xl font-semibold tabular-nums tracking-tight ${tones[tone]}`}>
        {value === null || value === undefined || value === '' ? '—' : value}
      </p>
      {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}

export function Badge({ children, tone = 'gray' }) {
  const tones = {
    gray: 'bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-300',
    green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
    red: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
    blue: 'bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-200',
    cyan: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300',
  };
  return <span className={`badge ${tones[tone] || tones.gray}`}>{children}</span>;
}

// Maps the status strings used across the API onto a consistent colour.
const STATUS_TONES = {
  active: 'green', published: 'green', paid: 'green', approved: 'green', present: 'green',
  returned: 'green', confirmed: 'green', resolved: 'green', graded: 'green', completed: 'green',
  running: 'blue', enrolled: 'blue', submitted: 'blue', issued: 'blue', in_progress: 'blue',
  ongoing: 'blue', processing: 'blue', scheduled: 'blue', partial: 'amber',
  draft: 'gray', planned: 'gray', pending: 'amber', unpaid: 'amber', late: 'amber',
  open: 'amber', waiting: 'amber', on_leave: 'amber', excused: 'cyan',
  overdue: 'red', absent: 'red', failed: 'red', rejected: 'red', cancelled: 'red',
  suspended: 'red', inactive: 'gray', dropped: 'red', lost: 'red', expired: 'gray',
};

export function StatusBadge({ status }) {
  if (!status) return null;
  const label = String(status).replace(/_/g, ' ');
  return <Badge tone={STATUS_TONES[status] || 'gray'}>{label}</Badge>;
}

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

export function Spinner({ className = 'h-5 w-5' }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-90" fill="currentColor" d="M12 2a10 10 0 0 1 10 10h-3a7 7 0 0 0-7-7V2Z" />
    </svg>
  );
}

export function Loading({ label = 'Loading', rows = 3 }) {
  return (
    <div className="space-y-2.5 py-2" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-9 w-full" style={{ opacity: 1 - i * 0.18 }} />
      ))}
    </div>
  );
}

export function EmptyState({ title, message, action, icon = '📭' }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 text-3xl opacity-70" aria-hidden>{icon}</div>
      <p className="text-sm font-medium text-ink-800 dark:text-ink-200">{title}</p>
      {message && <p className="mt-1 max-w-sm text-sm text-ink-500">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-2 text-2xl" aria-hidden>⚠️</div>
      <p className="text-sm font-medium text-ink-800 dark:text-ink-200">Could not load this</p>
      <p className="mt-1 max-w-md text-sm text-ink-500">
        {error && error.message ? error.message : String(error || 'Unknown error')}
      </p>
      {onRetry && (
        <button type="button" className="btn-secondary mt-4" onClick={onRetry}>Try again</button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const ref = useRef(null);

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

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="absolute inset-0 bg-ink-950/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex max-h-[92vh] w-full ${sizes[size]} flex-col rounded-t-2xl border border-ink-200 bg-white shadow-pop animate-fade-in dark:border-ink-800 dark:bg-ink-900 sm:rounded-2xl`}
      >
        <header className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-3.5 dark:border-ink-800">
          <h2 className="text-sm font-semibold text-ink-900 dark:text-white">{title}</h2>
          <button type="button" onClick={onClose} className="btn-ghost btn-sm" aria-label="Close">&times;</button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-ink-200 px-5 py-3 dark:border-ink-800">
            {footer}
          </footer>
        )}
      </div>
    </div>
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
        ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
        : hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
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
    <select {...props} className={`input ${props.className || ''}`}>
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
    <label className="inline-flex cursor-pointer select-none items-center gap-2 text-sm">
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
  if (loading) return <div className="p-4"><Loading rows={5} /></div>;
  if (!rows || !rows.length) {
    return empty || <EmptyState title="Nothing here yet" message="Records will appear once they are added." />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse">
        <thead className="border-b border-ink-200 dark:border-ink-800">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={`th ${c.className || ''}`} style={c.width ? { width: c.width } : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100 dark:divide-ink-800/70">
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
        {footer && <tfoot className="border-t border-ink-200 dark:border-ink-800">{footer}</tfoot>}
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
    <div className="flex items-center justify-between gap-3 border-t border-ink-200 px-4 py-2.5 text-sm dark:border-ink-800">
      <p className="text-xs text-ink-500">
        {from}–{to} of {total}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <span className="px-2 text-xs text-ink-500 tabular-nums">{page} / {pages}</span>
        <button type="button" className="btn-secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden>⌕</span>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input pl-8"
      />
    </div>
  );
}
