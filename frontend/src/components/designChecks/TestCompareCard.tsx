import { useState } from 'react';
import { Button } from '../../ui';
import { THING_IDS, testThings, toggleThing } from '../../lib/designThings';
import { ThingTicks } from './ThingTicks';

// "What this test compares": the things every design of the test is compared on, unless a design has
// its own choice. Saves at once on each tick; `null` is the standard set.
export function TestCompareCard({ choice, readOnly, onSave }: {
  /** `session.design_compare`: null = nobody chose. */
  choice: string[] | null | undefined;
  readOnly: boolean;
  onSave: (next: string[] | null) => void;
}) {
  // "Untick all" empties the ticks on the screen only; the first tick after it is what is saved.
  const [cleared, setCleared] = useState(false);
  // Every tick saves at once; "Saved" is said for a moment so that nobody looks for a Save button.
  const [justSaved, setJustSaved] = useState(false);
  const save = (next: string[] | null) => { onSave(next); setJustSaved(true); window.setTimeout(() => setJustSaved(false), 2500); };
  const selected = cleared ? [] : testThings(choice);
  const hasChoice = Array.isArray(choice) && choice.length > 0;
  return (
    <div className="rounded-xl border border-line bg-card p-4 sm:p-5 space-y-4" data-testid="test-compare">
      <div className="space-y-1.5">
        <h3 className="text-base font-semibold text-ink">What this test compares</h3>
        <p className="text-sm text-muted leading-relaxed">Tick what matters. Every design of this test compares these, unless you change it for one design below. Size and spacing are off to begin with: they change with the window.</p>
      </div>
      <ThingTicks selected={selected} disabled={readOnly} label="What this test compares" onToggle={id => {
        if (cleared) { setCleared(false); save([id]); return; }
        const next = toggleThing(selected, id); if (next) save(next);
      }} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-sm text-muted">{cleared ? 'Tick what to compare. Nothing changes until you tick one.' : <><span className="font-semibold text-ink tabular-nums">{selected.length} of {THING_IDS.length}</span> compared{justSaved ? <span className="ml-2 text-success-fg" role="status">Saved</span> : <span className="ml-2 text-subtle">Saves as you tick</span>}</>}</span>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            {!cleared && selected.length > 1 && <Button variant="secondary" onClick={() => setCleared(true)}>Untick all</Button>}
            {selected.length < THING_IDS.length && <Button variant="secondary" onClick={() => { setCleared(false); save([...THING_IDS]); }}>Tick all</Button>}
            {(hasChoice || cleared) && <Button variant="secondary" onClick={() => { setCleared(false); if (hasChoice) save(null); }}>Back to the standard set</Button>}
          </div>
        )}
      </div>
    </div>
  );
}
