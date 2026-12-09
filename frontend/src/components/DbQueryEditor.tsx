// "Check the database" (`db-query`) on the test page: where the database is, what to ask
// it, what its answer should be and what to remember from it. The value is JSON (runner
// dbQuery.js).
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import { COMPARE_CHOICES } from '../lib/compareChoices';
import { SaveStep } from './SaveStep';

interface DbCheck { kind: 'rows' | 'cell'; op: string; value?: string | number; column?: string; row?: number }
interface DbRemember { name: string; column: string; row?: number }
interface DbSpec { connection?: string; query?: string; write?: boolean; checks?: DbCheck[]; remember?: DbRemember[]; timeoutMs?: number }
const ROW_OPS = [{ op: 'equals', label: 'exactly' }, { op: 'gte', label: 'at least' }, { op: 'lte', label: 'at most' }, { op: 'gt', label: 'more than' }, { op: 'lt', label: 'fewer than' }];
const NO_VALUE = new Set(['empty', 'notEmpty']);
const NAME = /^[A-Z][A-Z0-9_]*$/;
const normalizeName = (raw: string) => raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+/, '');
// An address typed in full, with a password in it: it belongs in an environment, as a secret.
const holdsPassword = (text: string) => /^[a-z]+:\/\/[^/\s:@]+:[^@\s]+@/i.test(text.trim());

export function DbQueryEditor({ value, onSave, variables = [], lastAnswer = null }: { value: string | null; onSave: (value: string) => void; variables?: string[]; /** what the test's last run kept of this step's answer: its columns are offered by name */ lastAnswer?: Record<string, any> | null }) {
  const columns: string[] = Array.isArray(lastAnswer?.preview?.columns) ? lastAnswer!.preview.columns.map(String) : [];
  const parsed: DbSpec = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [connection, setConnection] = useState(parsed.connection || '{{DATABASE_URL}}');
  const [query, setQuery] = useState(parsed.query || '');
  const [write, setWrite] = useState(parsed.write === true);
  const [checks, setChecks] = useState<DbCheck[]>(Array.isArray(parsed.checks) ? parsed.checks : []);
  const [remember, setRemember] = useState<DbRemember[]>(Array.isArray(parsed.remember) ? parsed.remember : []);
  const [dirty, setDirty] = useState(false);
  const touch = () => setDirty(true);
  const setCheck = (i: number, patch: Partial<DbCheck>) => { setChecks(cs => cs.map((c, k) => (k === i ? { ...c, ...patch } : c))); touch(); };
  const setKeep = (i: number, patch: Partial<DbRemember>) => { setRemember(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); touch(); };

  const names = remember.map(r => r.name);
  const problems = [
    !connection.trim() ? 'Name the variable that holds the database\'s address.' : null,
    !query.trim() ? 'The query is missing.' : null,
    checks.some(c => (c.kind === 'rows' ? !(Number.isInteger(Number(c.value)) && Number(c.value) >= 0) : !String(c.column ?? '').trim() || (!NO_VALUE.has(c.op) && String(c.value ?? '').trim() === ''))) ? 'A rule is not complete.' : null,
    remember.some(r => !NAME.test(r.name) || !String(r.column ?? '').trim()) ? 'A remembered value needs a name (capital letters, digits, underscores) and a column.' : null,
    new Set(names).size !== names.length ? 'Two remembered values have the same name.' : null,
  ].filter(Boolean) as string[];
  const save = () => { onSave(JSON.stringify({ ...parsed, connection: connection.trim(), query, write, checks, remember })); setDirty(false); };
  const label = 'block text-xs font-medium text-muted mb-1';

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-3" data-testid="db-query-editor">
      {columns.length > 0 && <datalist id="db-answer-columns">{columns.map(c => <option key={c} value={c} />)}</datalist>}
      <div>
        <label className={label}>The database <span className="font-normal text-subtle">(DATABASE_URL: where it is and its password, kept under Environments)</span></label>
        <Input value={connection} onChange={e => { setConnection(e.target.value); touch(); }} placeholder="{{DATABASE_URL}}" aria-label="The variable that holds the database's address" className="w-full text-xs font-mono" />
        {holdsPassword(connection)
          ? <p className="mt-1 text-danger-fg">This address has a password in it, and a step is read by everyone who can open the test. Put the address in an environment as a secret variable (for example DATABASE_URL) and write {'{{DATABASE_URL}}'} here.</p>
          : <p className="mt-1 text-subtle">The name of an environment's secret variable that holds the address: <span className="font-mono">postgres://user:password@host:5432/database</span> or <span className="font-mono">mysql://…</span> (also MariaDB). Add <span className="font-mono">?sslmode=require</span> for a database that only takes encrypted connections.</p>}
      </div>
      <div>
        <label className={label} htmlFor="db-query">What to ask the database <span className="font-normal text-subtle">(in the database's language, SQL; a developer can write it)</span></label>
        <textarea id="db-query" value={query} onChange={e => { setQuery(e.target.value); touch(); }} rows={Math.min(12, Math.max(3, query.split('\n').length))} placeholder={'select status, total from orders where number = {{ORDER_NUMBER}}'} spellCheck={false}
          className="w-full px-2.5 py-2 border border-line-strong rounded-md bg-card text-ink text-xs font-mono outline-none focus:ring-2 focus:ring-brand-300" />
        <p className="mt-1 text-subtle">A value of the run is written as <span className="font-mono">{'{{NAME}}'}</span>, without quotes: it is handed to the database as a value, never pasted into the query, so a text with a quote in it cannot change what the query does.</p>
      </div>
      <label className="flex items-start gap-2 text-ink">
        <input type="checkbox" checked={write} onChange={e => { setWrite(e.target.checked); touch(); }} className="mt-0.5" />
        <span>This query changes data <span className="text-subtle">(an insert, an update, a delete: to make what the test needs, or to clean up). Without this the query is run so that it cannot change anything.</span></span>
      </label>

      <div>
        <div className="flex items-center justify-between"><span className={label}>What its answer should be</span>
          <span className="flex gap-3">
            <button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setChecks(c => [...c, { kind: 'rows', op: 'equals', value: 1 }]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> How many rows</button>
            <button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setChecks(c => [...c, { kind: 'cell', column: '', row: 1, op: 'equals', value: '' }]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> A value</button>
          </span>
        </div>
        {checks.length === 0 && <p className="text-subtle">No rule yet: the step passes when the database runs the query without an error.</p>}
        <ul className="space-y-1.5">
          {checks.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="db-rule">
              {c.kind === 'rows' ? (
                <>
                  <span className="text-muted">It gives</span>
                  <Select value={c.op} onChange={e => setCheck(i, { op: e.target.value })} aria-label="How many" className="!w-auto text-xs">{ROW_OPS.map(o => <option key={o.op} value={o.op}>{o.label}</option>)}</Select>
                  <Input type="number" min={0} value={String(c.value ?? 0)} onChange={e => setCheck(i, { value: Math.max(0, Math.floor(Number(e.target.value)) || 0) })} aria-label="Rows" className="!w-20 text-xs" />
                  <span className="text-muted">rows</span>
                </>
              ) : (
                <>
                  <span className="text-muted">Column</span>
                  <Input value={String(c.column ?? '')} onChange={e => setCheck(i, { column: e.target.value })} placeholder="status" aria-label="Column" list={columns.length ? 'db-answer-columns' : undefined} className="!w-32 text-xs font-mono" />
                  <span className="text-muted">in row</span>
                  <Input type="number" min={1} value={String(c.row ?? 1)} onChange={e => setCheck(i, { row: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} aria-label="Row" className="!w-16 text-xs" />
                  <Select value={c.op} onChange={e => setCheck(i, { op: e.target.value })} aria-label="How it should compare" className="!w-auto text-xs">{COMPARE_CHOICES.map(o => <option key={o.op} value={o.op}>{o.label}</option>)}</Select>
                  {!NO_VALUE.has(c.op) && <Input value={String(c.value ?? '')} onChange={e => setCheck(i, { value: e.target.value })} placeholder="paid" aria-label="What you expect" className="!w-36 text-xs" />}
                </>
              )}
              <IconButton size="sm" tone="danger" label="Remove this rule" onClick={() => { setChecks(cs => cs.filter((_, n) => n !== i)); touch(); }}><X /></IconButton>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <div className="flex items-center justify-between"><span className={label}>Remember from its answer</span><button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setRemember(r => [...r, { name: '', column: '', row: 1 }]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> Remember a value</button></div>
        {columns.length > 0 && <p className="text-subtle" data-testid="db-columns">The last run's answer had the columns {columns.map((c, i) => <span key={c} className="font-mono text-ink">{i ? ', ' : ''}{c}</span>)}: start typing one in a Column box to choose it.</p>}
        {remember.length === 0 && <p className="text-subtle">Nothing. A remembered value is used by the steps after this one as <span className="font-mono">{'{{NAME}}'}</span>.</p>}
        <ul className="space-y-1.5">
          {remember.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="db-remember">
              <Input value={r.name} onChange={e => setKeep(i, { name: normalizeName(e.target.value) })} placeholder="USER_ID" aria-label="The name later steps use" className="!w-36 text-xs font-mono" />
              <span className="text-muted">is column</span>
              <Input value={r.column} onChange={e => setKeep(i, { column: e.target.value })} placeholder="id" aria-label="Column" list={columns.length ? 'db-answer-columns' : undefined} className="!w-32 text-xs font-mono" />
              <span className="text-muted">in row</span>
              <Input type="number" min={1} value={String(r.row ?? 1)} onChange={e => setKeep(i, { row: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} aria-label="Row" className="!w-16 text-xs" />
              <IconButton size="sm" tone="danger" label="Do not remember this" onClick={() => { setRemember(rs => rs.filter((_, n) => n !== i)); touch(); }}><X /></IconButton>
            </li>
          ))}
        </ul>
      </div>

      {variables.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted mr-1">Remembered earlier, to use in the query or a rule:</span>
          {variables.map(name => <span key={name} className="font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink">{`{{${name}}}`}</span>)}
        </div>
      )}
      {dirty && problems.length > 0 && <ul className="text-danger-fg space-y-0.5">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      <div className="flex items-center gap-2">
        <SaveStep dirty={dirty} onSave={save} disabled={problems.length > 0} />
        <span className="text-subtle">A run in the cloud reaches only a database that is open to the internet; a run on your computer reaches what your computer reaches. A run in your own browser does not do this step.</span>
      </div>
    </div>
  );
}
