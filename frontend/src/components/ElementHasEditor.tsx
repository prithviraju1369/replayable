// "Element has…" (`assert-element-has`) on the test page: the rules the check holds, each
// in words, with what can be changed in place: how an attribute matches and its text,
// "has" / "does not have" a style, a count's number, how a text or a field's value is
// compared and with what (for a text also "Spaces and line breaks must match exactly"), how long
// the check waits. Rules are added in the recorder, where
// the element and its facts are on screen; here they can be edited or removed. The value is
// JSON { target, rules, timeoutMs? } (runner elementFacts.js).
// `variables`: names that can go into what a rule expects as {{NAME}} (remembered by the
// steps before this one, made new for each run, the environment's).
import { patternWords } from '../lib/patternWords';
import { RuleVariables } from './RuleVariables';
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton, Input, Select, Textarea } from '../ui';
import { elementRuleWords, colourWords, exactTextRule, EXACT_TEXT_OPS, type ElementRule } from '../lib/stepWords.js';
import { COMPARE_CHOICES, OPS_WITHOUT_EXPECTED, DATE_OPS } from '../lib/compareChoices';
import { withState } from '../lib/stateRule';
import { SaveStep } from './SaveStep';

const STATES: { value: string; label: string }[] = [
  { value: 'enabled', label: 'can be clicked' }, { value: 'disabled', label: 'cannot be clicked' },
  { value: 'checked', label: 'is ticked' }, { value: 'unchecked', label: 'is not ticked' },
  { value: 'visible', label: 'is shown' }, { value: 'hidden', label: 'is hidden' },
  { value: 'focused', label: 'has keyboard focus' }, { value: 'notFocused', label: 'does not have keyboard focus' },
  { value: 'inView', label: 'can be seen without scrolling' }, { value: 'notInView', label: 'cannot be seen without scrolling' },
];
const isColour = (v: unknown) => /^#[0-9a-f]{6,8}$/i.test(colourWords(v));

interface Spec { target?: string; rules?: ElementRule[]; timeoutMs?: number }

export function ElementHasEditor({ value, onSave, variables = [] }: { value: string | null; onSave: (value: string) => void; variables?: string[] }) {
  const parsed: Spec = (() => { try { return JSON.parse(value || '{}'); } catch { return {}; } })();
  const [rules, setRules] = useState<ElementRule[]>(Array.isArray(parsed.rules) ? parsed.rules : []);
  const [waitSeconds, setWaitSeconds] = useState(parsed.timeoutMs != null ? String(parsed.timeoutMs / 1000) : '');
  const [dirty, setDirty] = useState(false);
  // The rule whose "what you expect" was last in use: a clicked variable name goes there.
  const [lastExpected, setLastExpected] = useState<number | null>(null);

  const change = (i: number, patch: Partial<ElementRule>) => { setRules(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); setDirty(true); };
  const remove = (i: number) => { setRules(rs => rs.filter((_, k) => k !== i)); setDirty(true); };
  // A state chosen here: "is hidden" is hidden as a person sees it (lib/stateRule.ts).
  const setState = (i: number, name: string) => { setRules(rs => rs.map((r, k) => (k === i ? withState(r, name) : r))); setDirty(true); };
  // Another way to compare: the ones that need nothing to compare with drop it, a date
  // comparison keeps how the page writes its dates (day or month first).
  const changeOp = (i: number, op: string) => {
    setRules(rs => rs.map((r, k) => {
      if (k !== i) return r;
      const next: ElementRule = { ...r, op };
      if (OPS_WITHOUT_EXPECTED.has(op)) delete next.value; else if (next.value == null) next.value = '';
      if (!DATE_OPS.has(op)) delete next.dateOrder;
      // Letter for letter only where a text compares as a text.
      if (!EXACT_TEXT_OPS.includes(op)) delete next.exact;
      return next;
    }));
    setDirty(true);
  };
  const compares = rules.map((r, i) => ({ r, i })).filter(({ r }) => (r.kind === 'text' || r.kind === 'value') && !OPS_WITHOUT_EXPECTED.has(r.op || 'equals'));
  const insertVariable = (name: string) => {
    const at = lastExpected != null && compares.some(c => c.i === lastExpected) ? lastExpected : compares[0]?.i;
    if (at == null) return;
    change(at, { value: `${String(rules[at].value ?? '')}{{${name}}}` });
  };
  const save = () => {
    const next: Spec = { ...parsed, rules };
    const secs = parseFloat(waitSeconds);
    if (Number.isFinite(secs) && secs > 0) next.timeoutMs = Math.round(secs * 1000); else delete next.timeoutMs;
    onSave(JSON.stringify(next));
    setDirty(false);
  };

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2">
      <div className="text-muted">
        {parsed.target ? <>Checks <span className="text-ink font-medium">{parsed.target}</span>:</> : 'Checks the element:'}
      </div>
      {rules.length === 0 && <div className="text-danger-fg">No rules left: add one again in the recorder, or delete this step.</div>}
      <ul className="space-y-1.5">
        {rules.map((r, i) => (
          <li key={i} className={r.kind === 'text' || r.kind === 'value' ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1' : 'grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1'}>
            <span className="min-w-0 break-words">
              <span className="text-ink">{elementRuleWords(r)}</span>
              {r.matchCase && <span className="text-subtle">, capital and small letters as written</span>}
              {r.kind === 'attribute' && <span className="block font-mono text-[10px] text-subtle">{r.name}</span>}
            </span>
            {/* A text or value rule has long controls: they go under the rule's words, never beside them. */}
            <span className={r.kind === 'text' || r.kind === 'value' ? 'flex flex-wrap items-center gap-1.5 col-span-2 order-3' : 'flex flex-wrap items-center gap-1.5 col-span-2 sm:col-span-1 order-3 sm:order-none'}>
            {r.kind === 'class' && (
              <Select value={r.present === false ? 'absent' : 'present'} onChange={e => change(i, { present: e.target.value !== 'absent' })} aria-label="Has or does not have this style" className="!w-auto text-xs">
                <option value="present">has the style</option>
                <option value="absent">does not have it</option>
              </Select>
            )}
            {r.kind === 'attribute' && (
              <>
                <Select value={r.op || 'equals'} onChange={e => change(i, { op: e.target.value })} aria-label="How it should match" className="!w-auto text-xs">
                  <option value="equals">is exactly</option>
                  <option value="notEquals">is not</option>
                  <option value="contains">contains</option>
                  <option value="notContains">does not contain</option>
                  <option value="matches">looks like (a pattern)</option>
                  <option value="exists">is set</option>
                  <option value="notExists">is not set</option>
                </Select>
                {(r.op === 'equals' || r.op === 'notEquals' || r.op === 'notContains' || r.op === 'contains' || r.op === 'matches' || !r.op) && (
                  <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} aria-label={`Value of ${r.name}`} className="!w-36 text-xs" />
                )}
              </>
            )}
            {r.kind === 'state' && (
              <Select value={r.name} onChange={e => setState(i, e.target.value)} aria-label="State" className="!w-auto text-xs">
                {STATES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </Select>
            )}
            {r.kind === 'count' && (
              <>
                <Select value={r.op || 'equals'} onChange={e => change(i, { op: e.target.value })} aria-label="How many" className="!w-auto text-xs">
                  <option value="equals">exactly</option>
                  <option value="gte">at least</option>
                  <option value="lte">at most</option>
                  <option value="gt">more than</option>
                  <option value="lt">fewer than</option>
                  <option value="notEquals">not</option>
                </Select>
                <Input type="number" min={0} value={String(r.value ?? 0)} onChange={e => change(i, { value: Math.max(0, Number(e.target.value) || 0) })} aria-label="Number" className="!w-20 text-xs" />
              </>
            )}
            {(r.kind === 'text' || r.kind === 'value') && (
              <>
                <Select value={r.op || 'equals'} onChange={e => changeOp(i, e.target.value)} aria-label="How it should compare" className="!w-auto text-xs">
                  {COMPARE_CHOICES.map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                </Select>
                {!OPS_WITHOUT_EXPECTED.has(r.op || 'equals') && (exactTextRule(r)
                  // Letter for letter: a field that takes line breaks, and keeps the spaces as typed.
                  ? <Textarea value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} onFocus={() => setLastExpected(i)} rows={2}
                      placeholder="the text, with its spaces and line breaks" aria-label="What you expect" className="!w-64 text-xs font-mono whitespace-pre" />
                  // A pattern the recorder wrote for a value that changes (a price): said in words, the pattern itself is small print.
                  : r.op === 'matches' && typeof r.like === 'string' && r.like.trim() !== ''
                  ? <span className="basis-full flex flex-col gap-1" data-testid="pattern-words">
                      <span className="text-ink">{patternWords(r.like, String(r.value ?? ''))}</span>
                      <details className="text-[11px] text-subtle">
                        <summary className="cursor-pointer select-none w-fit hover:text-ink">Technical: the pattern behind it</summary>
                        <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} onFocus={() => setLastExpected(i)} aria-label="The pattern (a regular expression)" className="mt-1 !w-64 text-[11px] font-mono" />
                      </details>
                    </span>
                  : <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} onFocus={() => setLastExpected(i)}
                      placeholder={COMPARE_CHOICES.find(c => c.op === r.op)?.hint || 'what you expect'} aria-label="What you expect" className="!w-48 text-xs" />
                )}
                {r.kind === 'text' && EXACT_TEXT_OPS.includes(r.op || '') && (
                  <label className="flex items-center gap-1.5 text-muted basis-full">
                    <input type="checkbox" data-testid="exact-spaces" checked={r.exact === true}
                      onChange={e => { setRules(rs => rs.map((x, k) => { if (k !== i) return x; const next: ElementRule = { ...x }; if (e.target.checked) next.exact = true; else delete next.exact; return next; })); setDirty(true); }} />
                    Spaces and line breaks must match exactly
                  </label>
                )}
                {DATE_OPS.has(r.op || '') && (
                  <Select value={r.dateOrder || 'mdy'} onChange={e => change(i, { dateOrder: e.target.value as 'mdy' | 'dmy' })} aria-label="How the page writes a date like 03/04/2026" title="How the page writes a date like 03/04/2026" className="!w-auto text-xs">
                    <option value="mdy">03/04 is 4 March</option>
                    <option value="dmy">03/04 is 3 April</option>
                  </Select>
                )}
              </>
            )}
            {r.kind === 'style' && (
              <>
                <Input value={String(r.name ?? '')} onChange={e => change(i, { name: e.target.value.trim().toLowerCase() })} aria-label="Which style" placeholder="background-color" className="!w-36 text-xs font-mono" />
                <Select value={r.op === 'notEquals' ? 'notEquals' : 'equals'} onChange={e => change(i, { op: e.target.value === 'notEquals' ? 'notEquals' : undefined })} aria-label="Is or is not" className="!w-auto text-xs"><option value="equals">is</option><option value="notEquals">is not</option></Select>
                {isColour(r.value) && <span aria-hidden="true" className="inline-block w-4 h-4 rounded border border-line" style={{ background: colourWords(r.value) }} />}
                <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} aria-label={`Value of ${r.name}`} className="!w-32 text-xs font-mono" />
              </>
            )}
            {(r.kind === 'size' || r.kind === 'property') && (
              <>
                {r.kind === 'size'
                  ? <Select value={r.name || 'width'} onChange={e => change(i, { name: e.target.value })} aria-label="Which measure" className="!w-auto text-xs"><option value="width">width</option><option value="height">height</option><option value="x">distance from the left</option><option value="y">distance from the top</option></Select>
                  : <Input value={String(r.name ?? '')} onChange={e => change(i, { name: e.target.value.trim() })} aria-label="Which property" placeholder="naturalWidth" className="!w-36 text-xs font-mono" />}
                <Select value={r.op || 'equals'} onChange={e => changeOp(i, e.target.value)} aria-label="How it should compare" className="!w-auto text-xs">
                  {(r.kind === 'size' ? COMPARE_CHOICES.filter(c => ['equals', 'notEquals', 'gt', 'gte', 'lt', 'lte'].includes(c.op)) : [...COMPARE_CHOICES.filter(c => !DATE_OPS.has(c.op)), { op: 'exists', label: 'is there' }, { op: 'notExists', label: 'is not there' }]).map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                </Select>
                {!OPS_WITHOUT_EXPECTED.has(r.op || 'equals') && !['exists', 'notExists'].includes(r.op || '') && <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} aria-label="What you expect" className="!w-28 text-xs" />}
              </>
            )}
            </span>
            <IconButton size="sm" tone="danger" label={`Remove: ${elementRuleWords(r)}`} onClick={() => remove(i)}><X /></IconButton>
          </li>
        ))}
      </ul>
      <label className="flex flex-wrap items-center gap-1.5 text-muted">
        Also check
        <Select value="" aria-label="Add a rule" className="!w-auto text-xs" onChange={e => { const add = ({ size: { kind: 'size', name: 'width', op: 'gt', value: '0' }, style: { kind: 'style', name: 'background-color', value: '' }, property: { kind: 'property', name: '', op: 'equals', value: '' }, view: { kind: 'state', name: 'inView' }, text: { kind: 'text', op: 'contains', value: '' } } as Record<string, ElementRule>)[e.target.value]; if (add) { setRules(rs => [...rs, add]); setDirty(true); } }}>
          <option value="">choose…</option>
          <option value="text">its text</option>
          <option value="size">its size or place</option>
          <option value="style">a style (colour, margin, …)</option>
          <option value="view">whether it can be seen without scrolling</option>
          <option value="property">a property (for people who write code)</option>
        </Select>
      </label>
      {compares.length > 0 && <RuleVariables names={variables} onPick={insertVariable} intoLastRule />}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <label className="flex items-center gap-1.5 text-muted whitespace-nowrap">
          Wait up to
          <Input type="number" min={0.5} step={0.5} value={waitSeconds} placeholder="5" onChange={e => { setWaitSeconds(e.target.value); setDirty(true); }} aria-label="Seconds to wait for the rules" className="!w-16 text-xs" />
          s for the rules to hold
        </label>
        <SaveStep dirty={dirty} onSave={save} disabled={rules.length === 0 || rules.some(r => (r.kind === 'style' && (!r.name || String(r.value ?? '').trim() === '')) || (r.kind === 'property' && !r.name))} />
      </div>
    </div>
  );
}
