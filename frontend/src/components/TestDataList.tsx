// A test's data list (batch plans, part 3): the datasets it runs with, each for some environments or all,
// with all its rows or the ones chosen. A run in an environment runs once for each row of every dataset
// for that environment; with none, once as written. Every change is saved at once.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Select } from '../ui';
import { fetchDatasets, fetchDatasetRows, fetchTestData, saveTestData, type TestDataEntry } from '../lib/api';

export function TestDataList({ sessionId, environments, readOnly, isHelper, steps }: { sessionId: string; environments: { id: string; name: string }[]; readOnly?: boolean; isHelper?: boolean; /** The steps' values: read again when one changes, as what is used changes with them. */ steps?: string }) {
  const [entries, setEntries] = useState<TestDataEntry[] | null>(null);
  const [datasets, setDatasets] = useState<{ id: string; name: string; row_count: number }[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  // The variables that are in a helper this test uses: their values come from this test's dataset.
  const [inHelpers, setInHelpers] = useState<{ name: string; helper: string | null }[]>([]);
  const [unused, setUnused] = useState<Record<string, string[]>>({});
  const load = () => {
    setLoadError('');
    fetchTestData(sessionId).then(r => { setEntries(r.entries); setUnused(r.unused || {}); setInHelpers((r.names || []).filter(n => n.helper)); }).catch((err: any) => setLoadError(err?.message || 'The data list could not be read'));
    fetchDatasets().then(r => setDatasets(r.datasets)).catch((err: any) => setLoadError(err?.message || 'The datasets could not be read'));
  };
  useEffect(load, [sessionId, steps]);
  async function save(next: TestDataEntry[]) {
    const before = entries;
    setEntries(next);
    try { const r = await saveTestData(sessionId, next); setEntries(r.entries); setUnused(r.unused || {}); }
    catch (err: any) { setEntries(before); toast.error(err?.message || 'Could not save the data list'); }
  }
  if (loadError) return <p className="text-xs text-danger-fg">{loadError}. <button type="button" className="underline" onClick={load}>Try again</button></p>;
  if (entries === null) return <p className="text-xs text-muted">Loading…</p>;
  const free = datasets.filter(d => !entries.some(e => e.datasetId === d.id));
  return (
    <div data-testid="test-data-list">
      <p className="text-xs text-subtle mb-2">{entries.length ? 'Runs once for each row of the datasets below, in the environments each is for. A dataset chosen in a batch plan is used there instead.' : 'Runs once, as written. Add a dataset to run once for each of its rows.'}</p>
      {isHelper && <p className="text-xs text-subtle mb-2">This is used when you run the helper by itself. A test that uses the helper takes the row chosen for that test.</p>}
      {!isHelper && !entries.length && inHelpers.length > 0 && <p className="text-xs text-subtle mb-2">It uses {[...new Set(inHelpers.map(n => `{{${n.name}}}`))].join(', ')} in the helper {[...new Set(inHelpers.map(n => `“${n.helper}”`))].join(' and ')}. The dataset you add here gives the value.</p>}
      <ul className="space-y-2">
        {entries.map((e, i) => (
          <li key={e.datasetId} className="border border-line rounded-md p-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-ink truncate">{e.datasetName}{e.fromCode && <span className="text-subtle font-normal"> · from code</span>}</span>
              {!readOnly && <button type="button" className="text-muted hover:text-ink" onClick={() => save(entries.filter((_, j) => j !== i))} aria-label={`Remove ${e.datasetName}`}>Remove</button>}
            </div>
            <p className="text-muted mt-0.5">
              {e.rowIds ? `${e.rowIds.length} of ${e.rowCount ?? '?'} rows` : `Every row (${e.rowCount ?? 0})`}
              {' · '}{e.environmentIds ? e.environmentIds.map(id => environments.find(x => x.id === id)?.name || 'a removed environment').join(', ') : 'every environment'}
              {!readOnly && <> · <button type="button" className="text-brand-700 hover:underline" onClick={() => setOpen(open === e.datasetId ? null : e.datasetId)}>{open === e.datasetId ? 'Done' : 'Change'}</button></>}
            </p>
            <UnusedColumns names={unused[e.datasetId]} className="mt-1" />
            {open === e.datasetId && <EntryEditor entry={e} environments={environments} onChange={ne => save(entries.map((x, j) => (j === i ? ne : x)))} />}
          </li>
        ))}
      </ul>
      {!readOnly && (datasets.length === 0 ? (
        <p className="text-xs text-muted mt-2">No datasets yet. <Link to="/datasets" className="underline">Create one</Link>.</p>
      ) : free.length > 0 && (
        <Select value="" aria-label="Add a dataset" className="w-full text-sm mt-2"
          onChange={ev => { const id = ev.target.value; if (id) save([...entries, { datasetId: id, datasetName: datasets.find(d => d.id === id)?.name, rowIds: null, environmentIds: null }]); }}>
          <option value="">Add a dataset…</option>
          {free.map(d => <option key={d.id} value={d.id}>{d.name} · {d.row_count} {d.row_count === 1 ? 'row' : 'rows'}</option>)}
        </Select>
      ))}
    </div>
  );
}

export function EntryEditor({ entry, environments, onChange, columns, noEnvironments, elsewhere = [] }: { /** Environments that take their data from another place (a tab of their own): not to choose here. */ elsewhere?: string[]; entry: TestDataEntry; environments: { id: string; name: string }[]; onChange: (e: TestDataEntry) => void; /** Side by side, where there is room for it. */ columns?: boolean; /** The environment is settled elsewhere (a batch plan's tab): only the rows are asked. */ noEnvironments?: boolean }) {
  const [rows, setRows] = useState<{ id: string; identifier: string }[] | null>(null);
  const [rowsError, setRowsError] = useState('');
  useEffect(() => { setRowsError(''); fetchDatasetRows(entry.datasetId).then(r => setRows(r.rows)).catch((err: any) => setRowsError(err?.message || 'The rows could not be read')); }, [entry.datasetId]);
  const envs = entry.environmentIds;
  const toggleEnv = (id: string, on: boolean) => {
    const base = envs ?? [];
    const next = on ? [...base, id] : base.filter(x => x !== id);
    onChange({ ...entry, environmentIds: next.length ? next : null });
  };
  const toggleRow = (id: string, on: boolean) => {
    const all = (rows || []).map(r => r.id);
    const base = entry.rowIds ?? all;
    const next = on ? [...base, id] : base.filter(x => x !== id);
    if (!next.length) return toast.error('Keep at least one row, or remove the dataset');
    onChange({ ...entry, rowIds: next.length === all.length ? null : next });
  };
  const allRows = !entry.rowIds;
  return (
    <div className={`mt-2 grid gap-3 text-xs ${columns ? 'sm:grid-cols-2' : ''}`} data-testid="data-entry-editor">
      {!noEnvironments && <fieldset>
        <legend className="font-medium text-ink mb-1">In which environments?</legend>
        <label className="flex items-center gap-1.5 py-0.5"><input type="checkbox" checked={!envs} disabled={!envs} title={!envs ? 'Tick an environment below to use it only there' : undefined} onChange={() => onChange({ ...entry, environmentIds: null })} /> Every environment</label>
        {environments.map(env => (
          <label key={env.id} className="flex items-center gap-1.5 py-0.5"><input type="checkbox" checked={!!envs?.includes(env.id)} disabled={elsewhere.includes(env.id) && !envs?.includes(env.id)} onChange={ev => toggleEnv(env.id, ev.target.checked)} /> {elsewhere.includes(env.id) ? <span className="text-muted">{env.name} (has its own tab: set its data there)</span> : <>Only in {env.name}</>}</label>
        ))}
        {environments.length === 0 && <p className="text-muted">You have no environments yet, so it is used in every run.</p>}
      </fieldset>}
      <fieldset>
        <legend className="font-medium text-ink mb-1">Which rows? (one run for each)</legend>
        {rowsError ? <span className="text-danger-fg">{rowsError}</span> : rows === null ? <span className="text-muted">Loading rows…</span> : rows.length === 0 ? <span className="text-muted">This dataset has no rows.</span> : (
          <>
            <label className="flex items-center gap-1.5 py-0.5"><input type="checkbox" checked={allRows} disabled={allRows} title={allRows ? 'Untick a row below to leave it out' : undefined} onChange={() => onChange({ ...entry, rowIds: null })} /> Every row ({rows.length}), also rows added later{allRows && rows.length > 1 && <span className="text-muted">· untick a row to leave it out</span>}</label>
            <ul className="max-h-40 overflow-y-auto pl-4 border-l border-line ml-1.5">
              {rows.map(r => (
                <li key={r.id}><label className="flex items-center gap-1.5 py-0.5"><input type="checkbox" checked={allRows || entry.rowIds!.includes(r.id)} onChange={ev => toggleRow(r.id, ev.target.checked)} /> <span className="font-mono">{r.identifier}</span></label></li>
              ))}
            </ul>
          </>
        )}
      </fieldset>
    </div>
  );
}

/** Said where a dataset is chosen: columns no step names. The step types what was recorded, whichever row runs. */
export function UnusedColumns({ names, helpers = [], className = '' }: { names?: string[]; helpers?: string[]; className?: string }) {
  if (!names?.length) return null;
  const one = names.length === 1, where = helpers.length ? `this test or its helper ${helpers.map(h => `“${h}”`).join(' and ')}` : 'this test';
  return (
    <p className={`text-xs text-warning-fg ${className}`} data-testid="unused-columns">
      <b className="font-semibold">{names.join(', ')} {one ? 'is' : 'are'} not used.</b> No step of {where} says {names.map(n => `{{${n}}}`).join(' or ')}, so every row types the text that was recorded. Put {one ? 'it' : 'them'} in the step’s value to use {one ? 'it' : 'them'}.
    </p>
  );
}
