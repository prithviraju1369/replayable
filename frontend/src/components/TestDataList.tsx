// A test's data list (run plans, part 3): the datasets it runs with, each for some environments or all,
// with all its rows or the ones chosen. A run in an environment runs once for each row of every dataset
// for that environment; with none, once as written. Every change is saved at once.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button, Select } from '../ui';
import { fetchDatasets, fetchDatasetRows, fetchTestData, saveTestData, type TestDataEntry } from '../lib/api';

export function TestDataList({ sessionId, environments, readOnly }: { sessionId: string; environments: { id: string; name: string }[]; readOnly?: boolean }) {
  const [entries, setEntries] = useState<TestDataEntry[] | null>(null);
  const [datasets, setDatasets] = useState<{ id: string; name: string; row_count: number }[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const load = () => {
    setLoadError('');
    fetchTestData(sessionId).then(r => setEntries(r.entries)).catch((err: any) => setLoadError(err?.message || 'The data list could not be read'));
    fetchDatasets().then(r => setDatasets(r.datasets)).catch((err: any) => setLoadError(err?.message || 'The datasets could not be read'));
  };
  useEffect(load, [sessionId]);
  async function save(next: TestDataEntry[]) {
    const before = entries;
    setEntries(next);
    try { setEntries((await saveTestData(sessionId, next)).entries); }
    catch (err: any) { setEntries(before); toast.error(err?.message || 'Could not save the data list'); }
  }
  if (loadError) return <p className="text-xs text-danger-fg">{loadError}. <button type="button" className="underline" onClick={load}>Try again</button></p>;
  if (entries === null) return <p className="text-xs text-muted">Loading…</p>;
  const free = datasets.filter(d => !entries.some(e => e.datasetId === d.id));
  return (
    <div data-testid="test-data-list">
      <p className="text-xs text-subtle mb-2">{entries.length ? 'A run in an environment runs once for each row of the datasets for it.' : 'Runs once, as written. Add a dataset to run once for each of its rows.'}</p>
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

export function EntryEditor({ entry, environments, onChange }: { entry: TestDataEntry; environments: { id: string; name: string }[]; onChange: (e: TestDataEntry) => void }) {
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
  return (
    <div className="mt-2 space-y-2">
      <fieldset>
        <legend className="text-muted">For</legend>
        <label className="mr-3 inline-flex items-center gap-1"><input type="checkbox" checked={!envs} disabled={!envs} title={!envs ? 'Tick an environment to use it only there' : undefined} onChange={() => onChange({ ...entry, environmentIds: null })} /> Every environment</label>
        {environments.map(env => (
          <label key={env.id} className="mr-3 inline-flex items-center gap-1"><input type="checkbox" checked={!!envs?.includes(env.id)} onChange={ev => toggleEnv(env.id, ev.target.checked)} /> {env.name}</label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="text-muted">Rows</legend>
        {rowsError ? <span className="text-danger-fg">{rowsError}</span> : rows === null ? <span className="text-muted">Loading rows…</span> : rows.length === 0 ? <span className="text-muted">This dataset has no rows.</span> : (
          <ul className="max-h-40 overflow-y-auto">
            {rows.map(r => (
              <li key={r.id}><label className="inline-flex items-center gap-1"><input type="checkbox" checked={!entry.rowIds || entry.rowIds.includes(r.id)} onChange={ev => toggleRow(r.id, ev.target.checked)} /> <span className="font-mono">{r.identifier}</span></label></li>
            ))}
          </ul>
        )}
      </fieldset>
      <Button size="sm" variant="ghost" onClick={() => onChange({ ...entry, rowIds: null })} disabled={!entry.rowIds}>Every row</Button>
    </div>
  );
}
