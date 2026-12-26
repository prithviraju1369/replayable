// "It says the same as another element": how the two texts compare, and which one (runner elementValues.js othersOf).
import { Select } from '../ui';
import type { ElementRule } from '../lib/stepWords.js';
import { chosenOf, withOther, type OtherElements } from '../lib/sizeRule';

const OPS: { op: string; label: string }[] = [
  { op: 'equals', label: 'is the same as' }, { op: 'notEquals', label: 'is not the same as' }, { op: 'contains', label: 'contains' }, { op: 'notContains', label: 'does not contain' },
  { op: 'numEquals', label: 'is the same number as' }, { op: 'gt', label: 'is a higher number than' }, { op: 'gte', label: 'is a number of at least' }, { op: 'lt', label: 'is a lower number than' }, { op: 'lte', label: 'is a number of at most' },
];
export function OtherTextFields({ rule, others, onChange, small = false }: { rule: ElementRule; others?: OtherElements; onChange: (rule: ElementRule) => void; small?: boolean }) {
  const chosen = chosenOf(others, rule.other), size = small ? '!w-auto max-w-full text-xs' : 'w-full text-sm';
  return (
    <span className={small ? 'flex flex-wrap items-center gap-1.5' : 'block space-y-2'} data-testid="other-text-fields">
      <Select value={rule.op || 'equals'} onChange={e => onChange({ ...rule, op: e.target.value })} aria-label="How its text should compare" className={size}>{OPS.map(o => <option key={o.op} value={o.op}>its text {o.label}</option>)}</Select>
      <Select value={chosen || (rule.other ? 'element' : '')} onChange={e => { const other = others?.find(e.target.value); if (other) onChange(withOther(rule, other)); }} aria-label="The other element" className={size}>
        {chosen ? null : rule.other ? <option value="element">{rule.other.target}</option> : <option value="" disabled>Choose the other element…</option>}
        {(others?.choices || []).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </Select>
    </span>
  );
}
