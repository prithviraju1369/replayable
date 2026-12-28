// The dashboard's component vocabulary (see the Replayable Design System doc).
// Everything here is built on the token-mapped Tailwind theme; pages compose these
// instead of hand-writing colour classes.
import { forwardRef, useEffect, useRef, useState } from 'react';
import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { BRAND_NAME } from './Brand';

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

// ---------- Buttons ----------
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';
const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-hover border border-transparent qa-btn-primary',
  secondary: 'bg-card text-ink border border-line hover:bg-raised hover:border-line-strong shadow-sm',
  ghost: 'bg-transparent text-muted hover:bg-raised hover:text-ink border border-transparent',
  danger: 'bg-danger-solid text-white hover:opacity-90 border border-transparent shadow-sm',
};
const BUTTON_SIZE: Record<ButtonSize, string> = { sm: 'h-7 px-2.5 text-xs gap-1.5', md: 'h-9 px-3.5 text-sm gap-2 [&>svg]:w-4 [&>svg]:h-4' };

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }>(function Button({ variant = 'primary', size = 'md', className, children, type = 'button', ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      {...rest}
      className={cx('inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap transition-[background-color,border-color,color,transform] duration-150 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:opacity-50 disabled:cursor-not-allowed', BUTTON_VARIANT[variant], BUTTON_SIZE[size], className)}
    >
      {children}
    </button>
  );
});

// An icon-only button always carries an accessible name; `label` is both the aria-label
// and the tooltip.
export function IconButton({ label, className, size = 'md', tone = 'default', children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> & { label: string; size?: 'sm' | 'md'; tone?: 'default' | 'danger' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx('inline-flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:opacity-50', size === 'sm' ? 'w-7 h-7 [&>svg]:w-3.5 [&>svg]:h-3.5' : 'w-9 h-9 [&>svg]:w-4 [&>svg]:h-4', tone === 'danger' ? 'text-subtle hover:text-danger-fg hover:bg-danger-bg' : 'text-muted hover:text-ink hover:bg-raised', className)}
    >
      {children}
    </button>
  );
}

// ---------- Form controls ----------
export const CONTROL = 'w-full h-9 px-3 text-sm bg-card text-ink border rounded-md shadow-sm placeholder:text-subtle disabled:opacity-50 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-glow';
export function Input({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input {...rest} className={cx(CONTROL, invalid ? 'border-danger-solid' : 'border-line-strong', className)} />;
}
// The native select keeps its keyboard and mobile behaviour; only the chrome is ours.
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cx('relative inline-block max-w-full align-middle', className)}>
      <select {...rest} className={cx(CONTROL, 'border-line-strong appearance-none pr-8 cursor-pointer')}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle" aria-hidden />
    </span>
  );
}
export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx('w-full px-3 py-2 text-sm bg-card text-ink border border-line-strong rounded-md shadow-sm placeholder:text-subtle focus:outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-glow', className)} />;
}
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="block text-xs font-medium text-muted mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-subtle mt-1">{hint}</span>}
    </label>
  );
}

// ---------- Badges and status ----------
export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';
export const TONE: Record<Tone, string> = {
  neutral: 'bg-raised text-muted border-line',
  brand: 'bg-brand-50 text-brand-700 border-brand-200',
  success: 'bg-success-bg text-success-fg border-success-border',
  warning: 'bg-warning-bg text-warning-fg border-warning-border',
  danger: 'bg-danger-bg text-danger-fg border-danger-border',
  info: 'bg-info-bg text-info-fg border-info-border',
};
export function Badge({ tone = 'neutral', pill = false, className, children, title }: { tone?: Tone; pill?: boolean; className?: string; children: ReactNode; title?: string }) {
  return <span title={title} className={cx('inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium leading-4 border whitespace-nowrap', pill ? 'rounded-full' : 'rounded-sm', TONE[tone], className)}>{children}</span>;
}
export function StatusDot({ state, className }: { state: 'online' | 'offline' | 'running' | 'recording' | 'idle'; className?: string }) {
  const color = state === 'online' || state === 'running' ? 'bg-success-solid' : state === 'recording' ? 'bg-recording animate-pulse' : 'bg-line-strong';
  return <span className={cx('inline-block w-2 h-2 rounded-full', color, className)} aria-hidden />;
}
// One vocabulary for every status the product shows, in sentence case. The database says
// 'completed' for two different things, so runs and tests have their own words: a run
// (or a batch) that completed has passed; a test whose recording completed is ready to run.
export const STATUS_LABEL: Record<string, string> = {
  passed: 'Passed', failed: 'Failed', warned: 'Passed with warnings', skipped: 'Not checked',
  completed: 'Passed', running: 'Running', queued: 'Queued',
  cancelled: 'Cancelled', canceled: 'Cancelled', pending: 'Pending', online: 'Online', offline: 'Offline',
};
export const TEST_STATUS_LABEL: Record<string, string> = { recording: 'Recording', paused: 'Recording paused', completed: 'Recorded' };
export type StatusKind = 'run' | 'test';
export function statusLabel(status: string | null | undefined, kind: StatusKind = 'run'): string {
  if (!status) return '—';
  const known = kind === 'test' ? TEST_STATUS_LABEL[status] : STATUS_LABEL[status];
  return known || status.charAt(0).toUpperCase() + status.slice(1).replace(/[_-]/g, ' ');
}
// `kind="test"` for a test's own state (Recording / Recording paused / Recorded); everything else is a
// run, a batch or a step.
export function StatusBadge({ status, className, title, label, kind = 'run' }: { status: string | null | undefined; className?: string; title?: string; label?: string; kind?: StatusKind }) {
  const s = status || '';
  const tone: Tone = kind === 'test' ? (s === 'recording' ? 'danger' : s === 'paused' ? 'warning' : s === 'completed' ? 'success' : 'neutral') : runStatusTone(s);
  const live = s === 'running' || s === 'recording' || s === 'queued';
  return <Badge tone={tone} pill className={className} title={title}><span aria-hidden className={cx('w-1.5 h-1.5 rounded-full bg-current', live && 'animate-pulse')} />{label ?? statusLabel(s, kind)}</Badge>;
}
export function runStatusTone(status: string): Tone {
  if (status === 'passed' || status === 'completed') return 'success';
  if (status === 'failed') return 'danger';
  if (status === 'warned' || status === 'paused') return 'warning';
  if (status === 'running' || status === 'recording' || status === 'queued') return 'info';
  return 'neutral';
}

// A test that came from code and has no check left is never shown as passed: its steps could
// be done, and nothing was verified (the API marks it `no_checks`).
export const NOTHING_CHECKED = 'Nothing checked';
export const NOTHING_CHECKED_WHY = 'Every step could be done, but nothing is checked: it cannot fail when the page is wrong. Add a check on the test\'s page or in the recorder.';
// Nor one that passed because the only steps that failed carry a known fault (backend
// lib/expectedFailure.js; the API marks it `known_fault`): amber, "Known fault".
export const KNOWN_FAULT = 'Passed with a known issue';
// Why, in one sentence (lib/knownFault.ts): it says "turns red on the day they pass" only of a run whose
// steps must fail; a test whose code says a pass is fine too stays green.
export { KNOWN_FAULT_WHY, KNOWN_FAULT_MAY_PASS_WHY, knownFaultWhy } from '../lib/knownFault';
import { knownFaultWhy as knownFaultWhyOf } from '../lib/knownFault';
// Nor one where a step that only warns failed: the run's own page says "Passed with warnings", so
// every list says it too (review round three, D1: the runs list said "Passed" for such a run).
export const PASSED_WITH_WARNINGS = 'Passed with warnings';
export const PASSED_WITH_WARNINGS_WHY = 'Every step that must pass did. A step that only warns did not: open the run to see which.';
type ShownRun = { status: string; no_checks?: boolean; known_fault?: unknown; warned_count?: number | null; /** a person stopped it */ stopped_at?: string | null };
/** A run a person ended before it was over: neither passed nor failed. */
export const STOPPED = 'Stopped';
const hasWarnings = (run: ShownRun) => (run.warned_count ?? 0) > 0;
/** The colour a run is drawn in: 'warned' (amber) for a run that passed with a known issue, checked nothing, or passed with warnings. */
export function shownRunStatus(run: ShownRun): string { return run.status === 'completed' && (run.no_checks || run.known_fault || hasWarnings(run)) ? 'warned' : run.status; }
/** The one verdict of a run, as its own page says it (lib/runTrace.ts runVerdict has the same order). */
export function runLabel(run: ShownRun): string { return run.stopped_at ? STOPPED : run.status === 'completed' && run.known_fault ? KNOWN_FAULT : run.status === 'completed' && run.no_checks ? NOTHING_CHECKED : run.status === 'completed' && hasWarnings(run) ? PASSED_WITH_WARNINGS : statusLabel(run.status); }
/** Why an amber run is amber, in one sentence (a tooltip); undefined for any other run. */
export function runWhy(run: ShownRun): string | undefined {
  if (run.status !== 'completed') return undefined;
  if (run.known_fault) return knownFaultWhyOf(run);
  if (run.no_checks) return NOTHING_CHECKED_WHY;
  if (hasWarnings(run)) return PASSED_WITH_WARNINGS_WHY;
  return undefined;
}
/** It checked nothing (and is not a known fault): what an amber run is when it is not one. */
export function checkedNothing(run: ShownRun): boolean { return run.status === 'completed' && !!run.no_checks && !run.known_fault; }

// ---------- Layout ----------
// Every routed page sits in one of two frames: `wide` for lists and results, `narrow`
// for forms and settings. The shell already pads the main area, so pages add no padding.
export function Page({ width = 'wide', className, children }: { width?: 'wide' | 'narrow'; className?: string; children: ReactNode }) {
  return <div className={cx('mx-auto', width === 'narrow' ? 'max-w-4xl' : 'max-w-7xl', className)}>{children}</div>;
}
// Browser tab title: "Run results · Replayable".
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    const prev = document.title;
    document.title = title ? `${title} · ${BRAND_NAME}` : BRAND_NAME;
    return () => { document.title = prev; };
  }, [title]);
}
// The few app pages search engines may show (sign-in, sign-up, legal; nginx says noindex
// for the rest): their own title, description and canonical address instead of the shell's
// bare "Replayable", which Google listed for all of them.
export function usePublicPageHead(title: string, description: string, enabled = true) {
  usePageTitle(enabled ? title : null);
  useEffect(() => {
    if (!enabled) return;
    const set = (sel: string, make: () => HTMLElement, attr: string, value: string) => {
      let el = document.head.querySelector(sel) as HTMLElement | null;
      const added = !el;
      if (!el) { el = make(); document.head.appendChild(el); }
      const prev = el.getAttribute(attr);
      el.setAttribute(attr, value);
      return () => { if (added) el!.remove(); else if (prev !== null) el!.setAttribute(attr, prev); };
    };
    const undo = [
      set('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' }), 'content', description),
      set('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }), 'href', window.location.origin + window.location.pathname),
    ];
    return () => undo.forEach(u => u());
  }, [description, enabled]);
}
export function PageHeader({ title, meta, actions, breadcrumb }: { title: ReactNode; meta?: ReactNode; actions?: ReactNode; breadcrumb?: ReactNode }) {
  return (
    <div className="mb-6 qa-fade-up">
      {breadcrumb && <div className="text-xs text-muted mb-1.5">{breadcrumb}</div>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-ink truncate">{title}</h1>
          {meta && <div className="text-sm text-muted mt-1">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('bg-card border border-line rounded-lg shadow-sm', className)}>{children}</div>;
}
export function Section({ title, description, actions, children, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('bg-card border border-line rounded-lg shadow-sm', className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-line">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
            {description && <p className="text-xs text-muted mt-0.5">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
export function Callout({ tone = 'info', title, children, className }: { tone?: Tone; title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-lg border px-3.5 py-2.5 text-sm', TONE[tone], className)}>
      {title && <div className="font-semibold mb-0.5">{title}</div>}
      <div className="text-[13px] leading-snug">{children}</div>
    </div>
  );
}
export function EmptyState({ icon, title, hint, action, className }: { icon?: ReactNode; title: ReactNode; hint?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center py-12 px-4', className)}>
      {icon && <div className="mb-3 grid place-items-center w-11 h-11 rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 [&>svg]:w-5 [&>svg]:h-5">{icon}</div>}
      <div className="text-sm font-semibold text-ink">{title}</div>
      {hint && <div className="text-[13px] text-muted mt-1 max-w-sm">{hint}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ---------- Tables ----------
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('overflow-x-auto border border-line rounded-lg bg-card shadow-sm', className)}>
      <table className="w-full text-sm">{children}</table>
    </div>
  );
}
export function THead({ children, className }: { children: ReactNode; className?: string }) {
  return <thead className={cx('bg-raised/60 text-xs text-muted border-b border-line', className)}>{children}</thead>;
}
export function TH({ children, className, align = 'left' }: { children?: ReactNode; className?: string; align?: 'left' | 'right' | 'center' }) {
  return <th className={cx('px-3 py-2.5 font-medium', align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left', className)}>{children}</th>;
}
export function TR({ children, className, tone }: { children: ReactNode; className?: string; tone?: Tone }) {
  return <tr className={cx('border-t border-line first:border-t-0 transition-colors hover:bg-raised/50', tone === 'danger' && 'bg-danger-bg/60', tone === 'warning' && 'bg-warning-bg/60', className)}>{children}</tr>;
}
export function TD({ children, className, align = 'left', mono }: { children?: ReactNode; className?: string; align?: 'left' | 'right' | 'center'; mono?: boolean }) {
  return <td className={cx('px-3 py-2.5 text-ink align-middle', mono && 'font-mono text-xs', align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left', className)}>{children}</td>;
}

// ---------- Segmented control ----------
export function Segmented<T extends string>({ value, options, onChange, className }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx('inline-flex p-0.5 bg-raised border border-line rounded-lg', className)} role="tablist">
      {options.map(o => (
        <button key={o.value} role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)}
          className={cx('px-3 h-7 text-xs font-medium rounded-md transition-colors', o.value === value ? 'bg-card text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Dialogs ----------
// A modal dialog's keyboard manners, for a box that is not the confirm dialog: Escape
// closes it, focus moves into it when it opens, Tab stays inside it, and focus goes back
// to where it was when it closes. Put the returned ref on the element with role="dialog"
// (give it tabIndex={-1} and aria-modal="true").
export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const box = ref.current;
    const focusable = () => Array.from(box?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') || []);
    (focusable()[0] || box)?.focus();
    const onKey = (e: KeyboardEvent) => {
      // A confirm dialog opened from this one is on top: the key is its own.
      const top = document.querySelector('[role="alertdialog"]');
      if (top && top !== box) return;
      if (e.key === 'Escape') { close.current(); return; }
      if (e.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0]; const last = items[items.length - 1];
      const inside = !!box?.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, []);
  return ref;
}

// ---------- Lists: search, filter, paging ----------
export const PAGE_SIZE = 25;
// Client-side paging over an already filtered and sorted list. `resetKey` is whatever the
// list depends on (search text, filter, sort): a change goes back to the first page.
export function usePaging<T>(rows: T[], resetKey: string, size: number = PAGE_SIZE) {
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [resetKey]);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages - 1);
  const start = current * size;
  return { page: current, pages, setPage, rows: rows.slice(start, start + size), from: rows.length ? start + 1 : 0, to: Math.min(rows.length, start + size), total: rows.length };
}
export function Pager({ paging, noun, className }: { paging: { page: number; pages: number; setPage: (p: number) => void; from: number; to: number; total: number }; noun: string; className?: string }) {
  if (paging.total === 0) return null;
  return (
    <nav className={cx('flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-muted', className)} aria-label={`${noun} pages`}>
      <span>{paging.from}–{paging.to} of {paging.total} {noun}</span>
      {paging.pages > 1 && (
        <span className="flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={paging.page === 0} onClick={() => paging.setPage(paging.page - 1)}>Previous</Button>
          <span>Page {paging.page + 1} of {paging.pages}</span>
          <Button size="sm" variant="secondary" disabled={paging.page >= paging.pages - 1} onClick={() => paging.setPage(paging.page + 1)}>Next</Button>
        </span>
      )}
    </nav>
  );
}
// The row of controls above a list: a search box, then filters and sorting.
export function ListToolbar({ search, onSearch, placeholder, children, className }: { search: string; onSearch: (v: string) => void; placeholder: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-2 mb-3', className)}>
      <Input type="search" value={search} onChange={e => onSearch(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="max-w-xs" />
      {children}
    </div>
  );
}

export { cx };
