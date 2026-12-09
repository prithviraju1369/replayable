// "Values…" (`assert-list`) on the test page. The recorder is where the values are
// SELECTED (clicked on the live page); here is where what should be true of them is said:
// sorted, in sequence, a pattern, all different, how many, a sum, one against another.
// Each validation shows at once whether it holds for the values AS THEY WERE RECORDED
// (`sample`), judged by the replay engine's own rule file (lib/engine, a whole-file mirror
// of the runner's), so what is seen here is what a run will decide. A pattern is made by
// marking the part of a recorded value that changes, not by writing one.
// The value is JSON { target, items | each, part?, sample?, rules, pages?, timeoutMs? }
// (runner listCheck.js). `variables`: names that can go into what a rule expects as {{NAME}}.
import { RuleVariables } from './RuleVariables';
import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import { listRuleWords, patternFromMarks, markKindOf, exampleWithMarks, type ListRule, type ListSpec } from '../lib/stepWords.js';
import { evaluateListRule, detectListKind, orderOf } from '../lib/engine/listCheck.js';
import { parseNumber, showNumber } from '../lib/engine/valueCompare.js';
import { COMPARE_CHOICES, OPS_WITHOUT_EXPECTED, DATE_OPS } from '../lib/compareChoices';
import { slowPattern } from '../lib/patternSafety';
import { useConfirm } from '../ui/confirm';
import { SaveStep } from './SaveStep';

const ORDER: Record<string, [string, string]> = { number: ['low to high', 'high to low'], text: ['A to Z', 'Z to A'], date: ['oldest first', 'newest first'], code: ['A to Z, capitals first', 'Z to A, capitals last'] };
const PAIR_OPS: [string, string][] = [['equals', 'is the same as'], ['notEquals', 'is not the same as'], ['gt', 'is more than'], ['gte', 'is at least'], ['lt', 'is less than'], ['lte', 'is at most'], ['contains', 'contains']];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
const TEXT_KINDS = new Set(['every', 'none', 'some', 'row']);

const complete = (r: ListRule) => {
  if (['sorted', 'unique', 'count', 'sequence', 'exact', 'same', 'total'].includes(r.kind)) return true;
  if (r.kind === 'pair') return Number(r.a) !== Number(r.b);
  if (r.kind === 'sum') return String(r.value ?? '').trim() !== '';
  if (r.kind === 'row' && String(r.where?.value ?? '').trim() === '') return false;
  return OPS_WITHOUT_EXPECTED.has(r.op || 'equals') || String(r.value ?? '').trim() !== '';
};

// A pattern by pointing: one recorded value in a field; the person selects the part of it
// that changes and says what kind of thing it is.
function MarkPattern({ example, onPattern }: { example: string; onPattern: (pattern: string, like: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [marks, setMarks] = useState<{ start: number; end: number; kind: 'number' | 'letters' | 'any' }[]>([]);
  const [hint, setHint] = useState('');
  const mark = (kind?: 'number' | 'letters' | 'any') => {
    const el = field.current;
    if (!el || el.selectionStart == null || el.selectionEnd == null || el.selectionEnd <= el.selectionStart) {
      // Nothing selected. "A number" then means the numbers in it; for the others, say what to do.
      const numbers = Array.from(example.matchAll(/\d[\d.,]*\d|\d/g)).map(m => ({ start: m.index!, end: m.index! + m[0].length, kind: 'number' as const }));
      if (kind === 'number' && numbers.length) { setMarks(numbers); setHint(''); onPattern(patternFromMarks(example, numbers), exampleWithMarks(example, numbers)); return; }
      setHint(kind === 'number' ? 'This value has no number in it.' : 'First select the part that changes: drag over it in the box.');
      return;
    }
    setHint('');
    const start = el.selectionStart, end = el.selectionEnd;
    const next = [...marks.filter(m => m.end <= start || m.start >= end), { start, end, kind: kind || markKindOf(example.slice(start, end)) }];
    setMarks(next);
    onPattern(patternFromMarks(example, next), exampleWithMarks(example, next));
  };
  return (
    <div className="w-full space-y-1 rounded border border-line bg-card p-2" data-testid="mark-pattern">
      <div className="text-muted">One of the recorded values. Press “A number” to leave its numbers open, or drag over the part that changes and say what it is:</div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input ref={field} readOnly value={example} aria-label="A recorded value: select the part that changes" className="w-64 max-w-full px-2.5 py-1.5 border border-line-strong rounded-md bg-card text-ink text-xs font-mono outline-none focus:ring-2 focus:ring-brand-300" />
        <Button size="sm" variant="secondary" onClick={() => mark('number')}>A number</Button>
        <Button size="sm" variant="secondary" onClick={() => mark('letters')}>Letters</Button>
        <Button size="sm" variant="secondary" onClick={() => mark('any')}>Anything</Button>
        {marks.length > 0 && <button type="button" className="text-brand-700 hover:underline" onClick={() => { setMarks([]); onPattern(patternFromMarks(example, []), ''); }}>Start over</button>}
      </div>
      {hint && <div className="text-warning-fg" role="status">{hint}</div>}
      {marks.length > 0 && <div className="text-subtle">Every value should read like <span className="font-mono text-ink">{exampleWithMarks(example, marks)}</span>, where … changes.</div>}
    </div>
  );
}

export function ListCheckEditor({ value, onSave, variables = [], byCode = false }: { value: string | null; onSave: (value: string) => void; variables?: string[]; /** it came from code: nothing was recorded */ byCode?: boolean }) {
  const parsed: ListSpec = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const isEach = Array.isArray(parsed.each) && parsed.each.length > 0;
  const confirm = useConfirm();
  const [rules, setRules] = useState<ListRule[]>(Array.isArray(parsed.rules) ? parsed.rules : []);
  const [labels, setLabels] = useState<string[]>(isEach ? parsed.each!.map(v => v.label || '') : []);
  const hasPages = !!(parsed.pages && Array.isArray(parsed.pages.next) && parsed.pages.next.length);
  const [pagesOn, setPagesOn] = useState(hasPages);
  const [maxPages, setMaxPages] = useState(String(parsed.pages?.max ?? 10));
  const [waitSeconds, setWaitSeconds] = useState(parsed.timeoutMs != null ? String(parsed.timeoutMs / 1000) : '');
  const [dirty, setDirty] = useState(false);
  const [lastExpected, setLastExpected] = useState<{ i: number; where: boolean } | null>(null);
  const [marking, setMarking] = useState<number | null>(null);
  const label = parsed.part?.label || null;

  // The values as they were recorded: what every validation is shown against.
  // Bounded here whatever was stored: this page judges them in the browser, for everyone who opens the test.
  const sample = Array.isArray(parsed.sample) ? parsed.sample.slice(0, 30).map(t => String(t).slice(0, 200)) : [];
  const each = isEach ? labels.map(l => ({ label: l, locators: ['x'] })) : null;
  const nameOf = (i: number) => labels[i] || `the ${ordinal(i + 1)}`;
  const numbers = sample.map(t => parseNumber(t));
  const allNumbers = numbers.length > 0 && numbers.every(n => n != null);
  const sumNow = allNumbers ? (numbers as number[]).reduce((a, b) => a + b, 0) : null;
  const by = sample.length ? detectListKind(sample) : 'text';
  const stepNow = allNumbers && numbers.length > 1 && (numbers as number[]).every((n, i, all) => i === 0 || Math.abs((n - all[i - 1]) - (all[1] - all[0])) < 1e-9) && numbers[1] !== numbers[0] ? (numbers[1] as number) - (numbers[0] as number) : 1;
  // What a validation added here starts as: from the recorded values where they say something.
  // The shape every recorded value shares, with its numbers left open (“$…”): one click, nothing to select or write.
  const shape = (() => {
    const first = sample[0] || '';
    if (sample.length < 1 || first.length > 60 || !/\d/.test(first)) return null;
    const marks = Array.from(first.matchAll(/\d[\d.,]*\d|\d/g)).map(m => ({ start: m.index!, end: m.index! + m[0].length, kind: 'number' as const }));
    const like = exampleWithMarks(first, marks);
    return marks.length && like.replace(/…/g, '').trim() !== '' ? { pattern: patternFromMarks(first, marks), like } : null;
  })();
  const NEW_RULES: { kind: ListRule['kind']; label: string; make: () => ListRule; when?: boolean }[] = [
    { kind: 'sorted', label: 'Sorted…', make: () => ({ kind: 'sorted', by, direction: sample.length && orderOf(sample, by) === 'desc' ? 'desc' : 'asc' }) },
    { kind: 'sequence', label: 'In sequence (1, 2, 3…)', make: () => ({ kind: 'sequence', step: stepNow }) },
    { kind: 'every', label: 'Every one…', make: () => ({ kind: 'every', op: 'contains', value: '' }) },
    { kind: 'every', label: `Every one reads like “${shape ? shape.like : ''}” (any number in its place)`, make: () => ({ kind: 'every', op: 'matches', value: shape!.pattern, like: shape!.like }), when: !!shape },
    { kind: 'every', label: 'Every one fits a pattern…', make: () => ({ kind: 'every', op: 'matches', value: '' }) },
    { kind: 'none', label: 'None of them…', make: () => ({ kind: 'none', op: 'contains', value: '' }) },
    { kind: 'some', label: 'At least one…', make: () => ({ kind: 'some', op: 'equals', value: '' }) },
    { kind: 'unique', label: 'No two are the same', make: () => ({ kind: 'unique' }) },
    { kind: 'same', label: 'All the same', make: () => ({ kind: 'same' }) },
    { kind: 'count', label: 'How many…', make: () => ({ kind: 'count', op: sample.length ? 'equals' : 'gte', value: sample.length || 1 }) },
    { kind: 'sum', label: 'They add up to…', make: () => ({ kind: 'sum', op: 'equals', value: sumNow == null ? '' : showNumber(sumNow) }) },
    { kind: 'total', label: 'One is the sum of the others', make: () => ({ kind: 'total', which: isEach ? labels.length : 'last' }) },
    { kind: 'exact', label: 'Exactly these, in this order', make: () => ({ kind: 'exact', values: [...sample] }), when: sample.length > 0 },
    { kind: 'pair', label: 'One against another…', make: () => ({ kind: 'pair', a: 1, op: 'equals', b: 2 }), when: isEach && labels.length > 1 },
  ];

  const change = (i: number, patch: Partial<ListRule>) => { setRules(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); setDirty(true); };
  const changeWhere = (i: number, patch: Partial<NonNullable<ListRule['where']>>) => { setRules(rs => rs.map((r, k) => (k === i ? { ...r, where: { ...r.where, ...patch } } : r))); setDirty(true); };
  const remove = (i: number) => { setRules(rs => rs.filter((_, k) => k !== i)); setMarking(null); setDirty(true); };
  const add = (at: string) => {
    const n = NEW_RULES[Number(at)];
    if (!n) return;
    const made = n.make();
    setRules(rs => [...rs, made]);
    if (made.kind === 'every' && made.op === 'matches' && !made.like && sample.length) setMarking(rules.length);
    setDirty(true);
  };
  // Another way to compare: the ones that need nothing to compare with drop it, a date
  // comparison keeps how the page writes its dates.
  const changeOp = (i: number, op: string) => {
    setRules(rs => rs.map((r, k) => {
      if (k !== i) return r;
      const next: ListRule = { ...r, op };
      if (OPS_WITHOUT_EXPECTED.has(op)) delete next.value; else if (next.value == null) next.value = '';
      if (!DATE_OPS.has(op)) delete next.dateOrder;
      return next;
    }));
    setDirty(true);
  };
  const changeBy = (i: number, next: 'text' | 'number' | 'date' | 'code') => {
    setRules(rs => rs.map((r, k) => { if (k !== i) return r; const out: ListRule = { ...r, by: next }; if (next !== 'date') delete out.dateOrder; return out; }));
    setDirty(true);
  };
  const takesText = rules.some(r => TEXT_KINDS.has(r.kind) && !OPS_WITHOUT_EXPECTED.has(r.op || 'equals'));
  const insertVariable = (name: string) => {
    const at = lastExpected ?? (() => { const i = rules.findIndex(r => TEXT_KINDS.has(r.kind) && !OPS_WITHOUT_EXPECTED.has(r.op || 'equals')); return i === -1 ? null : { i, where: false }; })();
    if (!at || !rules[at.i]) return;
    if (at.where) changeWhere(at.i, { value: `${String(rules[at.i].where?.value ?? '')}{{${name}}}` });
    else change(at.i, { value: `${String(rules[at.i].value ?? '')}{{${name}}}` });
  };
  const save = async () => {
    // A rule that does not hold for the values as they were recorded would fail the next
    // run as things stand: said before it is saved (a reviewer saved one without noticing).
    const failing = rules.filter(r => { const l = liveOf(r); return !!l && !l.passed; });
    if (failing.length && !(await confirm({ title: failing.length === 1 ? 'This does not hold for the recorded values' : `${failing.length} of these do not hold for the recorded values`, message: `${failing.map(r => `“${listRuleWords(r, null, isEach ? parsed.each : null)}”`).join(', ')} ${failing.length === 1 ? 'is' : 'are'} not true of the values as they were recorded, so a run would fail here unless the page has changed. Save anyway?`, confirmLabel: 'Save anyway' }))) return;
    const next: ListSpec = { ...parsed, rules };
    if (isEach) next.each = parsed.each!.map((v, i) => ({ ...v, label: labels[i] || '' }));
    const secs = parseFloat(waitSeconds);
    if (Number.isFinite(secs) && secs > 0) next.timeoutMs = Math.round(secs * 1000); else delete next.timeoutMs;
    if (hasPages && pagesOn) next.pages = { next: parsed.pages!.next, max: Math.max(2, Math.min(20, Math.floor(Number(maxPages)) || 10)) };
    else delete next.pages;
    onSave(JSON.stringify(next));
    setDirty(false);
  };
  const dateOrder = (r: ListRule, i: number) => (
    <Select value={r.dateOrder || 'mdy'} onChange={e => change(i, { dateOrder: e.target.value as 'mdy' | 'dmy' })} aria-label="How the page writes a date like 03/04/2026" title="How the page writes a date like 03/04/2026" className="!w-auto text-xs">
      <option value="mdy">03/04 is 4 March</option>
      <option value="dmy">03/04 is 3 April</option>
    </Select>
  );
  // Whether a validation holds for the values as recorded: the engine's own judgment. A
  // rule that names a row by another column, or a value of the run ({{NAME}}), cannot be
  // judged from the recorded values alone.
  const liveOf = (r: ListRule) => {
    if (!sample.length || !complete(r) || r.kind === 'row') return null;
    // A pattern is run here only when it cannot go slow (slowPattern, above): a run has a time limit for it, this page has none.
    if (r.op === 'matches' && slowPattern(String(r.value ?? ''))) return null;
    if (/\{\{\s*[A-Za-z_]\w*\s*\}\}/.test(String(r.value ?? ''))) return null;
    try { return evaluateListRule(r, sample.map(text => ({ text, where: [] })), { rules: [r], ...(each ? { each } : {}) }); } catch { return null; }
  };

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="list-check-editor">
      <div className="text-muted">
        {isEach
          ? <>The {labels.length === 1 ? 'value' : `${labels.length} values`} selected in the recorder, each found by itself:</>
          : parsed.target ? <>Checks <span className="text-ink font-medium">{parsed.target}</span>, every one a person can see{hasPages && pagesOn ? ', on every page' : ''}:</> : 'Checks the values of the list:'}
      </div>
      {isEach && (
        <ul className="space-y-1" aria-label="The values selected, and what each is called">
          {labels.map((l, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="selected-value">
              <span className="w-4 text-subtle tabular-nums">{i + 1}</span>
              <Input value={l} onChange={e => { setLabels(ls => ls.map((x, k) => (k === i ? e.target.value.slice(0, 60) : x))); setDirty(true); }} placeholder={`Name it (the ${ordinal(i + 1)})`} aria-label={`What the ${ordinal(i + 1)} value is called`} className="!w-40 text-xs" />
              {sample[i] != null && <span className="text-subtle">recorded as <span className="font-mono text-ink">“{sample[i]}”</span></span>}
            </li>
          ))}
        </ul>
      )}
      {!isEach && sample.length > 0 && (
        <div className="text-subtle" data-testid="recorded-values">As recorded ({sample.length}): {sample.slice(0, 6).map((t, i) => <span key={i} className="font-mono text-ink">{i ? ', ' : ''}“{t}”</span>)}{sample.length > 6 ? ', …' : ''}</div>
      )}
      {sample.length === 0 && !byCode && <div className="text-subtle">This step was recorded before recorded values were kept, so a rule cannot be shown against them here. A run judges it all the same.</div>}

      <div className="pt-1 font-medium text-ink">What should be true of them</div>
      {rules.length === 0 && <div className="text-muted">Nothing yet: the step only reads the values. Add a rule below.</div>}
      <ul className="space-y-1.5">
        {rules.map((r, i) => {
          const live = liveOf(r);
          return (
          <li key={i} className="space-y-1" data-testid="list-rule">
            {/* The rule in words on its own line: beside its controls a long rule was squeezed into a column one letter wide. */}
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 break-words text-ink">{complete(r) ? listRuleWords(r, label, each) : <span className="text-muted">{r.kind === 'row' ? 'In one row…' : r.kind === 'pair' ? 'One against another…' : `${r.kind === 'every' ? 'Every one' : r.kind === 'none' ? 'None of them' : r.kind === 'some' ? 'At least one' : r.kind === 'sum' ? 'They add up to' : 'This rule'}: say what you expect`}</span>}</span>
              {!live && r.op === 'matches' && sample.length > 0 && complete(r) && slowPattern(String(r.value ?? '')) && <span className="text-subtle whitespace-nowrap" title="A pattern that repeats a group is judged by a run, which has a time limit; this page does not run it.">judged by a run</span>}
              {live && <span className={live.passed ? 'text-success-fg whitespace-nowrap' : 'text-danger-fg whitespace-nowrap'} data-testid="rule-live" title={live.passed ? 'It holds for the values as they were recorded' : `It does not hold for the values as recorded: ${live.actual}`}>{live.passed ? '✓ holds as recorded' : '✗ not as recorded'}</span>}
              <IconButton size="sm" tone="danger" label={`Remove: ${listRuleWords(r, label, each)}`} onClick={() => remove(i)}><X /></IconButton>
            </div>
            {live && !live.passed && <div className="text-subtle">As recorded: {live.actual}.</div>}
            {!['unique', 'same', 'exact'].includes(r.kind) && <div className="flex flex-wrap items-center gap-1.5">
              {r.kind === 'sorted' && (
                <>
                  <Select value={r.direction || 'asc'} onChange={e => change(i, { direction: e.target.value as 'asc' | 'desc' })} aria-label="Which way" className="!w-auto text-xs">
                    <option value="asc">{(ORDER[r.by || 'text'] || ORDER.text)[0]}</option>
                    <option value="desc">{(ORDER[r.by || 'text'] || ORDER.text)[1]}</option>
                  </Select>
                  <Select value={r.by || 'text'} onChange={e => changeBy(i, e.target.value as 'text' | 'number' | 'date' | 'code')} aria-label="Read as" className="!w-auto text-xs">
                    <option value="number">as numbers</option>
                    <option value="text">as text</option>
                    <option value="date">as dates</option>
                    {r.by === 'code' && <option value="code">as text, capitals first</option>}
                  </Select>
                  {r.by === 'date' && dateOrder(r, i)}
                </>
              )}
              {r.kind === 'sequence' && (
                <>
                  <span className="text-muted">each is the one before plus</span>
                  <Input type="number" step="any" value={String(r.step ?? 1)} onChange={e => change(i, { step: Number(e.target.value) || 1 })} aria-label="The step from one to the next" className="!w-20 text-xs" />
                </>
              )}
              {r.kind === 'row' && (
                <>
                  <span className="text-muted">where {r.where?.label || 'the column'} is</span>
                  <Input value={String(r.where?.value ?? '')} onChange={e => changeWhere(i, { value: e.target.value })} onFocus={() => setLastExpected({ i, where: true })} aria-label="What the row is found by" className="!w-40 text-xs" />
                  <span className="text-muted">{label || 'it'}</span>
                </>
              )}
              {TEXT_KINDS.has(r.kind) && (
                <>
                  <Select value={r.op || 'equals'} onChange={e => changeOp(i, e.target.value)} aria-label="How it should compare" className="!w-auto text-xs">
                    {COMPARE_CHOICES.map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                  </Select>
                  {!OPS_WITHOUT_EXPECTED.has(r.op || 'equals') && (
                    <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value, like: undefined })} onFocus={() => setLastExpected({ i, where: false })}
                      placeholder={COMPARE_CHOICES.find(c => c.op === r.op)?.hint || 'what you expect'} aria-label="What you expect" className={`!w-48 text-xs${r.op === 'matches' ? ' font-mono' : ''}`} />
                  )}
                  {r.op === 'matches' && sample.length > 0 && <button type="button" className="text-brand-700 hover:underline" onClick={() => setMarking(marking === i ? null : i)}>{marking === i ? 'Hide' : 'Make it from a recorded value'}</button>}
                  {DATE_OPS.has(r.op || '') && dateOrder(r, i)}
                </>
              )}
              {r.kind === 'count' && (
                <>
                  <Select value={r.op || 'equals'} onChange={e => change(i, { op: e.target.value })} aria-label="How many" className="!w-auto text-xs">
                    <option value="equals">exactly</option>
                    <option value="gte">at least</option>
                    <option value="lte">at most</option>
                  </Select>
                  <Input type="number" min={0} value={String(r.value ?? 0)} onChange={e => change(i, { value: Math.max(0, Number(e.target.value) || 0) })} aria-label="Number" className="!w-20 text-xs" />
                </>
              )}
              {r.kind === 'sum' && (
                <>
                  <Select value={r.op || 'equals'} onChange={e => change(i, { op: e.target.value })} aria-label="How the sum compares" className="!w-auto text-xs">
                    <option value="equals">exactly</option>
                    <option value="gte">at least</option>
                    <option value="lte">at most</option>
                  </Select>
                  <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} onFocus={() => setLastExpected({ i, where: false })} placeholder="a number" aria-label="What they add up to" className="!w-32 text-xs" />
                </>
              )}
              {r.kind === 'total' && (
                <Select value={String(r.which ?? 'last')} onChange={e => change(i, { which: /^\d+$/.test(e.target.value) ? Number(e.target.value) : (e.target.value as 'first' | 'last') })} aria-label="Which one is the sum" className="!w-auto text-xs">
                  {isEach ? labels.map((_, k) => <option key={k} value={String(k + 1)}>{nameOf(k)}</option>) : <><option value="last">the last one</option><option value="first">the first one</option></>}
                </Select>
              )}
              {r.kind === 'pair' && (
                <>
                  <Select value={String(r.a ?? 1)} onChange={e => change(i, { a: Number(e.target.value) })} aria-label="The value that is judged" className="!w-auto text-xs">{labels.map((_, k) => <option key={k} value={String(k + 1)}>{nameOf(k)}</option>)}</Select>
                  <Select value={r.op || 'equals'} onChange={e => change(i, { op: e.target.value })} aria-label="How they compare" className="!w-auto text-xs">{PAIR_OPS.map(([op, words]) => <option key={op} value={op}>{words}</option>)}</Select>
                  <Select value={String(r.b ?? 2)} onChange={e => change(i, { b: Number(e.target.value) })} aria-label="The value it is compared with" className="!w-auto text-xs">{labels.map((_, k) => <option key={k} value={String(k + 1)}>{nameOf(k)}</option>)}</Select>
                </>
              )}
            </div>}
            {marking === i && r.kind === 'every' && r.op === 'matches' && sample.length > 0 && <MarkPattern example={sample[0]} onPattern={(pattern, like) => change(i, { value: pattern, like })} />}
          </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Select value="" onChange={e => { add(e.target.value); e.target.value = ''; }} aria-label="Add a rule" className="!w-auto text-xs">
          <option value="">Add a rule…</option>
          {NEW_RULES.map((n, k) => (n.when === false ? null : <option key={k} value={String(k)}>{n.label}</option>))}
        </Select>
        <span className="text-subtle">Which values these are is chosen in the recorder, by clicking them on the page.</span>
      </div>
      {takesText && <RuleVariables names={variables} onPick={insertVariable} intoLastRule />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
        {hasPages && (
          <label className="flex items-center gap-1.5 text-muted">
            <input type="checkbox" checked={pagesOn} onChange={e => { setPagesOn(e.target.checked); setDirty(true); }} />
            Also the next pages, up to
            <Input type="number" min={2} max={20} value={maxPages} disabled={!pagesOn} onChange={e => { setMaxPages(e.target.value); setDirty(true); }} aria-label="Pages at most" className="!w-16 text-xs" />
            pages
          </label>
        )}
        <label className="flex items-center gap-1.5 text-muted whitespace-nowrap">
          Wait up to
          <Input type="number" min={0.5} step={0.5} value={waitSeconds} placeholder="5" onChange={e => { setWaitSeconds(e.target.value); setDirty(true); }} aria-label="Seconds to wait for the rules" className="!w-16 text-xs" />
          s for them to hold
        </label>
        <SaveStep dirty={dirty} onSave={save} disabled={!rules.every(complete)} />
        {dirty && !rules.every(complete) && <span className="text-muted">Finish the rule that still says “say what you expect”, or remove it, to save.</span>}
      </div>
      {hasPages && pagesOn && <p className="text-subtle">The rules hold for the values of every page together. The test goes on from the last page the check read.</p>}
    </div>
  );
}
