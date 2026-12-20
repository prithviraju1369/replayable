import { useState, type ReactNode } from 'react';
import { Figma, Trash2, ChevronDown, ChevronRight } from 'lucide-react';
import { Button, IconButton, cx } from '../../ui';
import { ThingTicks } from './ThingTicks';
import { designName, effectiveThings, figmaFileLine, figmaLinkOf, choiceSaid, hasOwnThings, lastRunLine, partsOfCheck, setPartOff, setFirstSelector, toggleThing, withOwnThings, withoutOwnThings } from '../../lib/designThings';

function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled: boolean; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className="w-11 h-11 shrink-0 flex items-center justify-center disabled:opacity-50">
      <span aria-hidden className={cx('w-9 h-5 rounded-full p-0.5 flex items-center transition-colors', on ? 'bg-brand-600 justify-end' : 'bg-line-strong justify-start')}>
        <span className="w-4 h-4 rounded-full bg-card shadow-sm" />
      </span>
    </button>
  );
}

// One design check of the test: the design it names, the parts of the page it is compared with (each can be
// switched off) and what is compared. The selector stays editable behind "Technical details".
export function DesignCard({ anchorId, step, vcd, testChoice, readOnly, lastAnswer, onSave, onDelete, selectorEditor }: {
  anchorId?: string;
  step: number;
  vcd: any;
  testChoice: string[] | null | undefined;
  readOnly: boolean;
  /** The step's result in the last run (`visual_comparison`). */
  lastAnswer: any;
  /** Saves the whole check data. */
  onSave: (next: any) => void;
  onDelete?: () => void;
  /** The existing editor of a selector (kept in the test page). */
  selectorEditor: (value: string, onSave: (v: string) => void) => ReactNode;
}) {
  const [changing, setChanging] = useState(false);
  const [technical, setTechnical] = useState(false);
  // "Untick all" empties the ticks on the screen only: a design must compare something, so nothing
  // is saved until the first thing is ticked again (one design set to "Font size only" took 14
  // clicks in the review of 2026-12-21).
  const [cleared, setCleared] = useState(false);
  const parts = partsOfCheck(vcd);
  const { things, choice } = effectiveThings(vcd, testChoice);
  const link = figmaLinkOf(vcd);
  const name = designName(vcd);
  const last = lastRunLine(lastAnswer);
  const own = hasOwnThings(vcd);

  return (
    <div id={anchorId} className={cx('scroll-mt-24 min-w-0 rounded-xl border border-line bg-card p-4 flex flex-col gap-3', changing && 'col-span-full')} data-testid="design-card">
      <div className="flex items-center gap-3">
        <span className="grid place-items-center w-7 h-7 rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100 shrink-0 text-xs font-semibold tabular-nums" title={`Step ${step}`} aria-label={`Step ${step}`}>{step}</span>
        <span aria-hidden className="grid place-items-center w-11 h-9 rounded-md border border-line bg-raised text-subtle shrink-0"><Figma className="w-4 h-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-ink break-words">{name}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
            <span className="break-words min-w-0">{figmaFileLine(vcd?.figmaFileName)}</span>
            {link && <a href={link} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline font-medium whitespace-nowrap">Open in Figma</a>}
          </div>
        </div>
        {!readOnly && onDelete && <IconButton size="sm" tone="danger" label={`Delete step ${step}`} onClick={onDelete}><Trash2 /></IconButton>}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">On the page</span>
        {parts.map(p => {
          const text = p.elementLabel || '';
          return (
            <div key={p.key} className="flex items-center justify-between gap-2 pl-3 rounded-lg border border-line bg-raised" data-testid="design-part">
              <span className={cx('min-w-0 py-2 text-[13px] break-words', p.off ? 'text-muted' : 'text-ink', !text && 'font-mono text-xs')}>{text || p.elementSelector || 'A part of the page'}</span>
              <Switch on={!p.off} disabled={readOnly} label={`Compare ${text || p.elementSelector || 'this part'}`} onChange={on => onSave(setPartOff(vcd, p.key, !on))} />
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="flex-1 basis-40 text-[13px] leading-snug text-muted" data-testid="design-compares">Compares <span className="font-semibold text-ink">{choiceSaid(things, choice)}</span></span>
        {!readOnly && <Button variant="secondary" size="sm" aria-expanded={changing} onClick={() => setChanging(v => !v)}>{changing ? 'Close' : 'Change'}</Button>}
      </div>
      {last && <p className="text-xs text-muted -mt-1" data-testid="design-last-run">{last}</p>}

      {changing && (
        <div className="space-y-3 border-t border-line pt-3" data-testid="design-things">
          <p className="text-xs text-muted">{cleared ? 'Tick what this design should compare. Nothing changes until you tick one.' : 'Ticking here changes this design only.'}</p>
          <ThingTicks selected={cleared ? [] : things} label={`What ${name} compares`} onToggle={id => {
            if (cleared) { setCleared(false); onSave(withOwnThings(vcd, [id])); return; }
            const next = toggleThing(things, id); if (next) onSave(withOwnThings(vcd, next));
          }} />
          {/* "Done" first: the buttons after it come and go with what is ticked, and a button
              that moves under the pointer gets the click meant for another. */}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { setCleared(false); setChanging(false); }}>Done</Button>
            {!cleared && things.length > 1 && <Button variant="secondary" size="sm" onClick={() => setCleared(true)}>Untick all</Button>}
            {own && <Button variant="secondary" size="sm" onClick={() => onSave(withoutOwnThings(vcd))}>Use the test’s choice</Button>}
          </div>
        </div>
      )}

      <div>
        <button type="button" onClick={() => setTechnical(v => !v)} aria-expanded={technical} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
          {technical ? <ChevronDown className="w-3.5 h-3.5" aria-hidden /> : <ChevronRight className="w-3.5 h-3.5" aria-hidden />}Technical details
        </button>
        {technical && (
          <div className="mt-2 space-y-2 rounded-lg border border-line bg-raised p-3 text-xs" data-testid="design-technical">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><span className="text-muted">Design id</span><div className="mt-0.5 font-mono text-ink break-all">{vcd?.figmaNodeId || '-'}</div></div>
              <div><span className="text-muted">File key</span><div className="mt-0.5 font-mono text-ink break-all">{vcd?.figmaFileKey || '-'}</div></div>
            </div>
            <div>
              <span className="text-muted">First part of the page: selector</span>
              <div className="mt-0.5">{readOnly ? <span className="font-mono text-ink break-all">{parts[0]?.elementSelector || '-'}</span> : selectorEditor(parts[0]?.elementSelector || '', v => onSave(setFirstSelector(vcd, v)))}</div>
            </div>
            {parts.slice(1).length > 0 && (
              <div>
                <span className="text-muted">The other parts</span>
                <ul className="mt-0.5 space-y-0.5">{parts.slice(1).map(p => <li key={p.key} className="font-mono text-ink break-all">{p.elementSelector || '-'}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
