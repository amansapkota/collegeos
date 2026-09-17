// Formatting helpers shared by every screen. Kept dependency-free: Intl does
// all of this and the bundle stays small.

const DATE_OPTS = { year: 'numeric', month: 'short', day: '2-digit' };

export function fmtDate(value, opts = DATE_OPTS) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-GB', opts).format(d);
}

export function fmtDateTime(value) {
  return fmtDate(value, { ...DATE_OPTS, hour: '2-digit', minute: '2-digit' });
}

export function fmtTime(value) {
  if (!value) return '—';
  const [h, m] = String(value).split(':');
  const d = new Date();
  d.setHours(Number(h), Number(m), 0, 0);
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(d);
}

// "in 3 days" / "2 hours ago" - used on due dates, where the distance matters
// far more than the calendar date.
export function fmtRelative(value) {
  if (!value) return '';
  const diff = new Date(value).getTime() - Date.now();
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const units = [
    ['year', 31536000000], ['month', 2592000000], ['day', 86400000],
    ['hour', 3600000], ['minute', 60000],
  ];
  for (const [unit, ms] of units) {
    if (Math.abs(diff) >= ms || unit === 'minute') {
      return rtf.format(Math.round(diff / ms), unit);
    }
  }
  return 'now';
}

export function fmtMoney(amount, currency = 'NPR') {
  const n = Number(amount || 0);
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0,
    }).format(n);
  } catch (e) {
    return `${currency} ${n.toLocaleString('en-IN')}`;
  }
}

export function fmtNumber(n, digits = 0) {
  if (n === null || n === undefined || n === '') return '—';
  return Number(n).toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function fmtPercent(value, digits = 1) {
  if (value === null || value === undefined || value === '') return '—';
  return `${Number(value).toFixed(digits)}%`;
}

export function fmtBytes(bytes) {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = Number(bytes);
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function initials(name) {
  if (!name) return '?';
  return String(name).trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const todayISO = () => new Date().toISOString().slice(0, 10);

// Colour for an attendance or score percentage, used consistently everywhere.
export function percentTone(value, threshold = 75) {
  if (value === null || value === undefined) return 'default';
  if (value >= threshold + 10) return 'good';
  if (value >= threshold) return 'brand';
  if (value >= threshold - 15) return 'warn';
  return 'bad';
}
