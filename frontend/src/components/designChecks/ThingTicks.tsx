import { Check } from 'lucide-react';
import { cx } from '../../ui';
import { GROUP_IDS, GROUP_LABELS, THING_GROUPS, THING_LABELS, groupCount } from '../../lib/designThings';

export const SIZE_NOTE = 'Size and spacing change with the window: these can differ on another screen size.';
const LAST_TICK = 'At least one thing must stay ticked';

// One sub-card per group (Colour, Typography, …) with a tick for each thing it can compare. Used for the
// test's own choice and for one design's. The last tick cannot be removed. A wrapping grid: one card per
// row on a phone.
export function ThingTicks({ selected, onToggle, disabled = false, label }: {
  selected: string[];
  onToggle: (id: string) => void;
  disabled?: boolean;
  /** Names the set of ticks for a screen reader. */
  label: string;
}) {
  const sizeOrSpacing = [...THING_GROUPS.size, ...THING_GROUPS.spacing].some(id => selected.includes(id));
  return (
    <div className="space-y-2">
      <div role="group" aria-label={label} className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
        {GROUP_IDS.map(group => {
          const count = groupCount(selected, group);
          return (
            <div key={group} className="min-w-0 rounded-lg border border-line bg-card p-3 flex flex-col gap-2.5" data-testid={`things-${group}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">{GROUP_LABELS[group]}</span>
                <span className="text-xs text-muted tabular-nums">{count.on} of {count.of}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {THING_GROUPS[group].map(id => {
                  const on = selected.includes(id);
                  const last = on && selected.length === 1;
                  return (
                    <button key={id} type="button" aria-pressed={on} disabled={disabled || last} title={last ? LAST_TICK : undefined}
                      onClick={() => onToggle(id)}
                      className={cx('inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-[13px] font-medium transition-colors disabled:cursor-default',
                        on ? 'bg-brand-50 text-brand-700 border-brand-200' : 'bg-card text-muted border-line-strong hover:bg-raised')}>
                      {on && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />}{THING_LABELS[id]}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {sizeOrSpacing && <p className="text-xs text-muted" data-testid="size-note">{SIZE_NOTE}</p>}
    </div>
  );
}
