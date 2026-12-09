// A scroll made with "Add step → Scroll" on the test page: its direction and how far, instead of the
// raw value (APP-SIDE.md 12). Saving them writes `by` (lib/stepLabels.ts scrollValue): from then on the
// step scrolls by that many pixels from where the page stands. A step stored before that scrolls to the
// top of the page, as it always has, and says so here; saving is how a person turns it on for it, so
// for such a step "Save" is there without a change.
import { useState } from 'react';
import { Button, Input, Select } from '../ui';
import { scrollMade, scrollValue } from '../lib/stepLabels';
import { SaveStep } from './SaveStep';

export function ScrollEditor({ value, onSave }: { value: string | null; onSave: (value: string) => void }) {
  const made = scrollMade(value);
  const [direction, setDirection] = useState<'down' | 'up'>(made?.direction ?? 'down');
  const [amount, setAmount] = useState(String(made?.amount ?? 300));
  if (!made) return null;
  const next = scrollValue(direction, amount);
  const changed = !made.by || direction !== made.direction || String(made.amount) !== String(parseInt(amount, 10));
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="scroll-editor">
      <p className="text-muted">
        {made.by
          ? 'Scrolls the page up or down by so many pixels from where it is. Change the direction or how far, then save.'
          : 'This step scrolls to the top of the page. To scroll by a distance instead, choose the direction and how far, then save.'}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-muted">
          Direction
          <Select value={direction} onChange={e => setDirection(e.target.value === 'up' ? 'up' : 'down')} className="!w-auto text-xs">
            <option value="down">Down</option>
            <option value="up">Up</option>
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-muted">
          How far (pixels)
          <Input type="number" min={0} value={amount} onChange={e => setAmount(e.target.value)} className="!w-24 text-xs" />
        </label>
        <SaveStep dirty={changed} onSave={() => onSave(next)} />
      </div>
    </div>
  );
}
