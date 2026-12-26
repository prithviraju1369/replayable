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
import { elementSpec, pageValueProblem } from '../lib/rememberStep';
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
export function RememberEditor({ value, onSave, usedBy = [], taken = [] }: { value: string | null; onSave: (value: string) => void; usedBy?: number[]; taken?: string[] }) {
  const parsed = parse<RememberSpec>(value);
  const [name, setName] = useState(parsed.name || '');
  // A step that came from code reads the text an element holds, or a field's raw value:
  // shown as the nearest choice, and kept as it is while that choice is not changed.
  type Keep = 'text' | 'value' | 'attribute' | 'height' | 'width' | 'other';
  const page = parsed.from === 'js';
  const fromNow: Keep = parsed.from === 'value' || parsed.from === 'raw' ? 'value' : parsed.from === 'attribute' ? 'attribute' : parsed.from === 'size' && (parsed.size === 'height' || parsed.size === 'width') ? parsed.size : parsed.from && !['text', 'content'].includes(parsed.from) ? 'other' : 'text';
  const [from, setFrom] = useState<Keep>(fromNow);
  const [js, setJs] = useState(parsed.js || '');
  const [attribute, setAttribute] = useState(parsed.attribute || '');
  const [pattern, setPattern] = useState(parsed.pattern || '');
  const [waitSeconds, setWaitSeconds] = useState(parsed.timeoutMs != null ? String(parsed.timeoutMs / 1000) : '');
  const same = name === (parsed.name || '') && js === (parsed.js || '') && from === fromNow && attribute === (parsed.attribute || '') && pattern === (parsed.pattern || '')
    && waitSeconds === (parsed.timeoutMs != null ? String(parsed.timeoutMs / 1000) : '');
  let patternProblem: string | null = null;
  if (pattern.trim()) { try { const m = pattern.trim().match(/^\/(.+)\/([a-z]*)$/s); new RegExp(m ? m[1] : pattern.trim(), m ? m[2].replace(/[^dimsuy]/g, '') : ''); } catch { patternProblem = 'This pattern is not valid.'; } }
  const nameProblem = !name ? 'Give it a name.' : !NAME.test(name) ? 'Capital letters, digits and _ only, starting with a letter.' : isGeneratedName(name) ? 'That name is one a run fills in by itself.' : taken.includes(name) ? 'Another step of this test remembers a value under this name.' : null;
  const renamed = !!parsed.name && name !== parsed.name && usedBy.length > 0;
  const save = () => {
    // What is not changed here stays as it was, also what only a step from code has.
    const { label: _l, sample: _s, attribute: _a, pattern: _p, timeoutMs: _t, ...kept } = parsed;
    const next: RememberSpec = page ? { ...kept, name, js: js.trim() } : from === fromNow ? { from: 'text', ...kept, name } : { ...elementSpec(name, from, attribute, parsed.target || '') };
    if (!next.target) delete next.target;
    if (from === 'attribute' && attribute.trim()) next.attribute = attribute.trim(); else if (from === fromNow && parsed.from !== 'attribute' && parsed.attribute) next.attribute = parsed.attribute;
    if (pattern.trim()) next.pattern = pattern.trim();
    const secs = parseFloat(waitSeconds);
    if (Number.isFinite(secs) && secs > 0) next.timeoutMs = Math.round(secs * 1000);
    onSave(JSON.stringify(next));
  };
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="remember-editor">
      <div className="text-muted">
        {page ? 'Remembers a value of the page’s own scripts. Each run keeps whatever it is then.' : parsed.target ? <>Remembers a value from <span className="text-ink font-medium">{parsed.target}</span>. Each run keeps whatever is there then.</> : 'Remembers a value from the element. Each run keeps whatever is there then.'}
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <label htmlFor="remember-name" className="text-muted">Name</label>
        <div className="min-w-0">
          <Input id="remember-name" value={name} onChange={e => setName(normalizeName(e.target.value))} spellCheck={false} aria-label="Name of the remembered value" className="!w-56 max-w-full text-xs font-mono" />
          {nameProblem ? <div className="text-danger-fg mt-0.5">{nameProblem}</div> : <div className="text-subtle mt-0.5">Later steps use it as <span className="font-mono text-ink">{`{{${name}}}`}</span>.</div>}
        </div>
        <label htmlFor="remember-from" className="text-muted">Keep</label>
        {page ? (
          <div className="min-w-0">
            <Input id="remember-from" value={js} onChange={e => setJs(e.target.value)} spellCheck={false} aria-label="The value’s name in the browser’s console" placeholder="window.innerHeight" className="!w-64 max-w-full text-xs font-mono" />
            {pageValueProblem(js) && <div className="text-danger-fg mt-0.5">{pageValueProblem(js)}</div>}
          </div>
        ) : <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <Select id="remember-from" value={from} onChange={e => setFrom(e.target.value as Keep)} className="!w-auto text-xs">
            <option value="text">the text it shows</option>
            <option value="value">what the field holds</option>
            <option value="attribute">one of its details</option>
            <option value="height">its height</option>
            <option value="width">its width</option>
            {fromNow === 'other' && <option value="other">what the code reads</option>}
          </Select>
          {from === 'attribute' && <Input value={attribute} onChange={e => setAttribute(e.target.value)} placeholder="href, data-id…" aria-label="The detail (attribute) to keep" className="!w-36 text-xs font-mono" />}
        </div>}
        <label htmlFor="remember-pattern" className="text-muted">Only a part</label>
        <div className="min-w-0">
          <Input id="remember-pattern" value={pattern} onChange={e => setPattern(e.target.value)} placeholder="Order #(\S+)" spellCheck={false} className="!w-64 max-w-full text-xs font-mono" />
          {patternProblem ? <div className="text-danger-fg mt-0.5">{patternProblem}</div> : <div className="text-subtle mt-0.5">A pattern; the part in brackets is kept. Empty keeps all of it.</div>}
        </div>
        <label htmlFor="remember-wait" className="text-muted">Wait up to</label>
        <div className="flex items-center gap-1.5 text-muted">
          <Input id="remember-wait" type="number" min={0.5} step={0.5} value={waitSeconds} placeholder="5" onChange={e => setWaitSeconds(e.target.value)} className="!w-16 text-xs" />
          s for a value to be there
        </div>
      </div>
      {usedBy.length > 0 && (
        <p className={renamed ? 'text-warning-fg' : 'text-muted'}>
          {renamed ? `Step${usedBy.length === 1 ? '' : 's'} ${usedBy.join(', ')} still use${usedBy.length === 1 ? 's' : ''} {{${parsed.name}}}: change ${usedBy.length === 1 ? 'it' : 'them'} too, or the run will not start.` : `Used by step${usedBy.length === 1 ? '' : 's'} ${usedBy.join(', ')}.`}
        </p>
      )}
      {usedBy.length === 0 && parsed.name && <p className="text-muted">No later step uses it yet: put <span className="font-mono text-ink">{`{{${parsed.name}}}`}</span> into a step's value, or pick it under "Use a variable".</p>}
      <SaveStep dirty={!same} onSave={save} disabled={!!nameProblem || (page && !!pageValueProblem(js)) || !!patternProblem || (from === 'attribute' && !attribute.trim())} />
    </div>
  );
}
