// What to save of an element, in groups (lib/rememberStep.ts KEEPS), and what a choice still asks: in "Add step" and on the test page.
import { Select } from '../ui';
import { KEEPS, KEEP_NAMES } from '../lib/rememberStep';
import { chosenOf, type OtherElements } from '../lib/sizeRule';
import type { OtherElement } from '../lib/stepWords.js';

const GROUPS = [...new Set(KEEPS.map(k => k.group))];
export function KeepSelect({ value, onChange, id, label, className, other }: { value: string; onChange: (keep: string) => void; id?: string; label: string; className?: string; /** a choice only this step has, as it is said */ other?: string }) {
  return (
    <Select id={id} value={value} aria-label={label} onChange={e => onChange(e.target.value)} className={className}>
      {GROUPS.map(g => <optgroup key={g} label={g}>{KEEPS.filter(k => k.group === g).map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</optgroup>)}
      {other && <option value="other">{other}</option>}
    </Select>
  );
}

/** What a choice asks beside itself: a name of an attribute or a style, or the other element of a gap. */
export interface KeepMore { called: string; other?: OtherElement; side?: 'down' | 'across' }
export function KeepMoreFields({ keep, more, onChange, others, small = false }: { keep: string; more: KeepMore; onChange: (more: KeepMore) => void; others?: OtherElements; small?: boolean }) {
  const size = small ? '!w-auto max-w-full text-xs' : 'w-full text-sm';
  const chosen = chosenOf(others, more.other), named = KEEP_NAMES[keep], hint = KEEPS.find(k => k.value === keep)?.hint;
  return (
    <div className="space-y-2">
      {named && <input value={more.called} placeholder={named.example} aria-label={named.label} spellCheck={false} onChange={e => onChange({ ...more, called: e.target.value })}
        className={`${small ? 'w-40 px-2 py-1 text-xs' : 'w-full px-3 py-2 text-sm'} border rounded-md font-mono outline-none focus:ring-2 focus:ring-brand-300`} />}
      {keep === 'gap' && (
        <>
          <Select value={chosen || (more.other ? 'element' : '')} aria-label="The other element" onChange={e => { const other = others?.find(e.target.value); if (other) onChange({ ...more, other }); }} className={size}>
            {chosen ? null : more.other ? <option value="element">{more.other.target}</option> : <option value="" disabled>Choose the other element…</option>}
            {(others?.choices || []).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </Select>
          <Select value={more.side || 'down'} aria-label="Which way the gap is measured" onChange={e => onChange({ ...more, side: e.target.value as 'down' | 'across' })} className={size}>
            <option value="down">one above the other</option>
            <option value="across">side by side</option>
          </Select>
        </>
      )}
      {hint && <p className="text-xs text-subtle" data-testid="keep-hint">{hint}</p>}
    </div>
  );
}
