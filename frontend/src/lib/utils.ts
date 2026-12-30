import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// "9 Nov 2026, 11:02 PM": the date and minute, never seconds.
export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), hour: 'numeric', minute: '2-digit' });
}

// The full timestamp for tooltips.
export function formatDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' });
}

// "just now", "4 min ago", "yesterday", then the date for anything older than a week.
export function formatRelative(dateStr: string | null | undefined, now: Date = new Date()): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  const diff = now.getTime() - d.getTime();
  const abs = Math.abs(diff);
  const future = diff < 0;
  const min = 60_000, hour = 60 * min, day = 24 * hour;
  if (abs < 45_000) return 'just now';
  const phrase = abs < hour ? `${Math.round(abs / min)} min` : abs < day ? `${Math.round(abs / hour)} h` : abs < 2 * day ? (future ? 'tomorrow' : 'yesterday') : abs < 7 * day ? `${Math.round(abs / day)} days` : '';
  if (!phrase) return formatDate(dateStr);
  if (phrase === 'yesterday' || phrase === 'tomorrow') return phrase;
  return future ? `in ${phrase}` : `${phrase} ago`;
}

// "320 ms", "4.9 s", "2 min 5 s", "1 h 12 min".
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 59_500) return `${(ms / 1000).toFixed(ms < 9_950 ? 1 : 0)} s`;
  // Rounded to whole seconds first, so 119.6 s is "2 min" and never "1 min 60 s".
  const total = Math.round(ms / 1000), m = Math.floor(total / 60), s = total % 60;
  if (m < 60) return s ? `${m} min ${s} s` : `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

export function formatPercent(value: number | string): string {
  return `${Number(value).toFixed(1)}%`;
}
