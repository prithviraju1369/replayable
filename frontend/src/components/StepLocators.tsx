import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { heldBack, LOCATOR_FIELDS, type LocatorField } from '../lib/selectorVariables';

/**
 * Every way a step finds its element (up to seven), each one to change, empty or add
 * ("Technical details" of the test page). `edit` draws one of them with its pencil.
 */
export function StepLocators({ step, editable, edit }: {
  step: { [K in LocatorField]?: string | null };
  editable: boolean;
  edit: (field: LocatorField, value: string, label: string, startOpen: boolean) => ReactNode;
}) {
  const [adding, setAdding] = useState<LocatorField | null>(null);
  const values = LOCATOR_FIELDS.map(f => step[f] || null);
  const out = heldBack(values);
  const free = LOCATOR_FIELDS.find((f, i) => i > 0 && !values[i]);
  // The first is always there to fill in; a new one stays until it is saved.
  const shown = LOCATOR_FIELDS.map((field, i) => ({ field, i })).filter(({ field, i }) => i === 0 || values[i] || field === adding);
  return (
    <div data-testid="step-locators">
      <ol className="space-y-1">
        {shown.map(({ field, i }) => (
          <li key={field} className="flex items-start gap-2">
            {shown.length > 1 && <span className="w-4 shrink-0 pt-0.5 text-right text-xs tabular-nums text-subtle" aria-hidden>{i + 1}</span>}
            <div className={`min-w-0 flex-1 ${out[i] ? 'opacity-60' : ''}`}>
              {edit(field, values[i] || '', i === 0 ? 'Edit what it acts on' : `Edit selector ${i + 1}`, field === adding && !values[i])}
            </div>
            {out[i] && <span className="shrink-0 pt-0.5 text-xs text-warning-fg" data-testid="locator-left-out">Not used</span>}
          </li>
        ))}
      </ol>
      {out.some(Boolean) ? (
        <p className="mt-1 text-xs text-warning-fg">Selector 1 has a variable, so a run leaves out the ones marked “Not used”: they still point at the recorded element. To use one, put the variable in it too.</p>
      ) : shown.length > 1 ? (
        <p className="mt-1 text-xs text-subtle">A run looks with all of them, and the first counts most. Save one empty to remove it.</p>
      ) : null}
      {editable && values[0] && free && !adding && (
        <button type="button" onClick={() => setAdding(free)} className="mt-1 inline-flex items-center gap-1 rounded text-xs text-brand-600 hover:underline outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          <Plus className="w-3 h-3" aria-hidden />Add a selector
        </button>
      )}
    </div>
  );
}
