import { Select } from '../../ui';

// A step that came from code, when what the code names is on the page several times: which of
// them it is. (A recorded step names one element by itself and needs no such choice.)
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const MOST = 20;

export function WhichOne({ value, disabled, onSave }: { value: number | null; disabled?: boolean; onSave: (nth: number | null) => void }) {
  const numbers = Array.from({ length: MOST }, (_, i) => i);
  if (value != null && value >= MOST) numbers.push(value);
  return (
    <div>
      <Select className="w-64 max-w-full" aria-label="Which one, when there are several" disabled={disabled} value={value ?? ''} onChange={e => onSave(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">As the code says: no number</option>
        {numbers.map(n => <option key={n} value={n}>The {ordinal(n + 1)} on the page</option>)}
        <option value={-1}>The last on the page</option>
      </Select>
      <p className="mt-1 text-xs text-subtle">{value == null ? 'If the page has several like it, choose which one this step is about.' : 'Counted anew in every run, from the top of the page.'}</p>
    </div>
  );
}
