// "Element has…" (`assert-element-has`) on the test page: the rules the check holds, each
// in words, with what can be changed in place: how an attribute matches and its text,
// "has" / "does not have" a style, a count's number, how a text or a field's value is
// compared and with what (for a text also "Spaces and line breaks must match exactly"), how long
// the check waits. Most rules are added in the recorder, where the element and its facts are on
// screen; "Also check" adds the ones the recorder leaves out: a class name, an attribute
// (on the test's steps, not in the recorder), a size, a style. The value is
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
import { ATTRIBUTE_CHOICES, ATTRIBUTE_OPS_WITHOUT_VALUE, classAttributeProblem, withCleanNames } from '../lib/classAttributeRules';
import { SaveStep } from './SaveStep';
import { SizeFields } from './SizeFields';
import { OtherTextFields } from './OtherTextFields';
import { OTHER_FRAME, sameFrame, sizeProblem, startSize, type OtherElements } from '../lib/sizeRule';

const STATES: { value: string; label: string }[] = [
  { value: 'enabled', label: 'can be clicked' }, { value: 'disabled', label: 'cannot be clicked' },
  { value: 'checked', label: 'is ticked' }, { value: 'unchecked', label: 'is not ticked' },
  { value: 'visible', label: 'is shown' }, { value: 'hidden', label: 'is on the page but not shown' },
  { value: 'present', label: 'is on the page (shown or hidden)' }, { value: 'absent', label: 'is not on the page at all' },
  { value: 'focused', label: 'has keyboard focus' }, { value: 'notFocused', label: 'does not have keyboard focus' },
  { value: 'inView', label: 'can be seen without scrolling' }, { value: 'notInView', label: 'cannot be seen without scrolling' },
  { value: 'wholeInView', label: 'fits wholly inside the window' },
  { value: 'scrolls', label: 'scrolls: there is more in it than fits' }, { value: 'notScrolls', label: 'does not scroll' },
];
const LONG_CONTROLS = new Set(['text', 'value', 'class', 'attribute', 'size']);
const isColour = (v: unknown) => /^#[0-9a-f]{6,8}$/i.test(colourWords(v));

interface Spec { target?: string; rules?: ElementRule[]; timeoutMs?: number }

export function ElementHasEditor({ value, onSave, variables = [], remembered = [], others, frame }: { /** the frame this check's own element is in */ frame?: unknown[] | null; /** the other elements of the test, to compare with one of them */ others?: OtherElements; value: string | null; onSave: (value: string) => void; variables?: string[]; /** the names the steps before this one remember */ remembered?: string[] }) {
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
  // An attribute compared again after "is there": with something to compare with.
  const changeAttributeOp = (i: number, op: string) => {
    setRules(rs => rs.map((r, k) => {
      if (k !== i) return r;
      const next: ElementRule = { ...r, op };
      if (ATTRIBUTE_OPS_WITHOUT_VALUE.has(op)) delete next.value; else if (next.value == null) next.value = '';
      return next;
    }));
    setDirty(true);
  };
  const compares = rules.map((r, i) => ({ r, i })).filter(({ r }) => ((r.kind === 'text' || r.kind === 'value') && r.against !== 'element' && !OPS_WITHOUT_EXPECTED.has(r.op || 'equals')) || (r.kind === 'attribute' && !ATTRIBUTE_OPS_WITHOUT_VALUE.has(r.op || 'equals')));
  // A class or attribute still without its name, or with one that could never be found.
  // (One the check already had is left alone: it may come from code.)
  const named = rules.map(r => sizeProblem(r) ?? (r.other && !sameFrame(frame, r.other.frameChain) ? OTHER_FRAME : null) ?? ((Array.isArray(parsed.rules) ? parsed.rules : []).some(b => b.kind === r.kind && b.name === r.name && b.op === r.op && b.value === r.value) ? null : classAttributeProblem(r)));
  const insertVariable = (name: string) => {
    const at = lastExpected != null && compares.some(c => c.i === lastExpected) ? lastExpected : compares[0]?.i;
    if (at == null) return;
    change(at, { value: `${String(rules[at].value ?? '')}{{${name}}}` });
  };
  // Nothing can be said of something that is not there.
  const goneWithMore = rules.length > 1 && rules.some(r => r.kind === 'state' && r.name === 'absent');
  const save = () => {
    // Names written here are put as the page has them; one that was there before stays as it was.
    const next: Spec = { ...parsed, rules: withCleanNames(rules, Array.isArray(parsed.rules) ? parsed.rules : []) };
    const secs = parseFloat(waitSeconds);
    if (Number.isFinite(secs) && secs > 0) next.timeoutMs = Math.round(secs * 1000); else delete next.timeoutMs;
    setRules(next.rules || []);
    onSave(JSON.stringify(next));
    setDirty(false);
  };

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2">
      <div className="text-muted">
        {parsed.target ? <>Checks <span className="text-ink font-medium">{parsed.target}</span>:</> : 'Checks the element:'}
      </div>
      {rules.length === 0 && <div className="text-danger-fg">No rules left: choose one under “Also check”, or delete this step.</div>}
      <ul className="space-y-1.5">
        {rules.map((r, i) => (
          <li key={i} className={LONG_CONTROLS.has(r.kind) ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1' : 'grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1'}>
            <span className="min-w-0 break-words">
              <span className="text-ink">{(r.kind === 'class' || r.kind === 'attribute') && !String(r.name ?? '').trim() ? (r.kind === 'class' ? 'A class name' : 'An attribute') : elementRuleWords(r)}</span>
              {r.matchCase && <span className="text-subtle">, capital and small letters as written</span>}
            </span>
            {/* A text, value, class or attribute rule has long controls: they go under the rule's words, never beside them. */}
            <span className={LONG_CONTROLS.has(r.kind) ? 'flex flex-wrap items-center gap-1.5 col-span-2 order-3' : 'flex flex-wrap items-center gap-1.5 col-span-2 sm:col-span-1 order-3 sm:order-none'}>
            {r.kind === 'class' && (
              <>
                <Select value={r.present === false ? 'absent' : 'present'} onChange={e => change(i, { present: e.target.value !== 'absent' })} aria-label="Has or does not have this class" className="!w-auto text-xs">
                  <option value="present">has the class</option>
                  <option value="absent">does not have the class</option>
                </Select>
                <Input value={String(r.name ?? '')} onChange={e => change(i, { name: e.target.value })} aria-label="Class name" placeholder="is-active" spellCheck={false} className="!w-40 text-xs font-mono" />
              </>
            )}
            {r.kind === 'attribute' && (
              <>
                <Input value={String(r.name ?? '')} onChange={e => change(i, { name: e.target.value })} aria-label="Attribute name" placeholder="data-state" spellCheck={false} className="!w-36 text-xs font-mono" />
                <Select value={r.op || 'equals'} onChange={e => changeAttributeOp(i, e.target.value)} aria-label="How it should match" className="!w-auto text-xs">
                  {ATTRIBUTE_CHOICES.map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                </Select>
                {!ATTRIBUTE_OPS_WITHOUT_VALUE.has(r.op || 'equals') && (
                  <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} onFocus={() => setLastExpected(i)} aria-label={r.name ? `Value of ${r.name}` : 'Its value'} placeholder="open" className="!w-36 text-xs" />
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
            {r.kind === 'text' && r.against === 'element' && <OtherTextFields small rule={r} others={others} onChange={next => { setRules(rs => rs.map((x, k) => (k === i ? next : x))); setDirty(true); }} />}
            {(r.kind === 'text' || r.kind === 'value') && r.against !== 'element' && (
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
            {r.kind === 'size' && <SizeFields small rule={r} remembered={remembered} others={others} onChange={next => { setRules(rs => rs.map((x, k) => (k === i ? next : x))); setDirty(true); }} />}
            {r.kind === 'property' && (
              <>
                <Input value={String(r.name ?? '')} onChange={e => change(i, { name: e.target.value.trim() })} aria-label="Which property" placeholder="naturalWidth" className="!w-36 text-xs font-mono" />
                <Select value={r.op || 'equals'} onChange={e => changeOp(i, e.target.value)} aria-label="How it should compare" className="!w-auto text-xs">
                  {([...COMPARE_CHOICES.filter(c => !DATE_OPS.has(c.op)), { op: 'exists', label: 'is there' }, { op: 'notExists', label: 'is not there' }]).map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                </Select>
                {!OPS_WITHOUT_EXPECTED.has(r.op || 'equals') && !['exists', 'notExists'].includes(r.op || '') && <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} aria-label="What you expect" className="!w-28 text-xs" />}
              </>
            )}
            </span>
            <IconButton size="sm" tone="danger" label={`Remove: ${elementRuleWords(r)}`} onClick={() => remove(i)}><X /></IconButton>
            {dirty && named[i] && <span className="order-last col-span-full text-danger-fg" data-testid="rule-problem">{named[i]}</span>}
          </li>
        ))}
      </ul>
      {rules.some(r => r.kind === 'state' && r.name === 'hidden') && <p className="text-muted" data-testid="hidden-note">It must be on the page, only not shown. If the page should not have it at all, choose “is not on the page at all”.</p>}
      {goneWithMore && <p className="text-danger-fg" data-testid="gone-with-more">Nothing else can be checked of something that is not on the page. Take the other checks out.</p>}
      <label className="flex flex-wrap items-center gap-1.5 text-muted">
        Also check
        <Select value="" aria-label="Add a rule" className="!w-auto text-xs" onChange={e => { const add = ({ size: startSize(), other: { kind: 'text', op: 'equals', against: 'element' }, whole: { kind: 'state', name: 'wholeInView' }, scrolls: { kind: 'state', name: 'scrolls' }, style: { kind: 'style', name: 'background-color', value: '' }, property: { kind: 'property', name: '', op: 'equals', value: '' }, view: { kind: 'state', name: 'inView' }, text: { kind: 'text', op: 'contains', value: '' }, class: { kind: 'class', name: '', present: true }, attribute: { kind: 'attribute', name: '', op: 'equals', value: '' } } as Record<string, ElementRule>)[e.target.value]; if (add) { setRules(rs => [...rs, add]); setDirty(true); } }}>
          <option value="">choose…</option>
          <option value="text">its text</option>
          {others && others.choices.length > 0 && <option value="other">its text, compared with another element’s</option>}
          <option value="class">a class name</option>
          <option value="attribute">an attribute and its value</option>
          <option value="size">its size or place</option>
          <option value="style">a style (colour, margin, …)</option>
          <option value="view">whether it can be seen without scrolling</option>
          <option value="whole">whether all of it fits inside the window</option>
          <option value="scrolls">whether it scrolls</option>
          <option value="property">a property (for people who write code)</option>
        </Select>
      </label>
      {compares.length > 0 && <RuleVariables names={variables} onPick={insertVariable} intoLastRule />}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <label className="flex items-center gap-1.5 text-muted whitespace-nowrap">
          Wait up to
          <Input type="number" min={0.5} step={0.5} value={waitSeconds} placeholder={rules.some(r => r.kind === 'state' && r.name === 'absent') ? '3' : '5'} onChange={e => { setWaitSeconds(e.target.value); setDirty(true); }} aria-label="Seconds to wait for the rules" className="!w-16 text-xs" />
          s for this to become true
        </label>
        <SaveStep dirty={dirty} onSave={save} disabled={rules.length === 0 || goneWithMore || named.some(Boolean) || rules.some(r => (r.kind === 'style' && (!r.name || String(r.value ?? '').trim() === '')) || (r.kind === 'property' && !r.name))} />
      </div>
    </div>
  );
}
