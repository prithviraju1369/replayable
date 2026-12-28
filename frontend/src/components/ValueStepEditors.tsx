// Editors on the test page for two steps whose value is a small JSON spec:
//   PageCheckEditor   "Page address or title" (`assert-page`): { what, op, value }, or a tag of the page (TagCheckFields)
//   RememberEditor    "Remember a value" (`remember`): { name, from, attribute?, pattern?, target?, timeoutMs? }
// Both are added in the recorder, where the page is on screen; here they can be changed.
// The engines read them in runner/src/engine/valueCompare.js and elementFacts.js.
import { RuleVariables } from './RuleVariables';
import { useState } from 'react';
import { Button, Input, Select } from '../ui';
import { PAGE_CHOICES, TEXT_CHOICES, PART_CHOICES, OPS_WITHOUT_EXPECTED } from '../lib/compareChoices';
import { isGeneratedName } from '../lib/generatedValues';
import type { PageSpec, RememberSpec } from '../lib/stepWords.js';
import { SaveStep } from './SaveStep';
import { KEEPS_WITH_PART, elementSpec, keepProblem, keptBy, pageValueProblem, renamedFor } from '../lib/rememberStep';
import { KeepMoreFields, KeepSelect, type KeepMore } from './KeepSelect';
import type { OtherElements } from '../lib/sizeRule';
import { TagCheckEditor } from './TagCheckFields';
import type { TagSpec } from '../lib/tagCheck';

const parse = <T,>(value: string | null): T => { try { return (JSON.parse(value || '{}') || {}) as T; } catch { return {} as T; } };

export function PageCheckEditor(props: { value: string | null; onSave: (value: string) => void; variables?: string[] }) {
  const spec = parse<PageSpec>(props.value);
  return spec.what === 'tag' ? <TagCheckEditor {...props} value={spec as TagSpec} /> : <AddressOrTextEditor {...props} />;
}
function AddressOrTextEditor({ value, onSave, variables = [] }: { value: string | null; onSave: (value: string) => void; variables?: string[] }) {
  const parsed = parse<PageSpec>(value);
  type What = 'address' | 'title' | 'text';
  const whatOf = (w: unknown): What => (w === 'title' || w === 'text' ? w : 'address');
  const [what, setWhatRaw] = useState<What>(whatOf(parsed.what));
  const [op, setOp] = useState(parsed.op || 'contains');
  const [text, setText] = useState(parsed.value || '');
  const [part, setPart] = useState(parsed.part || '');
  const bare = OPS_WITHOUT_EXPECTED.has(op);
  // The page's text takes a pattern only: a plain text is the "Text is on the page" step.
  const setWhat = (w: What) => { setWhatRaw(w); if (w === 'text') setOp('matches'); else if (there) setOp('contains'); if (w !== 'address') setPart(''); };
  // Is a plain text there at all, shown or hidden: not a pattern.
  const there = what === 'text' && (op === 'present' || op === 'absent');
  const dirty = what !== whatOf(parsed.what) || op !== (parsed.op || 'contains') || text !== (parsed.value || '') || part !== (parsed.part || '');
  // A check that came from code compares capital and small letters too: kept as it is.
  const cased = parsed.matchCase === true && what === 'title';
  const save = () => onSave(JSON.stringify({ what, ...(what === 'address' && part ? { part } : {}), op, ...(bare && what !== 'text' ? {} : { value: text.trim() }), ...(cased ? { matchCase: true } : {}) }));
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="page-check-editor">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted">{what === 'text' ? 'A' : 'The page'}</span>
        <Select value={what} onChange={e => setWhat(e.target.value as What)} aria-label="The address, the title or a text of the page" className="!w-auto text-xs">
          <option value="address">address</option>
          <option value="title">title</option>
          <option value="text">text on the page</option>
        </Select>
        {what === 'address' && <Select value={part} onChange={e => setPart(e.target.value)} aria-label="Which part of the address" className="!w-auto text-xs">{PART_CHOICES.map(p => <option key={p.part} value={p.part}>{p.label}</option>)}</Select>}
        <Select value={op} onChange={e => setOp(e.target.value)} aria-label="How it should compare" className="!w-auto text-xs">
          {(what === 'text' ? TEXT_CHOICES : PAGE_CHOICES).map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
        </Select>
        <Input value={text} onChange={e => setText(e.target.value)} placeholder={there ? 'Settings' : what === 'text' ? 'Order A-\\d{4} confirmed' : op === 'matches' ? '^/orders/\\d+$' : what === 'title' ? 'Order confirmed' : '/checkout/success'} aria-label="What you expect" className={`!w-64 max-w-full text-xs ${what === 'address' || what === 'text' ? 'font-mono' : ''}`} />
        <SaveStep dirty={dirty} onSave={save} disabled={!text.trim() && !(bare && what !== 'text')} />
      </div>
      <p className="text-muted">
        {what === 'address'
          ? 'The address is compared as written: capital and small letters count, a closing slash does not.'
          : there ? 'The whole page is looked through, also what is hidden. Capital and small letters do not count.'
          : what === 'text'
            ? 'Passes when some text the page shows looks like the pattern (a regular expression, for people who know them; write /…/i to ignore capital and small letters). For a plain text use a "Text is on the page" step.'
            : cased ? 'The title is compared as written: capital and small letters count.'
            : 'A title that "contains" ignores capital and small letters; "is exactly" does not.'}
        {' '}{op === 'absent' ? 'It has 3 s to go away.' : 'The check waits up to 10 s for it.'}
      </p>
      <RuleVariables names={variables} onPick={name => setText(t => `${t}{{${name}}}`)} />
    </div>
  );
}

const NAME = /^[A-Z][A-Z0-9_]*$/;
const normalizeName = (raw: string) => raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+/, '');

// `usedBy`: the numbers of the later steps that use this name, so renaming it is not a
// silent break. `taken`: the names other steps of this test remember.
const MANY = new Set(['count', 'texts', 'textsAny', 'lowest', 'highest', 'total']);
export function RememberEditor({ value, onSave, usedBy = [], taken = [], others, frame, alsoGiven }: { /** the name is one the environment or a recorded secret has too */ alsoGiven?: (name: string) => { problem?: string; note?: string }; /** the frame this step's own element is in */ frame?: unknown[] | null; /** the other elements of the test: a gap is measured to one of them */ others?: OtherElements; value: string | null; onSave: (value: string) => void; usedBy?: number[]; taken?: string[] }) {
  const parsed = parse<RememberSpec>(value);
  const [name, setName] = useState(parsed.name || '');
  // A step that came from code reads the text an element holds, or a field's raw value:
  // shown as the nearest choice, and kept as it is while that choice is not changed.
  const page = parsed.from === 'js';
  const fromNow = keptBy(parsed);
  const [from, setFrom] = useState(fromNow);
  const [js, setJs] = useState(parsed.js || '');
  const moreNow: KeepMore = { called: (fromNow === 'style' ? parsed.style : fromNow === 'attribute' ? parsed.attribute : '') || '', other: parsed.other, side: parsed.side };
  const [more, setMore] = useState<KeepMore>(moreNow);
  const [pattern, setPattern] = useState(parsed.pattern || '');
  const [waitSeconds, setWaitSeconds] = useState(parsed.timeoutMs != null ? String(parsed.timeoutMs / 1000) : '');
  const same = name === (parsed.name || '') && js === (parsed.js || '') && from === fromNow && JSON.stringify(more) === JSON.stringify(moreNow) && pattern === (parsed.pattern || '')
    && waitSeconds === (parsed.timeoutMs != null ? String(parsed.timeoutMs / 1000) : '');
  let patternProblem: string | null = null;
  if (pattern.trim()) { try { const m = pattern.trim().match(/^\/(.+)\/([a-z]*)$/s); new RegExp(m ? m[1] : pattern.trim(), m ? m[2].replace(/[^dimsuy]/g, '') : ''); } catch { patternProblem = 'This pattern is not valid.'; } }
  const nameProblem = !name ? 'Give it a name.' : !NAME.test(name) ? 'Capital letters, digits and _ only, starting with a letter.' : isGeneratedName(name) ? 'That name is one a run fills in by itself.' : taken.includes(name) ? 'Another step of this test remembers a value under this name.' : alsoGiven?.(name).problem ?? null;
  // A step from code may take a part of anything: kept while it still keeps the same.
  const takesPart = page || KEEPS_WITH_PART.has(from) || (from === fromNow && !!parsed.pattern);
  const unsaid = page ? null : keepProblem(from, more, frame);
  // What it keeps changes: a name that says the old one changes too, unless later steps use it.
  const better = renamedFor(name, fromNow, from, taken);
  const choose = (next: string) => { if (!usedBy.length) setName(n => (n === (parsed.name || '') ? renamedFor(n, fromNow, next, taken) : null) ?? (next === fromNow ? parsed.name || n : renamedFor(n, from, next, taken) ?? n)); setFrom(next); setMore(next === fromNow ? moreNow : { called: '' }); };
  const renamed = !!parsed.name && name !== parsed.name && usedBy.length > 0;
  const save = () => {
    // What is not changed here stays as it was, also what only a step from code has.
    const { label: _l, sample: _s, pattern: _p, timeoutMs: _t, ...kept } = parsed, called = more.called.trim();
    const next: RememberSpec = page ? { ...kept, name, js: js.trim() } : from === fromNow ? { from: 'text', ...kept, name, ...(from === 'attribute' ? { attribute: called } : from === 'style' ? { style: called.toLowerCase() } : {}) } : elementSpec(name, from, more.called, parsed.target || '', parsed.which && MANY.has(from) ? { which: parsed.which } : {});
    if (from === 'gap') { next.other = more.other; if (more.side === 'across') next.side = 'across'; else delete next.side; }
    if (!next.target) delete next.target;
    if (pattern.trim() && takesPart) next.pattern = pattern.trim();
    const secs = parseFloat(waitSeconds);
    if (Number.isFinite(secs) && secs > 0) next.timeoutMs = Math.round(secs * 1000);
    onSave(JSON.stringify(next));
  };
  const cannotSave = !!nameProblem || (page && !!pageValueProblem(js)) || (takesPart && !!patternProblem) || !!unsaid;
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="remember-editor"
      onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement && !same && !cannotSave) { e.preventDefault(); save(); } }}>
      <div className="text-muted">
        {page ? 'Remembers a value of the page’s own scripts. Each run keeps whatever it is then.' : parsed.target ? <>Remembers a value from <span className="text-ink font-medium">{parsed.target}</span>. Each run keeps whatever is there then.</> : 'Remembers a value from the element. Each run keeps whatever is there then.'}
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <label htmlFor="remember-name" className="text-muted">Name</label>
        <div className="min-w-0">
          <Input id="remember-name" value={name} onChange={e => setName(normalizeName(e.target.value))} spellCheck={false} aria-label="Name of the remembered value" className="!w-56 max-w-full text-xs font-mono" />
          {nameProblem ? <div className="text-danger-fg mt-0.5">{nameProblem}</div> : <div className="text-subtle mt-0.5">Later steps use it as <span className="font-mono text-ink">{`{{${name}}}`}</span>. {alsoGiven?.(name).note}</div>}
        </div>
        <label htmlFor="remember-from" className="text-muted self-start pt-1.5">{page ? 'Which value' : 'What to remember'}</label>
        {page ? (
          <div className="min-w-0">
            <Input id="remember-from" value={js} onChange={e => setJs(e.target.value)} spellCheck={false} aria-label="The value’s name in the browser’s console" placeholder="window.innerHeight" className="!w-64 max-w-full text-xs font-mono" />
            {pageValueProblem(js) && <div className="text-danger-fg mt-0.5">{pageValueProblem(js)}</div>}
          </div>
        ) : <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <KeepSelect id="remember-from" value={from} onChange={choose} label="What to keep" className="!w-64 max-w-full text-xs" other={fromNow === 'other' ? 'What the code reads' : undefined} />
          <KeepMoreFields small keep={from} more={more} onChange={setMore} others={others} />
        </div>}
        {takesPart && <><label htmlFor="remember-pattern" className="text-muted">Only a part</label>
        <div className="min-w-0">
          <Input id="remember-pattern" value={pattern} onChange={e => setPattern(e.target.value)} placeholder="Order #(\S+)" spellCheck={false} className="!w-64 max-w-full text-xs font-mono" />
          {patternProblem ? <div className="text-danger-fg mt-0.5">{patternProblem}</div> : <div className="text-subtle mt-0.5">A pattern; the part in brackets is kept. Empty keeps all of it.</div>}
        </div></>}
        <label htmlFor="remember-wait" className="text-muted">Wait up to</label>
        <div className="flex items-center gap-1.5 text-muted">
          <Input id="remember-wait" type="number" min={0.5} step={0.5} value={waitSeconds} placeholder={from === 'time' ? '30' : MANY.has(from) ? '10' : '5'} onChange={e => setWaitSeconds(e.target.value)} className="!w-16 text-xs" />
          {from === 'time' || from === 'shown' ? 's for it to be shown' : 's for a value to be there'}
        </div>
      </div>
      {usedBy.length > 0 && (
        <p className="text-muted">
          {renamed ? `Step${usedBy.length === 1 ? '' : 's'} ${usedBy.join(', ')} use${usedBy.length === 1 ? 's' : ''} it: the new name is put in there too when you save.` : `Used by step${usedBy.length === 1 ? '' : 's'} ${usedBy.join(', ')}.`}
        </p>
      )}
      {!same && unsaid && <p className="text-danger-fg" data-testid="keep-problem">{unsaid}</p>}
      {better && usedBy.length > 0 && name === parsed.name && <p className="text-warning-fg" data-testid="name-says-old">The name still says {name}. Change it above if you like: the steps that use it follow.</p>}
      {usedBy.length === 0 && parsed.name && <p className="text-muted">No later step uses it yet. To check it, open this step’s menu and choose “Compare it with another value”, or write <span className="font-mono text-ink">{`{{${name || parsed.name}}}`}</span> in a later step.</p>}
      <SaveStep dirty={!same} onSave={save} disabled={cannotSave} />
    </div>
  );
}
