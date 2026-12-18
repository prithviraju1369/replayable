// A dropdown you can type in: for lists that grow, such as projects and tests (owner 2026-12-18:
// "as the projects and tests grow, the dropdown would look completely bad"). It looks like Select
// when closed. Open, it has a search box (when the list is longer than a few items), the items under
// their group (a project), the ones used last first, and works from the keyboard: arrows, Enter,
// Escape. The list is drawn on top of the page (a portal placed by lib/menuPlace), like Menu.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { CONTROL, cx } from './index';
import { menuPlace } from '../lib/menuPlace';
import { pickGroups, remember, matches, RECENT, type PickItem } from '../lib/pick';

export type { PickItem };
const SEARCH_FROM = 8;
const MAX_HEIGHT = 420;   // a search box once the list is longer than this

const readRecent = (key?: string): string[] => { try { return key ? JSON.parse(localStorage.getItem(`qa:pick:${key}`) || '[]') : []; } catch { return []; } };

export function Picker({ value, items, onChange, label, placeholder = 'Choose…', searchPlaceholder = 'Type to find', recentKey, disabled, className, testId, emptyText = 'Nothing matches what you typed.' }: {
  value: string; items: PickItem[]; onChange: (value: string) => void;
  /** Read out to screen readers (the visible label is the Field around it). */
  label: string;
  placeholder?: string; searchPlaceholder?: string;
  /** Remembers the last choices under this name, and lists them first. */
  recentKey?: string;
  disabled?: boolean; className?: string; testId?: string; emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight: number; width: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const id = useId();
  const chosen = items.find(i => i.value === value);
  const searchable = items.length > SEARCH_FROM;
  const { groups, shown, more } = useMemo(() => pickGroups(items, q, open ? readRecent(recentKey) : []), [items, q, open, recentKey]);

  const close = (focus = true) => { setOpen(false); setQ(''); if (focus) button.current?.focus(); };
  const choose = (item: PickItem) => {
    if (item.disabled) return;
    if (recentKey) try { localStorage.setItem(`qa:pick:${recentKey}`, JSON.stringify(remember(readRecent(recentKey), item.value))); } catch { /* private window */ }
    onChange(item.value); close();
  };
  // Opens on the chosen item.
  useEffect(() => { if (open) { const at = shown.findIndex(i => i.value === value && (shown.length < 2 || i.group !== RECENT)); setActive(at >= 0 ? at : 0); } }, [open]);
  useEffect(() => { if (open && q) setActive(0); }, [q]);
  useLayoutEffect(() => {
    if (!open) { setPlace(null); return; }
    const put = () => {
      const b = button.current?.getBoundingClientRect(), m = pop.current;
      if (!b || !m) return;
      const width = Math.min(Math.max(b.width, 288), 440, window.innerWidth - 16);
      const at = menuPlace(b, { width, height: Math.min(m.scrollHeight + 2, MAX_HEIGHT) }, { width: window.innerWidth, height: window.innerHeight }, 'left');
      // Never taller than it was placed for: opened upwards, a taller list would cover its own button.
      setPlace({ ...at, maxHeight: Math.min(at.maxHeight, MAX_HEIGHT), width });
    };
    put();
    window.addEventListener('resize', put); window.addEventListener('scroll', put, true);
    return () => { window.removeEventListener('resize', put); window.removeEventListener('scroll', put, true); };
  }, [open]);
  // Focus once it is placed: a hidden element (before it is measured) cannot take the focus.
  const placed = !!place;
  useEffect(() => { if (open && placed) (searchable ? input.current : list.current)?.focus({ preventScroll: true }); }, [open, placed]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { const t = e.target as Node; if (!button.current?.contains(t) && !pop.current?.contains(t)) close(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  useEffect(() => { list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active, open]);

  const key = (e: React.KeyboardEvent) => {
    const step = (d: number) => { e.preventDefault(); if (!shown.length) return; let n = active; for (let k = 0; k < shown.length; k++) { n = (n + d + shown.length) % shown.length; if (!shown[n].disabled) break; } setActive(n); };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(Math.max(0, shown.length - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) choose(shown[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    // Back on the button first: the browser's own Tab then goes on to the field after it (or before it).
    else if (e.key === 'Tab') { button.current?.focus(); setOpen(false); setQ(''); }
  };

  let index = -1;
  return (
    <span className={cx('relative inline-block max-w-full align-middle w-full', className)}>
      <button ref={button} type="button" disabled={disabled} data-testid={testId} aria-label={chosen ? `${label}: ${chosen.label}` : label}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? `${id}-list` : undefined}
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(o => !o); }}
        onKeyDown={e => { if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setOpen(true); } }}
        title={chosen ? (chosen.group ? `${chosen.label} · ${chosen.group}` : chosen.label) : undefined}
        className={cx(CONTROL, 'border-line-strong pr-8 text-left cursor-pointer disabled:cursor-not-allowed truncate')}>
        {chosen ? <>{chosen.label}{chosen.group && <span className="text-subtle"> · {chosen.group}</span>}</> : <span className="text-subtle">{placeholder}</span>}
      </button>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle" aria-hidden />
      {open && createPortal(
        <div ref={pop} onKeyDown={key} onClick={e => e.stopPropagation()}
          style={place ? { top: place.top, left: place.left, maxHeight: place.maxHeight, width: place.width } : { top: 0, left: 0, visibility: 'hidden', width: 288 }}
          className={cx('fixed z-[60] flex flex-col bg-card border border-line rounded-lg shadow-lg overflow-hidden', place && 'qa-fade-up')}>
          {searchable && (
            <div className="flex items-center gap-2 px-3 border-b border-line shrink-0">
              <Search className="w-4 h-4 text-subtle shrink-0" aria-hidden />
              <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder={searchPlaceholder} aria-label={`${label}: ${searchPlaceholder}`}
                role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={shown[active] ? `${id}-${active}` : undefined} aria-autocomplete="list"
                className="flex-1 min-w-0 h-9 text-sm bg-transparent text-ink placeholder:text-subtle focus:outline-none focus-visible:!shadow-none" />
            </div>
          )}
          <div ref={list} id={`${id}-list`} role="listbox" aria-label={label} tabIndex={searchable ? -1 : 0}
            aria-activedescendant={!searchable && shown[active] ? `${id}-${active}` : undefined}
            className="overflow-y-auto py-1 focus:outline-none focus-visible:!shadow-none">
            {groups.map((g, gi) => (
              <div key={`${g.name}-${gi}`} role="group" aria-label={g.name || undefined}>
                {g.name && <div className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-subtle truncate" aria-hidden>{g.name}</div>}
                {g.items.map(item => {
                  const at = ++index, isOn = item.value === value;
                  return (
                    <div key={`${g.name}-${item.value}`} id={`${id}-${at}`} data-index={at} role="option" aria-selected={isOn} aria-disabled={item.disabled || undefined}
                      onMouseMove={() => !item.disabled && at !== active && setActive(at)} onClick={() => choose(item)}
                      className={cx('flex items-start gap-2 px-3 py-1.5 text-sm', item.disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer', at === active && !item.disabled && 'bg-raised')}>
                      <Check className={cx('w-4 h-4 mt-0.5 shrink-0 text-brand-600', !isOn && 'invisible')} aria-hidden />
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-ink" title={item.label}>{item.label}</span>
                        {(item.note || (g.name === RECENT && item.group)) && <span className="block truncate text-xs text-subtle">{[g.name === RECENT ? item.group : null, item.note].filter(Boolean).join(' · ')}</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
            {!shown.length && <p className="px-3 py-3 text-sm text-muted">{q ? emptyText : 'Nothing to choose yet.'}</p>}
            {more > 0 && <p className="px-3 py-2 text-xs text-subtle border-t border-line">{more} more. Type to narrow the list.</p>}
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}

/** Chips to tick several of (projects of a batch plan). A long list gets a search box, the ticked ones
 * first, and shows a dozen until "Show all" is pressed, so it never grows into a wall of chips. */
export function PickMany({ items, chosen, onToggle, onClear, label, testId }: {
  items: PickItem[]; chosen: string[]; onToggle: (value: string) => void; onClear?: () => void; label: string; testId?: string;
}) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const long = items.length > SEARCH_FROM;
  const found = items.filter(i => matches(i, q));
  const ordered = [...found.filter(i => chosen.includes(i.value)), ...found.filter(i => !chosen.includes(i.value))];
  const FEW = 12;
  const shown = long && !all && !q ? ordered.slice(0, Math.max(FEW, chosen.length)) : ordered;
  const chip = (on: boolean) => cx('inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border cursor-pointer max-w-[16rem]', on ? 'bg-brand-100 text-brand-700 border-brand-300' : 'bg-raised text-muted border-line');
  return (
    <div data-testid={testId}>
      {long && (
        <div className="flex flex-wrap items-center gap-2 mb-1.5">
          <span className="relative inline-block w-56 max-w-full">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-subtle" aria-hidden />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a project" aria-label={`${label}: find`}
              className="w-full h-8 pl-8 pr-2 text-xs bg-card text-ink border border-line-strong rounded-md placeholder:text-subtle focus:outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-glow" />
          </span>
          <span className="text-xs text-muted">{chosen.length ? `${chosen.length} chosen` : 'None chosen'}</span>
          {chosen.length > 0 && onClear && <button type="button" onClick={onClear} className="text-xs text-brand-700 hover:underline">Clear</button>}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {shown.map(i => {
          const on = chosen.includes(i.value);
          return <button key={i.value} type="button" aria-pressed={on} className={chip(on)} onClick={() => onToggle(i.value)} title={i.label}>{on && <Check className="w-3 h-3 shrink-0" aria-hidden />}<span className="truncate">{i.label}</span></button>;
        })}
        {!shown.length && <span className="text-xs text-muted">Nothing matches what you typed.</span>}
        {shown.length < ordered.length && <button type="button" onClick={() => setAll(true)} className="text-xs text-brand-700 hover:underline px-1">Show all {ordered.length}</button>}
        {long && all && !q && ordered.length > FEW && <button type="button" onClick={() => setAll(false)} className="text-xs text-brand-700 hover:underline px-1">Show fewer</button>}
      </div>
    </div>
  );
}

/** A small "Find …" box over a long list (tick lists, lists of tests); nothing shown for a short one. */
export function FindBox({ value, onChange, count, placeholder, className }: { value: string; onChange: (v: string) => void; count: number; placeholder: string; className?: string }) {
  if (count <= SEARCH_FROM && !value) return null;
  return (
    <span className={cx('relative block', className)}>
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-subtle" aria-hidden />
      <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="w-full h-8 pl-8 pr-2 text-sm bg-card text-ink border border-line-strong rounded-md placeholder:text-subtle focus:outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-glow" />
    </span>
  );
}
export { matches };
