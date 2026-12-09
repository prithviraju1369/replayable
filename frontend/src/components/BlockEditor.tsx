// The start of a block (`block-start`) on the test page: what kind it is and what decides
// whether (or how often) the steps it holds run. The steps it holds are the ones between
// this step and its "End of block" step. The value is JSON (backend lib/stepBlocks.js: the
// server unrolls blocks when a run is made, so every way of running does the same).
import { useState } from 'react';
import { Button, Input, Select } from '../ui';
import { ValueTerms } from './ValueTerms';
import { VALUE_CONDITION_CHOICES, SUMS, NO_VALUE, conditionName, termsOf, termsFor, valueConditionOf, valueConditionProblem, type Term } from '../lib/valueTerms';
import { SaveStep } from './SaveStep';

// `left`, `op`, `value`: an "only if" on a remembered value (`when: 'value'`, backend lib/stepBlocks.js).
// `terms`: its "what it should be" rows while they are edited, never saved (blockToSave).
export interface BlockSpec { kind?: 'repeat' | 'if' | 'while'; times?: number; when?: 'shown' | 'notShown' | 'text' | 'notText' | 'value'; text?: string; max?: number; left?: string; op?: string; value?: string; terms?: Term[] }
export const BLOCK_KINDS = [{ kind: 'repeat', label: 'Repeat a number of times' }, { kind: 'if', label: 'Only if…' }, { kind: 'while', label: 'Repeat while…' }] as const;
export const BLOCK_WHENS = [{ when: 'shown', label: 'an element is shown' }, { when: 'notShown', label: 'an element is not shown' }, { when: 'text', label: 'the page says' }, { when: 'notText', label: 'the page does not say' }, { when: 'value', label: 'a remembered value' }] as const;
// "Repeat while…" is not offered a remembered value: it does not change while the steps repeat.
const whensFor = (kind: BlockSpec['kind']) => BLOCK_WHENS.filter(w => kind === 'if' || w.when !== 'value');

const sumsOf = (spec: BlockSpec) => SUMS.has(String(spec.op));
const termsNow = (spec: BlockSpec) => spec.terms ?? termsOf(spec.value, sumsOf(spec));
/** The block as it is saved: its own fields only, and a value condition's rows written as its value. */
export function blockToSave(spec: BlockSpec): BlockSpec {
  if (spec.kind === 'if' && spec.when === 'value') return valueConditionOf(conditionName(spec) || '', String(spec.op || 'equals'), termsNow(spec)) as BlockSpec;
  const { left: _l, op: _o, value: _v, terms: _t, ...rest } = spec;
  return rest;
}

/** What a block's fields must hold before it can be saved: null when it is complete. */
export function blockProblem(spec: BlockSpec, selector: string, byCode = false): string | null {
  if (spec.kind === 'repeat') return Number.isInteger(Number(spec.times)) && Number(spec.times) >= 1 && Number(spec.times) <= 50 ? null : 'Repeat from 1 to 50 times.';
  if (!spec.when) return 'Say what to look for on the page.';
  if (spec.when === 'value') return spec.kind === 'if' ? valueConditionProblem(spec, termsNow(spec)) : 'Say what to look for on the page.';
  if ((spec.when === 'text' || spec.when === 'notText') && !String(spec.text || '').trim()) return 'Type the text to look for.';
  if ((spec.when === 'shown' || spec.when === 'notShown') && !selector.trim() && !byCode) return 'Give the element to look for: a CSS selector such as #cookie-banner.';
  if (spec.kind === 'while' && !(Number.isInteger(Number(spec.max ?? 10)) && Number(spec.max ?? 10) >= 1 && Number(spec.max ?? 10) <= 20)) return 'Repeat at most from 1 to 20 times.';
  return null;
}

// The elements a test already uses, to choose a condition's element from instead of
// typing a selector: the element a step clicks is usually the one the condition is about
// (the banner's own "Accept" button, the "Load more" button).
export interface KnownElement { label: string; selector: string }
export function knownElementsOf(steps: { sequence: number; action_type: string | null; locator_value_1?: string | null }[], nameOf: (step: any) => string | null): KnownElement[] {
  const seen = new Set<string>();
  const out: KnownElement[] = [];
  for (const a of steps) {
    const selector = String(a.locator_value_1 || '').trim();
    if (!selector || seen.has(selector) || ['block-start', 'block-end', 'condition', 'navigate', 'wait-for-url'].includes(a.action_type || '')) continue;
    seen.add(selector);
    out.push({ selector, label: `${nameOf(a) || selector} (step ${a.sequence})` });
  }
  return out;
}

// "Only if… a remembered value": which value, how it compares, and what it should be (the rows
// "Compare it with another value" uses too). `names`: the values it may look at.
function ValueConditionFields({ spec, names, onSpec }: { spec: BlockSpec; names: string[]; onSpec: (next: BlockSpec) => void }) {
  const name = conditionName(spec);
  const op = String(spec.op || 'equals');
  const terms = termsNow(spec);
  const choices = name && !names.includes(name) ? [name, ...names] : names;
  return (
    <div className="space-y-1.5" data-testid="value-condition">
      <div className="flex flex-wrap items-center gap-1.5">
        <Select value={name || ''} onChange={e => onSpec({ ...spec, left: `{{${e.target.value}}}`, terms: terms.filter(t => t.kind !== 'name' || t.name !== e.target.value) })} aria-label="Which value" className="!w-auto max-w-full text-xs font-mono">
          <option value="" disabled>{choices.length ? 'Choose a value…' : 'No value is remembered before this block'}</option>
          {choices.map(n => <option key={n} value={n}>{n}{names.includes(n) ? '' : ' (not remembered before this block)'}</option>)}
        </Select>
        <Select value={op} onChange={e => { const next = e.target.value; onSpec({ ...spec, op: next, terms: NO_VALUE.has(next) ? [] : termsFor(terms, SUMS.has(next)) }); }} aria-label="How it compares" className="!w-auto text-xs">
          {VALUE_CONDITION_CHOICES.map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
        </Select>
      </div>
      {!NO_VALUE.has(op) && <ValueTerms terms={terms} names={names.filter(n => n !== name)} sums={SUMS.has(op)} onChange={next => onSpec({ ...spec, terms: next })} />}
    </div>
  );
}

export function BlockFields({ spec, selector, onSpec, onSelector, elements = [], names = [] }: { spec: BlockSpec; selector: string; onSpec: (next: BlockSpec) => void; onSelector: (next: string) => void; /** elements the test's steps already use */ elements?: KnownElement[]; /** values an "only if" may look at: remembered before the block, and the environment's that are not secret */ names?: string[] }) {
  const kind = spec.kind || 'repeat';
  const byElement = spec.when === 'shown' || spec.when === 'notShown';
  const byValue = kind === 'if' && spec.when === 'value';
  const known = elements.some(e => e.selector === selector);
  const [typing, setTyping] = useState(elements.length === 0 || (!!selector && !known));
  return (
    <div className="space-y-2">
      <Select value={kind} onChange={e => { const k = e.target.value as BlockSpec['kind']; onSpec(k === 'repeat' ? { kind: 'repeat', times: spec.times || 3 } : { kind: k, when: k === 'while' && spec.when === 'value' ? 'shown' : spec.when || 'shown', text: spec.text || '', ...(k === 'while' ? { max: spec.max || 10 } : {}), ...(k === 'if' && spec.when === 'value' ? { left: spec.left, op: spec.op, value: spec.value, terms: spec.terms } : {}) }); }} aria-label="The kind of block" className="!w-auto text-xs">
        {BLOCK_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
      </Select>
      {kind === 'repeat' ? (
        <label className="flex items-center gap-1.5 text-muted">
          <Input type="number" min={1} max={50} value={String(spec.times ?? 3)} onChange={e => onSpec({ ...spec, kind: 'repeat', times: Math.max(1, Math.min(50, Math.floor(Number(e.target.value)) || 1)) })} aria-label="How many times" className="!w-20 text-xs" />
          times. A step inside can use the number of the round (1, 2, 3 …): where the number should go, type <span className="font-mono">{'{{REPEAT_NUMBER}}'}</span>
        </label>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <Select value={spec.when || 'shown'} onChange={e => { const w = e.target.value as BlockSpec['when']; onSpec({ ...spec, when: w, ...(w === 'value' && !spec.op ? { op: 'equals', left: names.length === 1 ? `{{${names[0]}}}` : spec.left, terms: [{ kind: 'text', value: '', sign: '+' }] } : {}) }); }} aria-label="What to look for" className="!w-auto text-xs">
            {whensFor(kind).map(w => <option key={w.when} value={w.when}>{w.label}</option>)}
          </Select>
          {byElement && elements.length > 0 && (
            <Select value={typing ? 'other' : known ? selector : ''} onChange={e => { const v = e.target.value; if (v === 'other') { setTyping(true); return; } setTyping(false); onSelector(v); }} aria-label="Which element" className="!w-auto max-w-full text-xs">
              <option value="" disabled>Choose an element of this test…</option>
              {elements.map(e => <option key={e.selector} value={e.selector}>{e.label}</option>)}
              <option value="other">Something else (by its CSS selector)…</option>
            </Select>
          )}
          {byElement && (elements.length === 0 || typing) && <Input value={selector} onChange={e => onSelector(e.target.value)} placeholder="#cookie-banner" aria-label="The element, as a CSS selector" className="!w-56 max-w-full text-xs font-mono" />}
          {byElement || byValue
            ? null
            : <Input value={spec.text || ''} onChange={e => onSpec({ ...spec, text: e.target.value })} placeholder="Load more" aria-label="The text" className="!w-56 max-w-full text-xs" />}
          {kind === 'while' && (
            <label className="flex items-center gap-1.5 text-muted">at most
              <Input type="number" min={1} max={20} value={String(spec.max ?? 10)} onChange={e => onSpec({ ...spec, max: Math.max(1, Math.min(20, Math.floor(Number(e.target.value)) || 1)) })} aria-label="At most how many times" className="!w-16 text-xs" /> times
            </label>
          )}
        </div>
      )}
      {byValue && <ValueConditionFields spec={spec} names={names} onSpec={onSpec} />}
    </div>
  );
}

/** The line under a block's fields that says how it decides. */
export function blockExplained(spec: BlockSpec): string {
  if (spec.kind === 'repeat') return 'The steps down to "End of block" run that many times, one round after the other.';
  if (spec.kind === 'if' && spec.when === 'value') return 'The value is looked at once, when the run comes here. When it is as you say, the steps down to “End of block” run; when it is not, they are skipped and the run goes on.';
  if (spec.kind === 'if') return 'The page is looked at once, for up to 3 seconds. When it is as you say, the steps down to "End of block" run; when it is not, they are skipped and the run goes on. For what is sometimes there: a cookie banner, a survey.';
  return 'Before each round the page is looked at, for up to 3 seconds. The first time it is not as you say, the repeating ends. When it still is after the last round, the run says so.';
}

// `byCode`: how the code this block came from names its element, when no selector does yet.
export function BlockEditor({ value, selector: savedSelector, onSave, elements = [], byCode = null, names = [] }: { value: string | null; selector: string | null; byCode?: string | null; onSave: (fields: { value: string; locator_value_1?: string; locator_type?: string }) => void; elements?: KnownElement[]; /** values an "only if" may look at */ names?: string[] }) {
  const parsed: BlockSpec = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [spec, setSpec] = useState<BlockSpec>(parsed.kind ? parsed : { kind: 'repeat', times: 3 });
  const [selector, setSelector] = useState(savedSelector || '');
  const [dirty, setDirty] = useState(false);
  const problem = blockProblem(spec, selector, !!byCode);
  const byElement = spec.kind !== 'repeat' && (spec.when === 'shown' || spec.when === 'notShown');
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="block-editor">
      <BlockFields spec={spec} selector={selector} elements={elements} names={names} onSpec={s => { setSpec(s); setDirty(true); }} onSelector={s => { setSelector(s); setDirty(true); }} />
      {byCode && byElement && !selector.trim() && <p className="text-muted">The element is found the way your code finds it: <span className="font-mono">{byCode}</span>. Choose another one only to change it.</p>}
      <p className="text-subtle">{blockExplained(spec)}</p>
      {dirty && problem && <p className="text-danger-fg">{problem}</p>}
      <SaveStep dirty={dirty} disabled={!!problem} onSave={() => { onSave({ value: JSON.stringify(blockToSave(spec)), ...(byElement && (selector.trim() || !byCode) ? { locator_value_1: selector.trim(), locator_type: /^(\/|\(\/|\.\/)/.test(selector.trim()) ? 'xpath' : 'css' } : {}) }); setDirty(false); }} />
    </div>
  );
}
