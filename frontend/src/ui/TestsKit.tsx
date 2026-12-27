// Pieces shared by the tests list and the test page: the icon of a step type, a dot strip
// of a test's recent runs, and a small dropdown menu that closes on Escape or a click away.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import {
  Globe, MousePointerClick, MousePointer2, TextCursorInput, ListChecks, Timer, ArrowDownUp, Keyboard,
  Pointer, SquareCheck, Upload, MessageSquare, Link2, Move, Eye, EyeOff, Type, Network, Ban,
  Database, Cookie, AppWindow, XSquare, Ruler, Image, CircleDot, ScanSearch, Accessibility, PanelTop, Bookmark, ListOrdered, HeartPulse, WifiOff, FileDown, Braces, ListTree, Replace, DatabaseZap, Repeat2, CornerDownLeft, HelpCircle, Images, Mail, Scale, Undo2,
} from 'lucide-react';
import { cx, runLabel, shownRunStatus } from './index';
import { formatDateTime, formatRelative } from '../lib/utils';
import { menuPlace } from '../lib/menuPlace';

const STEP_ICONS: Record<string, typeof Globe> = {
  navigate: Globe, click: MousePointerClick, dblclick: MousePointerClick, rightclick: MousePointer2,
  fill: TextCursorInput, select: ListChecks, wait: Timer, scroll: ArrowDownUp, press: Keyboard,
  hover: Pointer, check: SquareCheck, upload: Upload, dialog: MessageSquare, 'wait-for-url': Link2,
  drag: Move, 'drag-offset': Move,
  'assert-element-visible': Eye, 'assert-element-not-visible': EyeOff, 'assert-element-has': ScanSearch, 'assert-accessible': Accessibility,
  'assert-text-visible': Type, 'assert-text': Type, 'assert-text-not-visible': Type,
  'assert-url-contains': Link2, 'assert-page': PanelTop, 'remember': Bookmark, 'assert-list': ListOrdered, 'assert-page-health': HeartPulse, 'assert-looks-same': Images, 'assert-compare': Scale, 'set-offline': WifiOff, download: FileDown, 'api-call': Braces, 'run-test': ListTree, 'force-response': Replace, 'db-query': DatabaseZap, email: Mail, 'block-start': Repeat2, 'block-end': CornerDownLeft, condition: HelpCircle,
  'assert-network-request': Network, 'assert-network-not-called': Ban,
  'storage-snapshot': Database, 'assert-cookie': Cookie, 'assert-storage': Database,
  browser: AppWindow, element: Pointer, 'assert-browser': Cookie, 'assert-any': Scale,
  'switch-tab': AppWindow, 'close-tab': XSquare, history: Undo2,
  'visual-check': Image, 'spacing-check': Ruler,
};

export function StepIcon({ type, className }: { type: string | null | undefined; className?: string }) {
  const Icon = (type && STEP_ICONS[type]) || CircleDot;
  return <Icon className={className} aria-hidden />;
}

// ---------- Run history ----------
export interface HistoryRun { id: string; status: string; no_checks?: boolean; check_count?: number | null; known_fault?: unknown; outdated?: boolean; started_at: string | null; completed_at?: string | null; stopped_at?: string | null }

const RUN_DOT: Record<string, string> = {
  completed: 'bg-success-solid',
  warned: 'bg-warning-solid',
  failed: 'bg-danger-solid',
  running: 'bg-info-solid animate-pulse',
  queued: 'bg-info-solid/50',
};

/** The last `max` runs as dots, oldest on the left; each opens its run. Empty slots are
 *  drawn faint so every row lines up. */
export function RunHistory({ runs, max = 10, className, size = 'md' }: { runs: HistoryRun[]; max?: number; className?: string; size?: 'sm' | 'md' }) {
  const shown = runs.slice(0, max).reverse();
  const pad = Math.max(0, max - shown.length);
  const dot = size === 'sm' ? 'w-1.5 h-3' : 'w-2 h-4';
  return (
    <span className={cx('inline-flex items-center gap-[3px]', className)} aria-label={shown.length ? `Last ${shown.length} runs` : 'No runs yet'}>
      {Array.from({ length: pad }).map((_, i) => <span key={`pad-${i}`} className={cx(dot, 'rounded-sm bg-line')} aria-hidden />)}
      {shown.map(r => {
        const when = r.started_at || r.completed_at;
        const label = `${runLabel(r)}${when ? ` · ${formatRelative(when)} (${formatDateTime(when)})` : ''}`;
        return (
          <Link key={r.id} to={`/runs/${r.id}/results`} title={label} aria-label={label}
            className={cx(dot, 'rounded-sm transition-transform hover:scale-y-125 focus-visible:ring-2 focus-visible:ring-brand-300', RUN_DOT[shownRunStatus(r)] || 'bg-line-strong')} />
        );
      })}
    </span>
  );
}

// ---------- Menu ----------
/** A button that opens a list of actions under it. `align` says which edge the list
 *  lines up with. Items are plain buttons or links passed as children (use MenuItem).
 *  The list is drawn on top of the whole page (a portal with a fixed position), not inside
 *  the place the button is in: inside a list row it used to come out BEHIND the rows after
 *  it (each row is a layer of its own) and was cut off by the card around the list. */
export function Menu({ trigger, label, children, align = 'right', width = 'w-56', className, buttonClassName }: {
  trigger: ReactNode; label: string; children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'left' | 'right'; width?: string; className?: string; buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  // Measured once it is in the page (invisible until then), and again whenever the page
  // moves under it: the button it belongs to may scroll, or the window change size.
  useLayoutEffect(() => {
    if (!open) { setPlace(null); return; }
    const put = () => {
      const b = box.current?.getBoundingClientRect(), m = list.current;
      if (!b || !m) return;
      setPlace(menuPlace(b, { width: m.offsetWidth, height: m.scrollHeight + 2 }, { width: window.innerWidth, height: window.innerHeight }, align));
    };
    put();
    window.addEventListener('resize', put);
    window.addEventListener('scroll', put, true);
    return () => { window.removeEventListener('resize', put); window.removeEventListener('scroll', put, true); };
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !list.current?.contains(t)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className={cx('relative', className)} ref={box}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label}
        onClick={e => { e.stopPropagation(); setOpen(v => !v); }}
        className={buttonClassName}>
        {trigger}
      </button>
      {open && createPortal(
        // A menu whose items are plain children closes when one is chosen (it used to stay
        // open under the dialog an item opened); one built with `close` decides for itself.
        <div role="menu" ref={list} onClick={e => { e.stopPropagation(); if (typeof children !== 'function') close(); }}
          style={place ? { top: place.top, left: place.left, maxHeight: place.maxHeight } : { top: 0, left: 0, visibility: 'hidden' }}
          className={cx('fixed z-[60] py-1 overflow-y-auto bg-card border border-line rounded-lg shadow-lg', place && 'qa-fade-up', width)}>
          {typeof children === 'function' ? children(close) : children}
        </div>,
        document.body,
      )}
    </div>
  );
}

// `note`: one line under the name that says what the entry does, for an entry whose name alone does not
// ("Split test", "Run once per row": review 2026-12-07).
export function MenuItem({ icon, children, onClick, to, href, danger, disabled, hint, download, note }: {
  icon?: ReactNode; children: ReactNode; onClick?: () => void; to?: string; href?: string; danger?: boolean; disabled?: boolean; hint?: ReactNode; download?: boolean; note?: ReactNode;
}) {
  const cls = cx('w-full flex gap-2.5 px-3 py-1.5 text-sm text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed [&>svg]:w-4 [&>svg]:h-4 [&>svg]:shrink-0',
    note ? 'items-start [&>svg]:mt-0.5' : 'items-center', danger ? 'text-danger-fg hover:bg-danger-bg' : 'text-ink hover:bg-raised');
  const body = <>{icon}<span className="flex-1 min-w-0"><span className="block truncate">{children}</span>{note && <span className="block text-xs text-subtle whitespace-normal">{note}</span>}</span>{hint && <span className="text-xs text-subtle shrink-0">{hint}</span>}</>;
  if (to) return <Link role="menuitem" to={to} className={cls} onClick={onClick}>{body}</Link>;
  if (href) return <a role="menuitem" href={href} className={cls} onClick={onClick} download={download || undefined}>{body}</a>;
  return <button role="menuitem" type="button" className={cls} onClick={onClick} disabled={disabled}>{body}</button>;
}

/**
 * A menu line that is a choice with a state: a tick box that shows whether it is on (the usability
 * review of 2026-12-06, B8: lines that read like commands and changed their words when pressed). The
 * menu stays open, so the tick is seen to change.
 */
export function MenuCheck({ checked, children, onChange, disabled, hint }: { checked: boolean; children: ReactNode; onChange: (next: boolean) => void; disabled?: boolean; hint?: ReactNode }) {
  return (
    <button role="menuitemcheckbox" aria-checked={checked} type="button" disabled={disabled} onClick={() => onChange(!checked)}
      className="w-full flex items-start gap-2.5 px-3 py-1.5 text-sm text-left text-ink hover:bg-raised transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
      <span aria-hidden className={cx('mt-0.5 grid place-items-center w-4 h-4 shrink-0 rounded border', checked ? 'bg-brand-600 border-brand-600 text-white' : 'bg-card border-line-strong')}>
        {checked && <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.5l2.5 2.5 4.5-5.5" /></svg>}
      </span>
      <span className="flex-1 min-w-0">{children}{hint && <span className="block text-xs text-subtle">{hint}</span>}</span>
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-subtle">{children}</div>;
}
export function MenuDivider() {
  return <div className="my-1 border-t border-line" role="separator" />;
}
