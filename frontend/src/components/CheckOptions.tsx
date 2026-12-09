// Editors for what a design check compares and which sides a padding check measures (the
// test page), and the line on a run's design check saying what was compared and left out.
import { useEffect, useState } from 'react';
import { Input, cx } from '../ui';
import { DESIGN_GROUPS, DEFAULT_DESIGN_GROUPS, PADDING_SIDES, storedDesignGroups, toggleDesignGroup, designGroupList, type DesignGroup, type PaddingSide } from '../lib/checkOptions';

// One tick per property group. A check from before the choice existed has nothing stored:
// it compares everything, with size and spacing reported for information only, and the
// ticks then show what counts. The first change stores a choice.
export function CompareGroupsEditor({ value, onChange, disabled = false }: { value: unknown; onChange: (groups: DesignGroup[]) => void; disabled?: boolean }) {
  const stored = storedDesignGroups(value);
  const chosen = stored ?? DEFAULT_DESIGN_GROUPS;
  return (
    <div data-testid="compare-groups">
      <div className="text-xs text-brand-700">What to compare</div>
      <div className="flex flex-wrap gap-1.5 mt-1">
        {DESIGN_GROUPS.map(g => {
          const on = chosen.includes(g.id);
          const last = on && chosen.length === 1;
          return (
            <label key={g.id} title={last ? 'A check compares at least one group' : g.hint}
              className={cx('inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded border', on ? 'border-brand-300 bg-card text-brand-800' : 'border-line bg-card text-muted', disabled || last ? 'cursor-default' : 'cursor-pointer')}>
              <input type="checkbox" checked={on} disabled={disabled || last}
                onChange={() => { const next = toggleDesignGroup(chosen, g.id); if (next) onChange(next); }} />
              {g.label}
            </label>
          );
        })}
      </div>
      <p className="text-xs text-muted mt-1.5">
        {stored
          ? 'Only the ticked groups are compared, and every one of them counts toward the result.'
          : 'This check compares everything: colour, typography and border count toward the result, size and spacing are shown for information. Change a tick to choose.'}
        {chosen.some(g => g === 'size' || g === 'spacing') && stored && ' Size and spacing change with the window, so they can fail on another screen size.'}
      </p>
    </div>
  );
}

// The sides of a padding check: a tick and a distance per side. At least one side stays.
export function PaddingSidesEditor({ expected, onChange }: { expected: Partial<Record<PaddingSide, number | null>> | null | undefined; onChange: (next: Partial<Record<PaddingSide, number>>) => void }) {
  const current: Partial<Record<PaddingSide, number>> = {};
  for (const side of PADDING_SIDES) { const v = expected?.[side]; if (v != null && Number.isFinite(Number(v))) current[side] = Number(v); }
  const count = Object.keys(current).length;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5" data-testid="padding-sides">
      {PADDING_SIDES.map(side => (
        <PaddingSideField key={side} side={side} value={current[side]} only={count === 1 && current[side] != null}
          onSet={(px) => onChange({ ...current, [side]: px })}
          onRemove={() => { const next = { ...current }; delete next[side]; onChange(next); }} />
      ))}
    </div>
  );
}

function PaddingSideField({ side, value, only, onSet, onRemove }: { side: PaddingSide; value: number | undefined; only: boolean; onSet: (px: number) => void; onRemove: () => void }) {
  const on = value != null;
  const [text, setText] = useState(on ? String(value) : '');
  useEffect(() => { setText(value != null ? String(value) : ''); }, [value]);
  const commit = () => {
    const px = Number(text);
    if (text.trim() === '' || !Number.isFinite(px)) { setText(on ? String(value) : ''); return; }
    if (px !== value) onSet(px);
  };
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <label className={cx('inline-flex items-center gap-1.5 capitalize', only ? 'cursor-default' : 'cursor-pointer')} title={only ? 'A padding check measures at least one side' : undefined}>
        <input type="checkbox" checked={on} disabled={only} aria-label={`Check the ${side} side`}
          onChange={() => { if (on) onRemove(); else onSet(Number(text) || 0); }} />
        {side}
      </label>
      {on && (
        <>
          <Input value={text} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            inputMode="numeric" aria-label={`Expected ${side} padding in pixels`} className="w-16 h-7 px-2 text-xs font-mono" />
          <span>px</span>
        </>
      )}
    </span>
  );
}

// On a run's design check: which groups were compared and which were left out. Nothing for
// a check without a choice (it compared everything, as it always did).
export function ComparedGroupsNote({ comparison }: { comparison: { groupsCompared?: string[]; groupsSkipped?: string[]; skippedProperties?: string[] } | null | undefined }) {
  const compared = comparison?.groupsCompared;
  if (!Array.isArray(compared) || compared.length === 0) return null;
  const skipped = comparison?.groupsSkipped || [];
  const properties = comparison?.skippedProperties || [];
  return (
    <div className="px-5 py-2 border-b bg-raised text-xs text-muted" data-testid="compared-groups">
      <span className="text-ink font-medium">Compared:</span> {designGroupList(compared)}.
      {skipped.length > 0 && (
        <> <span className="text-ink font-medium">Left out:</span> <span title={properties.length ? `Not looked at: ${properties.join(', ')}` : undefined}>{designGroupList(skipped)}</span>.</>
      )}
    </div>
  );
}
