// "Call an API" (`api-call`) on the test page: what is sent, what its answer should be,
// and what to remember from it for the steps that follow. The value is JSON (runner
// apiCallSpec.js); the rules are the network checks' own, so they mean the same.
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import type { ApiCheck, ApiRemember, ApiSpec } from '../lib/stepWords.js';
import { AnswerFields, type AnswerLeaf } from './AnswerFields';
import { bodyText, bodyToSave, ruleForField, opsFor, bodyProblem as bodyProblemOf, sentAsForm, mustBeFields, formTextHint } from '../lib/apiCallEdit';
import { comparableNamesOf } from '../lib/valueTerms';
import { SaveStep } from './SaveStep';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];
// What each does, said first; the method's own name is the small print in brackets (the same words as the Add step dialog).
const METHOD_WORDS: Record<string, string> = { GET: 'Read something', POST: 'Make something new', PUT: 'Replace something', PATCH: 'Change a part of something', DELETE: 'Remove something', HEAD: 'Ask only whether it is there' };
// What a rule is about, and the ways it can compare.
const SUBJECTS: { id: string; label: string; field: string; needs?: 'path' | 'name'; ops: string[] }[] = [
  { id: 'status', label: 'Its status', field: 'status', ops: ['equals', 'notEquals', 'lt', 'gte', 'oneOf'] },
  { id: 'field', label: 'A field of its answer', field: 'responseBody', needs: 'path', ops: ['equals', 'notEquals', 'contains', 'exists', 'notExists', 'gt', 'gte', 'lt', 'lte', 'regex', 'isEmpty', 'isNotEmpty', 'lengthEquals', 'lengthGt', 'lengthLt', 'sortedAsc', 'sortedDesc', 'unique'] },
  { id: 'text', label: 'Its answer as text', field: 'responseBody', ops: ['contains', 'notContains', 'regex', 'isEmpty', 'isNotEmpty'] },
  { id: 'header', label: 'A header of its answer', field: 'responseHeader', needs: 'name', ops: ['equals', 'contains', 'exists', 'notExists', 'regex'] },
  { id: 'duration', label: 'The time it took (ms)', field: 'duration', ops: ['lt', 'lte'] },
];
const OP_LABELS: Record<string, string> = {
  equals: 'is', notEquals: 'is not', contains: 'contains', notContains: 'does not contain', regex: 'looks like (a pattern)', exists: 'is there', notExists: 'is not there',
  gt: 'is more than', gte: 'is at least', lt: 'is less than', lte: 'is at most', isEmpty: 'is empty', isNotEmpty: 'is not empty', oneOf: 'is one of', typeIs: 'is of the kind', isThere: 'is there, also when it holds nothing',
  lengthEquals: 'has this many items', lengthGt: 'has more items than', lengthLt: 'has fewer items than', sortedAsc: 'is sorted low to high', sortedDesc: 'is sorted high to low', unique: 'has no two the same',
};
const NO_VALUE = new Set(['exists', 'notExists', 'isThere', 'isEmpty', 'isNotEmpty', 'sortedAsc', 'sortedDesc', 'unique']);
const subjectOf = (c: ApiCheck) => (c.field === 'status' ? 'status' : c.field === 'duration' ? 'duration' : c.field === 'responseHeader' ? 'header' : c.path ? 'field' : 'text');
const NAME = /^[A-Z][A-Z0-9_]*$/;
const normalizeName = (raw: string) => raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+/, '');
// The rule "its status" brings when it is remembered: a 201 or a 409 is answered and remembered, so
// the steps after it can decide by it; a server error still fails the step. Removable like any rule.
export const STATUS_KEPT_RULE: ApiCheck = { field: 'status', op: 'lt', value: '500' };
const whereOf = (r: ApiRemember) => (r.field === 'responseHeader' ? 'header' : r.field === 'status' ? 'status' : 'field');

export function ApiCallEditor({ value, onSave, variables = [], lastAnswer = null, onCompare }: { value: string | null; onSave: (value: string) => void; variables?: string[]; /** what the test's last run kept of this step's answer */ lastAnswer?: Record<string, any> | null; /** "Compare it with another value": opens Add step set to a comparison of these names */ onCompare?: (names: string[]) => void }) {
  const parsed: ApiSpec = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [method, setMethod] = useState(String(parsed.method || 'GET').toUpperCase());
  const [url, setUrl] = useState(parsed.url || '');
  const [as, setAs] = useState<'browser' | 'plain'>(parsed.as === 'plain' ? 'plain' : 'browser');
  const [headers, setHeaders] = useState<[string, string][]>(Object.entries(parsed.headers || {}).map(([k, v]) => [k, String(v)]));
  const [body, setBody] = useState(bodyText(parsed.body));
  const [checks, setChecks] = useState<ApiCheck[]>(Array.isArray(parsed.checks) ? parsed.checks : []);
  const [remember, setRemember] = useState<ApiRemember[]>(Array.isArray(parsed.remember) ? parsed.remember : []);
  const [dirty, setDirty] = useState(false);
  const touch = () => setDirty(true);
  // The headers or the body changed: only then does the header decide again whether the body goes
  // out as form fields, so a step saved for another reason keeps what it has.
  const [sendChanged, setSendChanged] = useState(false);
  const touchSent = () => { setDirty(true); setSendChanged(true); };
  const hasBody = method !== 'GET' && method !== 'HEAD';
  // A field chosen from the last run's answer: a rule about it, or a value to remember.
  const answered = lastAnswer ? (lastAnswer.matched?.[0] ?? lastAnswer.candidates?.[0] ?? null) : null;
  const checkField = (leaf: AnswerLeaf) => {
    const rule: ApiCheck = ruleForField(leaf);
    setChecks(cs => [...cs.filter(c => !(c.field === 'responseBody' && c.path === leaf.path)), rule]);
    touch();
  };
  const rememberField = (leaf: AnswerLeaf) => {
    const taken = new Set(remember.map(r => r.name));
    let name = normalizeName(leaf.key.replace(/([a-z0-9])([A-Z])/g, '$1_$2')) || 'VALUE';
    for (let n = 2; taken.has(name); n++) name = `${name.replace(/_\d+$/, '')}_${n}`;
    if (remember.some(r => r.field !== 'responseHeader' && r.path === leaf.path)) return;
    setRemember(rs => [...rs, { name, field: 'responseBody', path: leaf.path }]);
    touch();
  };

  const setCheck = (i: number, patch: Partial<ApiCheck>) => { setChecks(cs => cs.map((c, k) => (k === i ? { ...c, ...patch } : c))); touch(); };
  const setSubject = (i: number, id: string) => {
    const s = SUBJECTS.find(x => x.id === id)!;
    setChecks(cs => cs.map((c, k) => (k === i ? { field: s.field, op: s.ops[0], value: id === 'status' ? '200' : '', ...(s.needs === 'path' ? { path: c.path || '$.' } : {}), ...(s.needs === 'name' ? { name: c.name || '' } : {}), ...(id === 'duration' ? { warnOnly: true } : {}) } : c)));
    touch();
  };
  const setKeep = (i: number, patch: Partial<ApiRemember>) => { setRemember(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); touch(); };
  // Where a remembered value is read from: a field, a header, or the status the call answered.
  const setWhere = (i: number, where: string) => {
    const r = remember[i];
    if (where === 'status') {
      setKeep(i, { field: 'status', path: undefined, headerName: undefined, name: r.name || (remember.some(x => x.name === 'STATUS') ? r.name : 'STATUS') });
      if (!checks.some(c => c.field === 'status')) setChecks(cs => [...cs, STATUS_KEPT_RULE]);
      return;
    }
    setKeep(i, where === 'header' ? { field: 'responseHeader', headerName: r.headerName || '', path: undefined } : { field: 'responseBody', path: r.path || '$.id', headerName: undefined });
  };
  // What may be compared of what is saved (a value kept from a token or a password is not offered).
  const comparable = onCompare ? comparableNamesOf({ action_type: 'api-call', value }) : [];

  // Form fields: the header Content-Type application/x-www-form-urlencoded and a body written
  // { "name": "value" } (lib/apiCallEdit.ts sentAsForm), said while the person types.
  const sending = { stored: parsed.bodyAs, headers, text: body, hasBody, changed: sendChanged };
  const asForm = sentAsForm(sending);
  const bodyProblem = bodyProblemOf(body, hasBody, mustBeFields(sending));
  const formHint = formTextHint(headers, body, hasBody);
  const names = remember.map(r => r.name);
  const problems = [
    !url.trim() ? 'The address is missing.' : null,
    checks.some(c => !NO_VALUE.has(c.op) && String(c.value ?? '').trim() === '') ? 'A rule has nothing to compare with.' : null,
    checks.some(c => (subjectOf(c) === 'field' && !/^\$/.test(String(c.path || ''))) || (subjectOf(c) === 'header' && !String(c.name || '').trim())) ? 'A rule does not say which field or header.' : null,
    remember.some(r => !NAME.test(r.name)) ? 'A remembered name needs capital letters, digits and underscores, starting with a letter.' : null,
    new Set(names).size !== names.length ? 'Two remembered values have the same name.' : null,
    remember.some(r => (r.field === 'status' ? false : r.field === 'responseHeader' ? !String(r.headerName || '').trim() : !/^\$/.test(String(r.path || '')))) ? 'A remembered value does not say where it is read from.' : null,
  ].filter(Boolean) as string[];

  const save = () => {
    const h: Record<string, string> = {};
    for (const [k, v] of headers) if (k.trim()) h[k.trim()] = v;
    const out: Record<string, unknown> = { ...parsed, method, url: url.trim(), as, headers: h, body: bodyToSave(parsed.body, body, hasBody, asForm), checks, remember };
    if (asForm) out.bodyAs = 'form'; else delete out.bodyAs;
    onSave(JSON.stringify(out));
    setDirty(false);
  };
  const label = 'block text-xs font-medium text-muted mb-1';

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-3" data-testid="api-call-editor">
      <div className="grid grid-cols-1 sm:grid-cols-[15rem_minmax(0,1fr)] gap-2">
        <div>
          <label className={label}>What the call does</label>
          <Select value={method} onChange={e => { setMethod(e.target.value); touch(); }} aria-label="Kind of call (method)" className="w-full text-xs">{METHODS.map(m => <option key={m} value={m}>{METHOD_WORDS[m] ? `${METHOD_WORDS[m]} (${m})` : m}</option>)}</Select>
        </div>
        <div>
          <label className={label}>Address</label>
          <Input value={url} onChange={e => { setUrl(e.target.value); touch(); }} placeholder="/api/orders or https://api.example.com/orders" aria-label="Address" className="w-full text-xs font-mono" />
        </div>
      </div>
      <div>
        <label className={label}>Sent</label>
        <Select value={as} onChange={e => { setAs(e.target.value as 'browser' | 'plain'); touch(); }} aria-label="How the call is sent" className="!w-auto text-xs">
          <option value="browser">as the test's browser: with the sign-in it has</option>
          <option value="plain">on its own: no cookies</option>
        </Select>
        <p className="mt-1 text-subtle">{as === 'browser' ? 'A cookie the answer sets is the browser\'s from then on, so a test can sign in through the API and go on signed in.' : 'For an API that takes a key or a token in a header, set below.'}</p>
      </div>

      <div>
        <div className="flex items-center justify-between"><span className={label}>Headers</span><button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setHeaders(h => [...h, ['', '']]); touchSent(); }}><Plus className="w-3 h-3" aria-hidden /> Add a header</button></div>
        {headers.length === 0 && <p className="text-subtle">None. A body that is JSON is sent as JSON without one.</p>}
        <ul className="space-y-1.5">
          {headers.map(([k, v], i) => (
            <li key={i} className="flex items-center gap-1.5">
              <Input value={k} onChange={e => { setHeaders(h => h.map((x, n) => (n === i ? [e.target.value, x[1]] : x))); touchSent(); }} placeholder="Authorization" aria-label="Header name" className="!w-44 text-xs font-mono" />
              <Input value={v} onChange={e => { setHeaders(h => h.map((x, n) => (n === i ? [x[0], e.target.value] : x))); touchSent(); }} placeholder="Bearer {{API_TOKEN}}" aria-label="Header value" className="flex-1 min-w-0 text-xs font-mono" />
              <IconButton size="sm" tone="danger" label="Remove this header" onClick={() => { setHeaders(h => h.filter((_, n) => n !== i)); touchSent(); }}><X /></IconButton>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-subtle">Keep a key or a token in an environment as a secret variable and write it here as <span className="font-mono">{'{{API_TOKEN}}'}</span>: it is sent, and never shown on a run.</p>
      </div>

      {hasBody && (
        <div>
          <label className={label} htmlFor="api-body">Body</label>
          <textarea id="api-body" value={body} onChange={e => { setBody(e.target.value); touchSent(); }} rows={Math.min(10, Math.max(3, body.split('\n').length))} placeholder={'{ "sku": "LINEN-1", "qty": 2 }'} spellCheck={false}
            className="w-full px-2.5 py-2 border border-line-strong rounded-md bg-card text-ink text-xs font-mono outline-none focus:ring-2 focus:ring-brand-300" />
          {bodyProblem && <p className="mt-1 text-danger-fg">{bodyProblem}</p>}
          {asForm && <p className="mt-1 text-subtle">Sent as form fields.</p>}
          {formHint && <p className="mt-1 text-warning-fg">{formHint}</p>}
        </div>
      )}

      {answered && <AnswerFields body={answered.responseBody} onCheck={checkField} onRemember={rememberField} />}
      <div>
        <div className="flex items-center justify-between"><span className={label}>What its answer should be</span><button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setChecks(c => [...c, { field: 'status', op: 'equals', value: '200' }]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> Add a rule</button></div>
        {checks.length === 0 && <p className="text-subtle">No rule yet: the step passes when the call answers without an error (a status below 400).</p>}
        <ul className="space-y-1.5">
          {checks.map((c, i) => {
            const id = subjectOf(c);
            const subject = SUBJECTS.find(s => s.id === id)!;
            return (
              <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="api-rule">
                <Select value={id} onChange={e => setSubject(i, e.target.value)} aria-label="What the rule is about" className="!w-auto text-xs">{SUBJECTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
                {subject.needs === 'path' && <Input value={c.path || ''} onChange={e => setCheck(i, { path: e.target.value })} placeholder="$.order.status" aria-label="The field, as a JSON path" className="!w-40 text-xs font-mono" />}
                {subject.needs === 'name' && <Input value={c.name || ''} onChange={e => setCheck(i, { name: e.target.value })} placeholder="Content-Type" aria-label="The header's name" className="!w-36 text-xs font-mono" />}
                <Select value={c.op} onChange={e => setCheck(i, { op: e.target.value })} aria-label="How it should compare" className="!w-auto text-xs">{opsFor(subject.ops, c.op).map(op => <option key={op} value={op}>{OP_LABELS[op] || op}</option>)}</Select>
                {!NO_VALUE.has(c.op) && <Input value={String(c.value ?? '')} onChange={e => setCheck(i, { value: e.target.value })} placeholder={id === 'status' ? '200' : id === 'duration' ? '800' : c.op === 'oneOf' ? '200, 201' : 'paid'} aria-label="What you expect" className="!w-36 text-xs" />}
                {id === 'duration' && <label className="inline-flex items-center gap-1 text-muted"><input type="checkbox" checked={c.warnOnly !== false} onChange={e => setCheck(i, { warnOnly: e.target.checked })} /> warn only</label>}
                <IconButton size="sm" tone="danger" label="Remove this rule" onClick={() => { setChecks(cs => cs.filter((_, n) => n !== i)); touch(); }}><X /></IconButton>
              </li>
            );
          })}
        </ul>
        {checks.some(c => subjectOf(c) === 'field') && <p className="mt-1 text-subtle">A field is named by its path in the JSON answer: <span className="font-mono">$.id</span>, <span className="font-mono">$.items[0].price</span>, <span className="font-mono">$.items[*].name</span> for every item.</p>}
      </div>

      <div>
        <div className="flex items-center justify-between"><span className={label}>Remember from its answer</span><button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setRemember(r => [...r, { name: '', field: 'responseBody', path: '$.id' }]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> Remember a value</button></div>
        {remember.length === 0 && <p className="text-subtle">Nothing. A remembered value (an id, a token) is used by the steps after this one as <span className="font-mono">{'{{NAME}}'}</span>.</p>}
        <ul className="space-y-1.5">
          {remember.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="api-remember">
              <Input value={r.name} onChange={e => setKeep(i, { name: normalizeName(e.target.value) })} placeholder="ORDER_ID" aria-label="The name later steps use" className="!w-36 text-xs font-mono" />
              <span className="text-muted">is</span>
              <Select value={whereOf(r)} onChange={e => setWhere(i, e.target.value)} aria-label="Where it is read from" className="!w-auto text-xs">
                <option value="field">the field</option>
                <option value="header">the header</option>
                <option value="status">its status</option>
              </Select>
              {r.field === 'status'
                ? null
                : r.field === 'responseHeader'
                  ? <Input value={r.headerName || ''} onChange={e => setKeep(i, { headerName: e.target.value })} placeholder="Location" aria-label="The header's name" className="!w-36 text-xs font-mono" />
                  : <Input value={r.path || ''} onChange={e => setKeep(i, { path: e.target.value })} placeholder="$.id" aria-label="The field, as a JSON path" className="!w-40 text-xs font-mono" />}
              <IconButton size="sm" tone="danger" label="Do not remember this" onClick={() => { setRemember(rs => rs.filter((_, n) => n !== i)); touch(); }}><X /></IconButton>
            </li>
          ))}
        </ul>
        {comparable.length > 0 && onCompare && (
          <button type="button" className="mt-1 text-brand-700 hover:underline text-xs" onClick={() => onCompare(comparable)}>Compare it with another value</button>
        )}
      </div>

      {variables.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted mr-1">Remembered earlier, to use in the address, a header, the body or a rule:</span>
          {variables.map(name => <span key={name} className="font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink">{`{{${name}}}`}</span>)}
        </div>
      )}
      {dirty && problems.length > 0 && <ul className="text-danger-fg space-y-0.5">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      <div className="flex items-center gap-2">
        <SaveStep dirty={dirty} onSave={save} disabled={problems.length > 0 || !!bodyProblem} />
        <span className="text-subtle">The call waits up to 15 s for an answer. In the cloud it cannot reach a private or local address; on a computer and from the command line it can. A run in your own browser does not follow a redirect.</span>
      </div>
    </div>
  );
}
