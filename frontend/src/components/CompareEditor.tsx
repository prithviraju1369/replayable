// "Compare values…" (`assert-compare`) on the test page: the values the check compares, in
// the names they were given, and how they relate. WHICH values they are was chosen in the
// recorder by clicking them; here their names, the relation, and for numbers whether each
// is added or taken away can be changed, and a plain number can be added to the sum.
// The value is JSON { left, op, right: [value with sign…], as, dateOrder? } (runner compareCheck.js).
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import { compareSentence } from '../lib/stepWords.js';
import { COMPARE_OPS, type CompareSpec, type CompareValue } from '../lib/engine/compareCheck.js';
import { COMPARE_MAX_VALUES, tooManyValues } from '../lib/valueTerms';
import { SaveStep } from './SaveStep';

const OP_WORDS: Record<string, string> = { equals: 'is', notEquals: 'is not', gt: 'is more than', gte: 'is at least', lt: 'is less than', lte: 'is at most', before: 'is before', after: 'is after', contains: 'contains' };
const AS_WORDS: Record<string, string> = { number: 'numbers', date: 'dates', text: 'text' };
const whatIs = (v: CompareValue) => (v.kind === 'list' ? (v.agg === 'count' ? 'how many there are in a list' : 'a list added up') : v.kind === 'value' ? (/\{\{/.test(String(v.value)) ? 'a value remembered earlier' : Number.isFinite(Number(v.value)) ? 'a number' : 'a text') : v.from === 'value' ? 'what a field holds' : 'a value on the page');

// The value a remembered name stands for: chosen from the test's own names, never typed.
const nameIn = (v: CompareValue) => (v.kind === 'value' ? String(v.value ?? '').match(/^\s*\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}\s*$/)?.[1] ?? null : null);

export function CompareEditor({ value, onSave, remembered = [] }: { /** the names the steps before this one remember */ remembered?: string[]; value: string | null; onSave: (value: string) => void }) {
  const parsed: Partial<CompareSpec> = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [left, setLeft] = useState<CompareValue>(parsed.left || { kind: 'element', label: '' });
  const [right, setRight] = useState<CompareValue[]>(Array.isArray(parsed.right) ? parsed.right : []);
  const [op, setOp] = useState(parsed.op || 'equals');
  const as = parsed.as === 'date' || parsed.as === 'text' ? parsed.as : 'number';
  const [dirty, setDirty] = useState(false);
  const touch = () => setDirty(true);
  const setTerm = (i: number, patch: Partial<CompareValue>) => { setRight(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); touch(); };
  const now: CompareSpec = { ...(parsed as CompareSpec), left, op, right, as };
  const problems = [
    right.length === 0 ? 'There is nothing to compare the value with.' : null,
    right.some(t => t.kind === 'value' && String(t.value ?? '').trim() === '') ? (as === 'number' ? 'A number is missing.' : 'A text is missing.') : null,
    tooManyValues(right.length),
  ].filter(Boolean) as string[];
  const nameField = (v: CompareValue, onChange: (label: string, value?: string) => void, aria: string) => (nameIn(v) ? (
    <Select value={nameIn(v)!} onChange={e => onChange(e.target.value, `{{${e.target.value}}}`)} aria-label={aria} className="!w-auto max-w-full text-xs font-mono">
      {[...new Set([nameIn(v)!, ...remembered])].map(n => <option key={n} value={n}>{n}</option>)}
    </Select>
  ) : (
    <Input value={v.label || ''} onChange={e => onChange(e.target.value.slice(0, 60))} placeholder="Name it" aria-label={aria} className="!w-40 text-xs" />
  ));

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="compare-editor">
      <div className="text-ink font-medium" data-testid="compare-words">{compareSentence(now)}</div>
      <div className="text-muted">The values are read as {AS_WORDS[as]}{[left, ...right].some(v => v.kind !== 'value') ? ', each where it was clicked in the recorder' : ''}.</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {nameField(left, (label, value) => { setLeft(v => ({ ...v, label, ...(value ? { value } : {}) })); touch(); }, 'What the judged value is called')}
        <span className="text-subtle">({whatIs(left)})</span>
        <Select value={op} onChange={e => { setOp(e.target.value); touch(); }} aria-label="How they compare" className="!w-auto text-xs">
          {COMPARE_OPS[as].map(o => <option key={o} value={o}>{OP_WORDS[o] || o}</option>)}
        </Select>
      </div>
      <ul className="space-y-1.5">
        {right.map((t, i) => (
          <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="compare-term">
            {as === 'number' && (right.length > 1 || t.sign === '-') && (
              <Select value={t.sign === '-' ? '-' : '+'} onChange={e => setTerm(i, { sign: e.target.value as '+' | '-' })} aria-label="Added or taken away" className="!w-auto text-xs">
                <option value="+">plus</option>
                <option value="-">minus</option>
              </Select>
            )}
            {t.kind === 'value' && !/\{\{/.test(String(t.value))
              ? <Input value={String(t.value ?? '')} onChange={e => setTerm(i, { value: e.target.value, label: e.target.value })} placeholder={as === 'number' ? 'a number' : 'a text'} aria-label={as === 'number' ? 'A number' : 'A text'} className={as === 'number' ? '!w-28 text-xs' : '!w-56 max-w-full text-xs'} />
              : nameField(t, (label, value) => setTerm(i, { label, ...(value ? { value } : {}) }), 'What this value is called')}
            <span className="text-subtle">({whatIs(t)})</span>
            {right.length > 1 && <IconButton size="sm" tone="danger" label="Leave this value out" onClick={() => { setRight(rs => rs.filter((_, k) => k !== i)); touch(); }}><X /></IconButton>}
          </li>
        ))}
      </ul>
      {as === 'number' && right.length + 1 < COMPARE_MAX_VALUES && (
        <button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setRight(rs => [...rs, { kind: 'value', label: '1', value: '1', sign: '+' }]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> A number</button>
      )}
      {dirty && problems.length > 0 && <ul className="text-danger-fg space-y-0.5">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      <div className="flex items-center gap-2">
        <SaveStep dirty={dirty} onSave={() => { onSave(JSON.stringify(now)); setDirty(false); }} disabled={problems.length > 0} />
        <span className="text-subtle">To compare with another value, use “Compare it with another value” on the menu of the step that remembers it.</span>
      </div>
    </div>
  );
}
