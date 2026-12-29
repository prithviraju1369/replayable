// Dates and durations the way people read them: a relative phrase with the full
// timestamp on hover, and seconds instead of raw milliseconds.
import { formatDate, formatDateTime, formatRelative, formatDuration } from '../lib/utils';

export function DateTime({ value, relative = true, className }: { value: string | null | undefined; relative?: boolean; className?: string }) {
  if (!value) return <span className={className}>—</span>;
  return <time dateTime={value} title={formatDateTime(value)} className={className}>{relative ? formatRelative(value) : formatDate(value)}</time>;
}

// "2,000": a whole number with separators, the same on every screen and in every browser.
const NUMBER = new Intl.NumberFormat('en-US');
export function formatNumber(n: number | null | undefined): string {
  return n == null || Number.isNaN(Number(n)) ? '—' : NUMBER.format(Number(n));
}

// Minutes as a person reads them (not "19,998.861 min"):
// whole minutes with the word, "less than a minute" under one, "0 minutes" for none. What is LEFT is
// rounded down (never more than there is); what was USED to the nearest minute.
export function formatMinutes(n: number | null | undefined, { left = false }: { left?: boolean } = {}): string {
  const v = Number(n);
  if (n == null || Number.isNaN(v)) return '—';
  if (v <= 0) return '0 minutes';
  if (v < 1) return 'less than a minute';
  const whole = left ? Math.floor(v) : Math.max(1, Math.round(v));
  return `${NUMBER.format(whole)} ${whole === 1 ? 'minute' : 'minutes'}`;
}

// "1:30 PM": a time of today, where the reader is.
export function formatClock(value: string | number | Date): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d);
}

// "1 Dec 2026": a day without a time (a usage month starts and ends on a day).
export function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export function Duration({ ms, className }: { ms: number | null | undefined; className?: string }) {
  if (ms == null) return <span className={className}>—</span>;
  return <span className={className} title={`${ms} ms`}>{formatDuration(ms)}</span>;
}
