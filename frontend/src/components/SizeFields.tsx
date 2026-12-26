// The controls of a size rule ("height is less than 100 % of the window's height"): in "Add step" and on the test page.
import { Input, Select } from '../ui';
import type { ElementRule } from '../lib/stepWords.js';
import { SIZE_NAMES, SIZE_OPS, sizeAgainst, windowSideOf, withAgainst, withOther, chosenOf, type OtherElements } from '../lib/sizeRule';

export function SizeFields({ rule, onChange, remembered = [], others, small = false }: { /** the elements the test uses, to compare with one of them */ others?: OtherElements; rule: ElementRule; onChange: (rule: ElementRule) => void; /** names the steps before this one remember */ remembered?: string[]; small?: boolean }) {
  const against = sizeAgainst(rule), chosen = chosenOf(others, rule.other), size = small ? '!w-auto text-xs' : '!w-auto max-w-full text-sm';
  const names = [...new Set([...remembered, ...(against !== 'window' && against !== 'pixels' && against !== 'element' ? [against] : [])])];
  return (
    <span className="flex flex-wrap items-center gap-1.5" data-testid="size-fields">
      <Select value={rule.name || 'height'} onChange={e => onChange({ ...rule, name: e.target.value })} aria-label="Which measure" className={size}>{SIZE_NAMES.map(n => <option key={n.value} value={n.value}>{n.label}</option>)}</Select>
      <Select value={rule.op || 'equals'} onChange={e => onChange({ ...rule, op: e.target.value })} aria-label="How it should compare" className={size}>{SIZE_OPS.map(o => <option key={o.op} value={o.op}>{o.label}</option>)}</Select>
      <Select value={against === 'element' && chosen ? `of:${chosen}` : against} onChange={e => { const id = e.target.value.match(/^of:(.*)$/)?.[1], other = id ? others?.find(id) : null; if (e.target.value === 'element') return; onChange(other ? withOther(rule, other) : withAgainst(rule, e.target.value)); }} aria-label="Compared with" className={size}>
        <option value="window">the window’s {windowSideOf(rule.name)}</option>
        <option value="pixels">a number of pixels</option>
        {names.length > 0 && <optgroup label="Remembered earlier">{names.map(n => <option key={n} value={n}>{n}</option>)}</optgroup>}
        {against === 'element' && !chosen && <option value="element">that of {rule.other?.target || 'another element'}</option>}
        {others && others.choices.length > 0 && <optgroup label="The same of another element of this test">{others.choices.map(o => <option key={o.id} value={`of:${o.id}`}>{o.label.replace(/^(.*) \(used in step (\d+)\)$/s, (_, what: string, n: string) => `step ${n}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`)}</option>)}</optgroup>}
      </Select>
      {against === 'window' && <span className="inline-flex items-center gap-1.5"><Input type="number" min={1} max={1000} value={'percent' in rule ? rule.percent ?? '' : 100} onChange={e => onChange({ ...rule, percent: e.target.value === '' ? undefined : Number(e.target.value) })} aria-label="How much of the window, in percent" className={small ? '!w-20 text-xs' : '!w-20 text-sm'} /><span className={small ? 'text-xs text-muted' : 'text-sm text-muted'}>% of it</span></span>}
      {against === 'pixels' && <span className="inline-flex items-center gap-1.5"><Input value={String(rule.value ?? '')} placeholder="600" onChange={e => onChange({ ...rule, value: e.target.value })} aria-label="What you expect" className={small ? '!w-24 text-xs' : '!w-24 text-sm'} /><span className={small ? 'text-xs text-muted' : 'text-sm text-muted'}>pixels</span></span>}
    </span>
  );
}
