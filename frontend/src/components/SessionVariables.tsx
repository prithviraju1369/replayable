// The parts of the test page that deal with environments, variables and datasets:
//   EnvironmentChoice   the environment selector of the run dialog
//   StepValueCell       a step's value, with "Use a variable" and "Make this a variable"
//   DatasetRunDialog    "Run once per row", and (secondary) a separate copy per row
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, Link } from 'react-router';
import { toast } from 'sonner';
import { Braces, Check, ChevronDown, ChevronRight, Database, Pencil, Play, Table2, X } from 'lucide-react';
import { fetchDatasets, generateSessionsMulti, fetchDatasetCopies, fetchDevices, type DeviceProfile } from '../lib/api';
import { useConfirm } from '../ui/confirm';
import {
  listEnvironments, listEnvVariables, saveEnvVariable, listDatasets, listDatasetRows, runDataset,
  keyProblem, guessSecret, isTransportKey, isEnvironmentOnlyKey, ADVANCED_KEYS, NO_ENVIRONMENT,
} from '../lib/envData';
import type { DatasetColumn, DatasetInfo, DatasetRowData } from '../lib/envData';
import { describeRoute } from '../lib/runRoute';
import { useRunRoute, useComputerConnecting } from '../lib/useRunRoute';
import { useDesktopStatus } from '../lib/desktop';
import { RunPlace } from './RunPlace';
import type { Action, Session } from '../types';
import { Button, IconButton, Input, Select, Callout, useDialog } from '../ui';
import { DATE_FORMATS, isDateField, takesADay, dateFormatFor, fieldTakes, generatedFor, madeWithFieldsFor, DAY_UNITS, numberName, lettersName, dayName, smallerUnits } from '../lib/generatedValues';
import type { MadeKind, DayUnit } from '../lib/generatedValues';
import { UNSAVED_LABEL, useUnsaved } from './SaveStep';

type EnvRef = { id: string; name: string };
const failed = (err: any, fallback: string) => toast.error(err?.message || fallback, { duration: 8000 });

// ── What a step can name ─────────────────────────────────────────────────────

export interface SessionVariableNames {
  environments: EnvRef[];
  canManageEnvironments: boolean;
  defaultEnvironmentId: string | null;
  /** names of the default environment's variables a step may use (no headers, no proxy) */
  environmentNames: string[];
  /** of those, the ones that are not secret: what an "only if" may decide by (whether it ran would tell something of a secret) */
  plainEnvironmentNames: string[];
  /** names of the secrets recorded with the test */
  recordedNames: string[];
  /** the time zone the default environment sets for the run's browser (BROWSER_TIMEZONE), or null */
  timeZone: string | null;
  reload: () => void;
}

export function useSessionVariables(session: Pick<Session, 'id' | 'default_environment_id' | 'secret_names'> | null): SessionVariableNames {
  const [environments, setEnvironments] = useState<EnvRef[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [environmentNames, setEnvironmentNames] = useState<string[]>([]);
  const [plainEnvironmentNames, setPlainEnvironmentNames] = useState<string[]>([]);
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const defaultEnvironmentId = session?.default_environment_id ?? null;

  useEffect(() => {
    if (!session?.id) return;
    listEnvironments().then(d => { setEnvironments(d.environments); setCanManage(d.canManage === true); }).catch(() => {});
  }, [session?.id, tick]);
  useEffect(() => {
    if (!defaultEnvironmentId) { setEnvironmentNames([]); setPlainEnvironmentNames([]); setTimeZone(null); return; }
    let alive = true;
    listEnvVariables(defaultEnvironmentId)
      .then(d => {
        if (!alive) return;
        const usable = d.variables.filter(v => !isTransportKey(v.key) && !(ADVANCED_KEYS as readonly string[]).includes(v.key));
        setEnvironmentNames(usable.map(v => v.key));
        setPlainEnvironmentNames(usable.filter(v => !v.is_secret && !guessSecret(v.key)).map(v => v.key));
        setTimeZone(d.variables.find(v => v.key === 'BROWSER_TIMEZONE' && !v.is_secret && v.value)?.value?.trim() || null);
      })
      .catch(() => { if (alive) { setEnvironmentNames([]); setPlainEnvironmentNames([]); setTimeZone(null); } });
    return () => { alive = false; };
  }, [defaultEnvironmentId, tick]);

  return {
    environments, canManageEnvironments: canManage, defaultEnvironmentId, environmentNames, plainEnvironmentNames,
    recordedNames: session?.secret_names || [], timeZone,
    reload: () => setTick(t => t + 1),
  };
}

// ── Run dialog: the environment ──────────────────────────────────────────────
// The test's default environment is preselected, because that is what a run uses when
// nothing is chosen. The empty choice says what really happens without an environment.
export function initialEnvironmentChoice(defaultEnvironmentId: string | null | undefined, environments: EnvRef[]): string {
  return defaultEnvironmentId && environments.some(e => e.id === defaultEnvironmentId) ? defaultEnvironmentId : NO_ENVIRONMENT;
}

export function EnvironmentChoice({ environments, value, onChange, defaultEnvironmentId, id = 'run-environment' }: {
  environments: EnvRef[]; value: string; onChange: (v: string) => void; defaultEnvironmentId?: string | null; id?: string;
}) {
  if (environments.length === 0) return null;
  return (
    <div className="bg-raised border border-line rounded-lg p-4">
      <label htmlFor={id} className="flex items-center gap-2 mb-2 text-sm font-medium text-ink">
        <Database className="w-4 h-4 text-brand-600" /> Environment
      </label>
      <Select id={id} value={value} onChange={e => onChange(e.target.value)} className="w-full text-sm">
        {environments.map(env => (
          <option key={env.id} value={env.id}>{env.name}{env.id === defaultEnvironmentId ? " (this test's default)" : ''}</option>
        ))}
        <option value={NO_ENVIRONMENT}>No environment: only the values recorded with the test are used</option>
      </Select>
      <p className="text-xs text-muted mt-2">
        {value === NO_ENVIRONMENT
          ? 'Steps keep their recorded addresses. A step that names a variable gets the value recorded with the test, if there is one; the run is refused when a step names a variable that has no value.'
          : <>Steps that say <span className="font-mono">{'{{NAME}}'}</span> get this environment's values, and its <span className="font-mono">BASE_URL</span>, request headers and proxy apply.</>}
      </p>
    </div>
  );
}

// ── Step value cell ──────────────────────────────────────────────────────────

function VarHighlight({ text }: { text: string }) {
  if (!text || !text.includes('{{')) return <span>{text || '-'}</span>;
  const parts = text.split(/({{[^}]+}})/g);
  return (
    <span>
      {parts.map((part, i) =>
        /^{{[^}]+}}$/.test(part)
          ? <span key={i} className="inline-block font-mono text-xs bg-warning-bg text-warning-fg border border-warning-border px-1 rounded">{part}</span>
          : <span key={i}>{part}</span>
      )}
    </span>
  );
}

function MakeVariableForm({ value, secretHint, vars, onDone, onCancel }: {
  value: string; secretHint: boolean; vars: SessionVariableNames; onDone: (placeholder: string) => void; onCancel: () => void;
}) {
  const [envId, setEnvId] = useState(vars.defaultEnvironmentId && vars.environments.some(e => e.id === vars.defaultEnvironmentId) ? vars.defaultEnvironmentId : (vars.environments[0]?.id ?? ''));
  const [name, setName] = useState('');
  const [secretChoice, setSecretChoice] = useState<boolean | null>(secretHint ? true : null);
  const [existing, setExisting] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const key = name.trim();
  const problem = key ? keyProblem(key) : null;
  const reserved = isEnvironmentOnlyKey(key);
  const taken = !!existing?.includes(key);
  const secret = secretChoice ?? guessSecret(key);

  useEffect(() => {
    if (!envId) return;
    let alive = true;
    setExisting(null);
    listEnvVariables(envId).then(d => { if (alive) setExisting(d.variables.map(v => v.key)); }).catch(() => { if (alive) setExisting([]); });
    return () => { alive = false; };
  }, [envId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!envId || !key || problem || reserved || taken || existing === null) return;
    setSaving(true);
    try {
      // The variable is stored first; the step only loses its value once that worked.
      await saveEnvVariable(envId, key, value, secret);
      const envName = vars.environments.find(x => x.id === envId)?.name ?? 'the environment';
      toast.success(`${key} added to ${envName}${envId !== vars.defaultEnvironmentId ? '. This test needs that environment (or another that defines it) when it runs.' : ''}`, { duration: 8000 });
      vars.reload();
      onDone(`{{${key}}}`);
    } catch (err) { failed(err, 'Could not create the variable'); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={submit} className="mt-2 p-3 rounded-md border border-line bg-raised space-y-2 w-72 break-normal">
      <div className="text-xs font-semibold text-ink">Make this a variable</div>
      <p className="text-xs text-muted">The value moves to an environment and the step keeps <span className="font-mono">{'{{NAME}}'}</span>.</p>
      <Select value={envId} onChange={e => setEnvId(e.target.value)} aria-label="Environment" className="w-full">
        {vars.environments.map(env => <option key={env.id} value={env.id}>{env.name}{env.id === vars.defaultEnvironmentId ? " (this test's default)" : ''}</option>)}
      </Select>
      <div>
        <Input value={name} onChange={e => setName(e.target.value)} placeholder="NAME, for example LOGIN_EMAIL" aria-label="Variable name" className="font-mono" autoFocus autoComplete="off" invalid={!!problem || reserved || taken} />
        {problem && <p className="text-xs text-danger-fg mt-1">{problem.message}. {problem.suggestion && <button type="button" className="underline font-medium" onClick={() => setName(problem.suggestion!)}>Use {problem.suggestion}</button>}</p>}
        {!problem && reserved && <p className="text-xs text-danger-fg mt-1">That name is a setting of the environment, not a step value.</p>}
        {!problem && taken && <p className="text-xs text-danger-fg mt-1">This environment already has {key}. <button type="button" className="underline font-medium" onClick={() => onDone(`{{${key}}}`)}>Use it in this step</button></p>}
      </div>
      <label className="flex items-center gap-1.5 text-xs text-ink" title="Stored encrypted and never shown again">
        <input type="checkbox" checked={secret} onChange={e => setSecretChoice(e.target.checked)} /> Secret
      </label>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={saving || !envId || !key || !!problem || reserved || taken || existing === null}>{saving ? 'Saving…' : 'Create variable'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

// "Made new for every run", a row with small fields (a number between two numbers, new letters, a
// day counted from today): the name is built from the fields and shown beside them, so it can be
// learned; "Put it in" puts it where the cursor was. Nothing is typed into a name.
function MadeFields({ kind, dateFormat, onPut }: { kind: MadeKind; dateFormat: string; onPut: (name: string) => void }) {
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('100');
  const [letters, setLetters] = useState('8');
  const [count, setCount] = useState('18');
  const [unit, setUnit] = useState<DayUnit>('YEAR');
  const [before, setBefore] = useState(true);
  const [andCount, setAndCount] = useState('');
  const [andUnit, setAndUnit] = useState<DayUnit>('DAY');
  const smaller = smallerUnits(unit);
  const andIn = smaller.includes(andUnit) ? andUnit : smaller[0];
  const built = kind === 'number' ? numberName(from, to)
    : kind === 'letters' ? lettersName(letters)
    : dayName({ count, unit, before, andCount: smaller.length ? andCount : '', andUnit: andIn, format: dateFormat });
  // The ui controls are full width by default: these are small.
  const box = '!w-16';
  const unitWord = (u: { one: string; many: string }, n: string) => (Number(n) === 1 ? u.one : u.many);
  return (
    <div className="mt-1 mb-1.5 ml-1.5 p-2 rounded border border-line bg-card space-y-1.5 text-xs text-ink" data-testid={`made-fields-${kind}`}>
      {kind === 'number' && (
        <div className="flex flex-wrap items-center gap-1.5">
          from <Input value={from} onChange={e => setFrom(e.target.value)} inputMode="numeric" aria-label="The smallest number" className={box} invalid={!!built.problem} autoFocus />
          to <Input value={to} onChange={e => setTo(e.target.value)} inputMode="numeric" aria-label="The largest number" className={box} invalid={!!built.problem} />
        </div>
      )}
      {kind === 'letters' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Input value={letters} onChange={e => setLetters(e.target.value)} inputMode="numeric" aria-label="How many letters" className={box} invalid={!!built.problem} autoFocus /> letters
        </div>
      )}
      {kind === 'day' && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <Input value={count} onChange={e => setCount(e.target.value)} inputMode="numeric" aria-label="How many" className={box} invalid={!!built.problem} autoFocus />
            <Select value={unit} onChange={e => setUnit(e.target.value as DayUnit)} aria-label="Days, weeks, months or years" className="!w-auto">
              {DAY_UNITS.map(u => <option key={u.unit} value={u.unit}>{unitWord(u, count)}</option>)}
            </Select>
            <Select value={before ? 'before' : 'after'} onChange={e => setBefore(e.target.value === 'before')} aria-label="Before or after today" className="!w-auto">
              <option value="before">before</option>
              <option value="after">after</option>
            </Select>
            today
          </div>
          {smaller.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              and <Input value={andCount} onChange={e => setAndCount(e.target.value)} inputMode="numeric" placeholder="0" aria-label="And how many more" className={box} />
              <Select value={andIn} onChange={e => setAndUnit(e.target.value as DayUnit)} aria-label="And days, weeks or months" className="!w-auto">
                {DAY_UNITS.filter(u => smaller.includes(u.unit)).map(u => <option key={u.unit} value={u.unit}>{unitWord(u, andCount)}</option>)}
              </Select>
            </div>
          )}
        </>
      )}
      {built.problem && <p className="text-danger-fg">{built.problem}</p>}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-subtle break-all">{built.name ? `{{${built.name}}}` : ''}</span>
        <Button size="sm" disabled={!built.name} onClick={() => { if (built.name) onPut(built.name); }}>Put it in</Button>
      </div>
    </div>
  );
}

// A step's value: shown with its placeholders marked, edited in place. While editing,
// "Use a variable" lists the names this test can use and puts {{NAME}} where the cursor
// is; "Make this a variable" moves the current value into an environment.
// `remembered`: the names the steps BEFORE this one remember ("Remember a value").
// `fieldKind`: the kind of field the step types into (a fill's `input_type`): a date field takes a
// made-up date only written year first; a time, date and time, month or week field takes no day at
// all, so none is offered there and the panel says what that field takes.
export function StepValueCell({ value, onSave, vars, secretHint = false, remembered = [], fieldKind = null }: { value: string; onSave: (v: string) => void; vars: SessionVariableNames; secretHint?: boolean; remembered?: string[]; fieldKind?: string | null }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [panel, setPanel] = useState<'use' | 'make' | null>(null);
  // The columns of the datasets: what "Run once per row" fills in.
  const [columns, setColumns] = useState<string[] | null>(null);
  useEffect(() => {
    if (panel !== 'use' || columns) return;
    fetchDatasets().then(r => setColumns([...new Set((r.datasets || []).flatMap((d: any) => (d.columns || []).map((c: any) => String(c.name))))].sort())).catch(() => setColumns([]));
  }, [panel, columns]);
  const [dateFormat, setDateFormat] = useState('');
  const dateField = isDateField(fieldKind);
  // A date field takes 2026-11-27 only: no other form is put in there (the list and the day row).
  const dates = dateFormatFor(fieldKind, dateFormat);
  // A time, date and time, month or week field takes no day: the days are not offered there.
  const dayFits = takesADay(fieldKind);
  // The row of "Made new for every run" whose small fields are open.
  const [openMade, setOpenMade] = useState<MadeKind | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const names = [...new Set([...vars.environmentNames, ...vars.recordedNames])].sort();
  const isOnlyPlaceholder = /^\s*\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}\s*$/.test(value);
  const canMake = value !== '' && !isOnlyPlaceholder && vars.environments.length > 0;

  useUnsaved(editing && draft !== value);
  function close() { setEditing(false); setPanel(null); setOpenMade(null); }
  function commit(v: string) { if (v !== value) onSave(v); close(); }

  function insert(name: string) {
    const el = inputRef.current;
    const token = `{{${name}}}`;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + token + draft.slice(end);
    setDraft(next);
    setPanel(null);
    setOpenMade(null);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
  }

  if (!editing) {
    return (
      <div>
        <div className="group flex items-center gap-1">
          <VarHighlight text={value} />
          <button onClick={() => { setDraft(value); setEditing(true); }} aria-label="Edit value" title="Edit value"
            className="p-0.5 text-subtle hover:text-brand-600 rounded focus-visible:ring-2 focus-visible:ring-brand-300 outline-none">
            <Pencil className="w-3 h-3" />
          </button>
          <button onClick={() => { setDraft(value); setEditing(true); setPanel('use'); }} aria-label="Use a variable" title="Use a variable"
            className="p-0.5 text-subtle hover:text-brand-600 rounded focus-visible:ring-2 focus-visible:ring-brand-300 outline-none">
            <Braces className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-1">
        <input ref={inputRef} value={draft} onChange={e => setDraft(e.target.value)} autoFocus aria-label="Step value"
          onKeyDown={e => { if (e.key === 'Enter') commit(draft); if (e.key === 'Escape') close(); }}
          className="w-full px-1.5 py-0.5 border border-brand-300 rounded text-sm outline-none focus:ring-1 focus:ring-brand-300" />
        <Button size="sm" onClick={() => commit(draft)} aria-label="Save value">Save</Button>
        <Button size="sm" variant="secondary" onClick={close}>Cancel</Button>
      </div>
      {draft !== value && <p className="mt-1 text-xs font-medium text-warning-fg" data-testid="unsaved-inline">{UNSAVED_LABEL}. Press Save (or Enter) to keep it.</p>}
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-xs">
        <button type="button" className="inline-flex items-center gap-1 text-brand-700 hover:underline" onClick={() => setPanel(p => (p === 'use' ? null : 'use'))} aria-expanded={panel === 'use'}>
          <Braces className="w-3 h-3" /> Use a variable
        </button>
        {canMake && (
          vars.canManageEnvironments
            ? <button type="button" className="text-brand-700 hover:underline" onClick={() => setPanel(p => (p === 'make' ? null : 'make'))} aria-expanded={panel === 'make'}>Make this a variable</button>
            : <span className="text-subtle" title="Only an owner or admin can add a variable to an environment">Make this a variable (owner or admin only)</span>
        )}
      </div>
      {panel === 'use' && (
        <div className="mt-2 p-2 rounded-md border border-line bg-raised w-80 max-w-full space-y-2.5 break-normal" data-testid="use-variable-panel">
          <p className="text-xs text-muted">Click a name to put it where the cursor is.</p>
          {remembered.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-subtle mb-1">Remembered earlier in this test</div>
              <ul className="flex flex-wrap gap-1">
                {remembered.map(name => (
                  <li key={name}>
                    <button type="button" onClick={() => insert(name)} title="A step before this one remembers it; each run uses the value it found"
                      className="font-mono text-xs bg-card border border-line rounded px-1.5 py-0.5 text-ink hover:border-brand-300 hover:text-brand-700">{name}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-subtle mb-1">From the environment or the recording</div>
            {names.length === 0 ? (
              <p className="text-xs text-muted">
                {vars.defaultEnvironmentId
                  ? "This test's default environment has no variables yet, and nothing secret was recorded with the test."
                  : 'This test has no default environment, and nothing secret was recorded with it. Choose a default environment on this page to list its variables here.'}
              </p>
            ) : (
              <ul className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                {names.map(name => (
                  <li key={name}>
                    <button type="button" onClick={() => insert(name)} title={vars.recordedNames.includes(name) && !vars.environmentNames.includes(name) ? 'Recorded with the test' : "From this test's default environment"}
                      className="font-mono text-xs bg-card border border-line rounded px-1.5 py-0.5 text-ink hover:border-brand-300 hover:text-brand-700">{name}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {columns && columns.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-subtle mb-1">From a dataset (with “Run once per row”)</div>
              <ul className="flex flex-wrap gap-1 max-h-32 overflow-y-auto">
                {columns.map(name => (
                  <li key={name}><button type="button" onClick={() => insert(name)} title="A column of a dataset: each row's run uses that row's value"
                    className="font-mono text-xs bg-card border border-line rounded px-1.5 py-0.5 text-ink hover:border-brand-300 hover:text-brand-700">{name}</button></li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Made new for every run</span>
              {dateField ? (dayFits && <span className="text-[11px] text-muted" data-testid="date-field-form">{fieldTakes(fieldKind)}</span>) : (
                <label className="flex items-center gap-1 text-[11px] text-muted">Dates
                  <select value={dateFormat} onChange={e => setDateFormat(e.target.value)} aria-label="How a date is written" className="text-[11px] border border-line rounded bg-card px-1 py-0.5">
                    {DATE_FORMATS.map(f => <option key={f.suffix} value={f.suffix}>{f.example}</option>)}
                  </select>
                </label>
              )}
            </div>
            {dateField && !dayFits && <p className="text-[11px] text-muted mb-1" data-testid="date-field-form">{fieldTakes(fieldKind)}.</p>}
            <ul className="space-y-0.5">
              {generatedFor(fieldKind).map(g => {
                const name = g.date ? `${g.name}${dates}` : g.name;
                return (
                  <li key={g.name}>
                    <button type="button" onClick={() => insert(name)} title={g.hint || g.label}
                      className="w-full flex items-baseline justify-between gap-2 text-left rounded px-1.5 py-0.5 hover:bg-card border border-transparent hover:border-brand-300">
                      <span className="text-xs text-ink">{g.label}</span>
                      <span className="font-mono text-[11px] text-subtle truncate">{name}</span>
                    </button>
                  </li>
                );
              })}
              {madeWithFieldsFor(fieldKind).map(row => (
                <li key={row.kind}>
                  <button type="button" onClick={() => setOpenMade(k => (k === row.kind ? null : row.kind))} aria-expanded={openMade === row.kind}
                    className="w-full flex items-center justify-between gap-2 text-left rounded px-1.5 py-0.5 hover:bg-card border border-transparent hover:border-brand-300">
                    <span className="text-xs text-ink">{row.label}</span>
                    {openMade === row.kind ? <ChevronDown className="w-3 h-3 text-subtle shrink-0" /> : <ChevronRight className="w-3 h-3 text-subtle shrink-0" />}
                  </button>
                  {openMade === row.kind && <MadeFields kind={row.kind} dateFormat={dates} onPut={insert} />}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {panel === 'make' && canMake && (
        <MakeVariableForm value={value} secretHint={secretHint} vars={vars} onCancel={() => setPanel(null)} onDone={placeholder => { onSave(placeholder); close(); }} />
      )}
    </div>
  );
}

// ── Run once per row ─────────────────────────────────────────────────────────

const FILLABLE_TYPES = new Set(['text', 'password', 'email', 'search', 'number', 'tel', 'url']);
function fieldLabel(a: Action) {
  const loc = a.locator_value_1 || '';
  return loc.match(/aria-label="([^"]+)"/)?.[1] || loc.match(/placeholder="([^"]+)"/)?.[1] || loc.match(/^#(.+)$/)?.[1] || a.input_type || 'input';
}

export function DatasetRunDialog({ session, actions, environments, onClose }: { session: Session; actions: Action[]; environments: EnvRef[]; onClose: () => void }) {
  const navigate = useNavigate();
  const [datasets, setDatasets] = useState<DatasetInfo[] | null>(null);
  const [datasetId, setDatasetId] = useState('');
  const [rows, setRows] = useState<DatasetRowData[]>([]);
  const [columns, setColumns] = useState<DatasetColumn[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rowsLoading, setRowsLoading] = useState(false);
  const [environmentId, setEnvironmentId] = useState(() => initialEnvironmentChoice(session.default_environment_id, environments));
  const [devices, setDevices] = useState<DeviceProfile[]>([]);
  const [device, setDevice] = useState('desktop');
  const [busy, setBusy] = useState<'run' | 'copy' | null>(null);
  const [showCopies, setShowCopies] = useState(false);
  const [fieldMappings, setFieldMappings] = useState<Record<string, string>>({});
  // Separate copies of this test already made for the chosen dataset (null = not known yet).
  const [existingCopies, setExistingCopies] = useState<number | null>(null);
  const confirm = useConfirm();
  // Escape closes, focus moves in and stays in, and returns to the button that opened it.
  const dialogRef = useDialog(onClose);
  useEffect(() => {
    setExistingCopies(null);
    if (!showCopies || !datasetId) return;
    let alive = true;
    fetchDatasetCopies(session.id, datasetId).then(r => { if (alive) setExistingCopies(r.existing); }).catch(() => {});
    return () => { alive = false; };
  }, [showCopies, datasetId, session.id]);
  // Where the runs go is the platform's choice (lib/runRoute.ts). Several runs at once
  // cannot share one browser window, so this browser is never the place here.
  // Inside the desktop app the answer is about that computer (and waits the moment it connects in).
  const desktopStatus = useDesktopStatus();
  const [hurry, setHurry] = useState(false);
  const { route, failed: routeFailed } = useRunRoute({ sessionId: session.id, environmentId }, { pollMs: hurry ? 1500 : 4000 });
  const connecting = useComputerConnecting(desktopStatus?.worker.state, route);
  useEffect(() => { setHurry(connecting); }, [connecting]);
  const saying = describeRoute(route, { extension: false, browserPossible: false, desktopWorker: desktopStatus ? desktopStatus.worker : null, thisComputer: desktopStatus?.hostname || null, connecting, failed: routeFailed });

  useEffect(() => {
    listDatasets().then(d => { setDatasets(d.datasets); if (d.datasets.length === 1) setDatasetId(d.datasets[0].id); }).catch(err => { failed(err, 'Could not load the datasets'); setDatasets([]); });
    fetchDevices().then(d => { setDevices(d.devices); setDevice(d.default); }).catch(() => {});
  }, []);
  useEffect(() => { setEnvironmentId(initialEnvironmentChoice(session.default_environment_id, environments)); }, [environments.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!datasetId) { setRows([]); setColumns([]); setPicked(new Set()); return; }
    let alive = true;
    setRowsLoading(true);
    listDatasetRows(datasetId)
      .then(d => { if (!alive) return; setRows(d.rows); setColumns(d.columns); setPicked(new Set(d.rows.map(r => r.id))); setFieldMappings({}); })
      .catch(err => failed(err, 'Could not load the rows'))
      .finally(() => { if (alive) setRowsLoading(false); });
    return () => { alive = false; };
  }, [datasetId]);

  const inputActions = actions.filter(a => a.action_type === 'fill' || (a.action_type === 'click' && a.input_type && FILLABLE_TYPES.has(a.input_type)));
  const count = picked.size;

  async function handleRun() {
    if (!datasetId || count === 0 || !saying.canRun) return;
    setBusy('run');
    try {
      const all = count === rows.length;
      const r = await runDataset(session.id, { datasetId, ...(all ? {} : { rowIds: [...picked] }), environmentId, execution: 'auto', device });
      onClose();
      navigate(`/runs/matrix/${r.matrixId}`);
    } catch (err) { failed(err, 'Could not start the runs'); }
    finally { setBusy(null); }
  }

  // Copies that already exist are never doubled without a yes: the dialog asks, saying how many.
  const askForMore = (existing: number) => confirm({
    title: `Make ${rows.length} more ${rows.length === 1 ? 'copy' : 'copies'}?`,
    message: `${existing} separate ${existing === 1 ? 'copy of this test already exists' : 'copies of this test already exist'} for this dataset. Making more adds a second set beside ${existing === 1 ? 'it' : 'them'}; nothing is replaced.`,
    confirmLabel: 'Make more copies',
  });
  async function handleCopies(allowDuplicates = false) {
    if (!datasetId || rows.length === 0) return;
    if (!allowDuplicates && existingCopies) {
      if (!(await askForMore(existingCopies))) return;
      allowDuplicates = true;
    }
    setBusy('copy');
    try {
      const r = await generateSessionsMulti(session.id, [datasetId], session.project_id, environmentId === NO_ENVIRONMENT ? undefined : environmentId, Object.keys(fieldMappings).length > 0 ? fieldMappings : undefined, allowDuplicates);
      toast.success(`${r.sessions.length} separate ${r.sessions.length === 1 ? 'test' : 'tests'} created`);
      onClose();
      navigate(`/projects/${session.project_id}/tests`);
    } catch (err: any) {
      // The server found copies the dialog did not know about: ask, then go on.
      if (err?.code === 'COPIES_EXIST' && !allowDuplicates) {
        setBusy(null);
        setExistingCopies(err.existing ?? null);
        if (await askForMore(err.existing ?? 1)) await handleCopies(true);
        return;
      }
      failed(err, 'Could not make the copies');
    }
    finally { setBusy(null); }
  }

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()} ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="dataset-run-title" aria-describedby="dataset-run-description">
        <div className="px-6 py-4 border-b bg-raised rounded-t-xl">
          <h3 id="dataset-run-title" className="text-lg font-semibold text-ink flex items-center gap-2"><Table2 className="w-5 h-5 text-brand-600" aria-hidden /> Run once per row</h3>
          <p id="dataset-run-description" className="text-sm text-muted mt-1">Runs this test once for every row of a dataset, each run with that row's values. The results show together: steps down, rows across.</p>
        </div>
        <div className="px-6 py-5 space-y-4">
          {datasets === null ? (
            <p className="text-sm text-muted">Loading datasets…</p>
          ) : datasets.length === 0 ? (
            <p className="text-sm text-muted">There are no datasets yet. <Link to="/datasets" className="text-brand-600 hover:underline">Create one</Link>, then come back.</p>
          ) : (
            <>
              <div>
                <label htmlFor="run-dataset" className="block text-sm font-medium text-ink mb-1">Dataset</label>
                <Select id="run-dataset" value={datasetId} onChange={e => setDatasetId(e.target.value)} className="w-full">
                  <option value="">Choose a dataset…</option>
                  {datasets.map(d => <option key={d.id} value={d.id}>{d.name} · {d.row_count} {d.row_count === 1 ? 'row' : 'rows'}</option>)}
                </Select>
                {datasetId && columns.length > 0 && (
                  <p className="text-xs text-muted mt-1">Steps can use {columns.map(c => `{{${c.name}}}`).join(', ')}.</p>
                )}
              </div>

              {datasetId && (rowsLoading ? <p className="text-sm text-muted">Loading rows…</p> : rows.length === 0 ? (
                <Callout tone="warning">This dataset has no rows. <Link to="/datasets" className="underline">Add rows</Link> first.</Callout>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-ink">Rows</span>
                    <span className="text-xs text-muted">
                      <button type="button" className="text-brand-700 hover:underline" onClick={() => setPicked(new Set(rows.map(r => r.id)))}>All</button>
                      {' · '}
                      <button type="button" className="text-brand-700 hover:underline" onClick={() => setPicked(new Set())}>None</button>
                    </span>
                  </div>
                  <ul className="border border-line rounded-md divide-y divide-line max-h-48 overflow-y-auto">
                    {rows.map(r => (
                      <li key={r.id}>
                        <label className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-raised">
                          <input type="checkbox" checked={picked.has(r.id)} onChange={e => setPicked(prev => { const s = new Set(prev); if (e.target.checked) s.add(r.id); else s.delete(r.id); return s; })} />
                          <span className="font-mono text-xs text-ink truncate">{r.identifier}</span>
                          {r.values.USERNAME && <span className="text-xs text-subtle truncate">{r.values.USERNAME}</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              <EnvironmentChoice id="run-dataset-environment" environments={environments} value={environmentId} onChange={setEnvironmentId} defaultEnvironmentId={session.default_environment_id} />

              <RunPlace saying={saying} heading={count > 1 ? 'Where they run' : 'Where it runs'} onNavigate={onClose} />
              <div>
                <label htmlFor="run-dataset-device" className="block text-sm font-medium text-ink mb-1">Device</label>
                <Select id="run-dataset-device" value={device} onChange={e => setDevice(e.target.value)} className="w-full">
                  {devices.length === 0 && <option value="desktop">Desktop</option>}
                  {devices.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                </Select>
              </div>

              <div className="flex gap-3">
                <Button className="flex-1" onClick={handleRun} disabled={busy !== null || !datasetId || count === 0 || !saying.canRun}>
                  <Play className="w-4 h-4" /> {busy === 'run' ? 'Starting…' : count > 0 ? `Start ${count} ${count === 1 ? 'run' : 'runs'}` : 'Start runs'}
                </Button>
                <Button variant="secondary" onClick={onClose}>Cancel</Button>
              </div>

              {datasetId && rows.length > 0 && (
                <div className="border-t border-line pt-3">
                  <button type="button" className="text-xs text-muted hover:text-ink underline" onClick={() => setShowCopies(s => !s)} aria-expanded={showCopies}>
                    Make a separate copy of this test for each row instead
                  </button>
                  {showCopies && (
                    <div className="mt-3 space-y-3">
                      <Callout tone="warning">
                        Creates {rows.length} new {rows.length === 1 ? 'test' : 'tests'} named "{session.title} — [identifier]", one for every row of the dataset (the row choice above does not apply), each tied to its row.
                        They are separate tests from then on: a change to this test does not reach them, and each must be maintained by itself. To keep one test, use the runs above.
                      </Callout>
                      {inputActions.length > 0 && (
                        <div>
                          <div className="text-sm font-medium text-ink mb-1">Replace typed values with a column <span className="text-subtle font-normal">(in the copies only)</span></div>
                          <div className="border border-line rounded-md divide-y divide-line">
                            {inputActions.map(a => (
                              <div key={a.id} className="flex items-center gap-3 px-3 py-2">
                                <span className="text-xs text-subtle w-6 shrink-0">#{a.sequence}</span>
                                <span className="flex-1 min-w-0 text-xs text-ink truncate">{fieldLabel(a)}{a.value ? <span className="text-subtle"> · {a.value.length > 24 ? a.value.slice(0, 24) + '…' : a.value}</span> : null}</span>
                                <Select aria-label={`Column for step ${a.sequence}`} value={fieldMappings[a.id] || ''} className="shrink-0"
                                  onChange={e => setFieldMappings(prev => { const next = { ...prev }; if (e.target.value) next[a.id] = e.target.value; else delete next[a.id]; return next; })}>
                                  <option value="">Keep the recorded value</option>
                                  {columns.map(c => <option key={c.name} value={c.name}>{`{{${c.name}}}`}</option>)}
                                </Select>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {existingCopies ? (
                        <p className="text-sm text-warning-fg" role="status">{existingCopies} separate {existingCopies === 1 ? 'copy of this test already exists' : 'copies of this test already exist'} for this dataset. You will be asked before more are made.</p>
                      ) : null}
                      <Button variant="secondary" onClick={() => handleCopies()} disabled={busy !== null}>
                        {busy === 'copy' ? 'Making copies…' : `Make ${rows.length} separate ${rows.length === 1 ? 'copy' : 'copies'}`}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
