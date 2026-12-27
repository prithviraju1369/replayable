import { useState, useEffect, useRef } from 'react';
import type { FormEvent } from 'react';
import { Table2, Plus, Trash2, Upload, Download, Pencil, Check, X, Lock, Columns3 } from 'lucide-react';
import { createDataset, deleteDataset, deleteDatasetRow, apiDownload } from '../lib/api';
import {
  listDatasets, listDatasetRows, saveDatasetColumns, addDatasetRowValues, updateDatasetRow, importDatasetCsv,
  keyProblem, typedKey, guessSecret, isEnvironmentOnlyKey, deleteDataSentence,
} from '../lib/envData';
import type { DatasetColumn, DatasetInfo, DatasetRowData } from '../lib/envData';
import { useConfirm } from '../ui/confirm';
import { toast } from 'sonner';
import { usePageTitle, PageHeader, Button, IconButton, Input, Select, Textarea, Card, EmptyState } from '../ui';
import { useAuth } from '../context/AuthContext';
import { VIEW_ONLY_WHY } from '../lib/viewOnly';

const failed = (err: any, fallback: string) => toast.error(err?.message || fallback);
const byIdentifier = (a: DatasetRowData, b: DatasetRowData) => a.identifier.localeCompare(b.identifier);
const RESERVED_HINT = 'This is a setting of an environment (an owner or admin sets it on the Environments page), not a dataset column.';

// ── Rows ─────────────────────────────────────────────────────────────────────

// One input per column. A secret column's field is always empty: its value is never shown,
// and leaving it empty keeps what is stored.
function ValueInputs({ columns, values, onChange, secretSet, idPrefix, formId }: {
  columns: DatasetColumn[]; values: Record<string, string>; onChange: (name: string, value: string) => void; secretSet?: string[]; idPrefix: string; formId: string;
}) {
  return (
    <>
      {columns.map(col => (
        <td key={col.name} className="px-3 py-2 align-top min-w-40">
          <Input
            id={`${idPrefix}-${col.name}`}
            form={formId}
            aria-label={col.name}
            value={values[col.name] ?? ''}
            onChange={e => onChange(col.name, e.target.value)}
            type={col.secret ? 'password' : 'text'}
            autoComplete="off"
            placeholder={col.secret ? (secretSet?.includes(col.name) ? 'Set. Type to replace' : 'Secret value') : ''}
            className={`!h-8 ${col.name === 'IDENTIFIER' ? 'font-mono' : ''}`}
          />
        </td>
      ))}
    </>
  );
}

function RowLine({ datasetId, row, columns, onSaved, onDeleted }: {
  datasetId: string; row: DatasetRowData; columns: DatasetColumn[]; onSaved: (row: DatasetRowData) => void; onDeleted: (id: string) => void;
}) {
  const confirm = useConfirm();
  const { viewOnly } = useAuth();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  function start() {
    const initial: Record<string, string> = {};
    for (const col of columns) initial[col.name] = col.secret ? '' : (row.values[col.name] ?? '');
    setDraft(initial);
    setEditing(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft.IDENTIFIER) { toast.error('A row needs an identifier'); return; }
    // Only what changed is sent; a secret left empty is left out, so it keeps its value.
    const values: Record<string, string> = {};
    for (const col of columns) {
      if (col.name === 'IDENTIFIER') continue;
      const next = draft[col.name] ?? '';
      if (col.secret ? next !== '' : next !== (row.values[col.name] ?? '')) values[col.name] = next;
    }
    const identifier = draft.IDENTIFIER !== row.identifier ? draft.IDENTIFIER : undefined;
    if (!identifier && Object.keys(values).length === 0) { setEditing(false); return; }
    setSaving(true);
    try {
      const { row: updated } = await updateDatasetRow(datasetId, row.id, { ...(identifier ? { identifier } : {}), values });
      onSaved(updated);
      setEditing(false);
    } catch (err) { failed(err, 'Could not save the row'); }
    finally { setSaving(false); }
  }

  async function handleDelete() {
    // Read again: a test or a plan may use it since this page was opened.
    const now = await listDatasetRows(datasetId).then(r => r.rows.find(x => x.id === row.id), () => undefined) ?? row;
    if (!(await confirm({
      title: `Delete row "${row.identifier}"?`,
      message: deleteDataSentence('row', now.test_count, now.plan_names ?? [], now.run_count, now.every_row_count ?? 0),
      confirmLabel: 'Delete row', danger: true,
    }))) return;
    try {
      await deleteDatasetRow(datasetId, row.id);
      onDeleted(row.id);
    } catch (err) { failed(err, 'Could not delete the row'); }
  }

  if (editing) {
    const formId = `row-${row.id}`;
    return (
      <tr className="border-b border-line bg-raised">
        <ValueInputs columns={columns} values={draft} secretSet={row.secret_set} idPrefix={formId} formId={formId} onChange={(name, value) => setDraft(d => ({ ...d, [name]: value }))} />
        <td className="px-2 py-2 text-right whitespace-nowrap align-top">
          <form id={formId} onSubmit={save} className="inline-flex gap-1">
            <IconButton label="Save row" size="sm" type="submit" disabled={saving}><Check /></IconButton>
            <IconButton label="Cancel" size="sm" onClick={() => setEditing(false)}><X /></IconButton>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr className="group border-b border-line last:border-0 hover:bg-raised">
      {columns.map(col => (
        <td key={col.name} className={`px-3 py-2.5 text-sm text-ink max-w-xs truncate ${col.name === 'IDENTIFIER' ? 'font-mono font-medium' : ''}`} title={col.secret ? 'Stored encrypted' : (row.values[col.name] ?? '')}>
          {col.secret
            ? (row.secret_set.includes(col.name) ? <span className="text-subtle">••••••••</span> : <span className="text-subtle">Not set</span>)
            : ((row.values[col.name] ?? '') !== '' ? <span className="whitespace-pre">{row.values[col.name]}</span> : <span className="text-subtle">Empty</span>)}
        </td>
      ))}
      <td className="px-2 py-2 text-right whitespace-nowrap">
        {!viewOnly && <><IconButton label={`Edit row ${row.identifier}`} size="sm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={start}><Pencil /></IconButton>
        <IconButton label={`Delete row ${row.identifier}`} size="sm" tone="danger" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={handleDelete}><Trash2 /></IconButton></>}
      </td>
    </tr>
  );
}

function AddRowLine({ datasetId, columns, onAdded, onCancel }: { datasetId: string; columns: DatasetColumn[]; onAdded: (row: DatasetRowData) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const identifier = draft.IDENTIFIER ?? '';
    if (!identifier) { toast.error('A row needs an identifier'); return; }
    const values: Record<string, string> = {};
    for (const col of columns) if (col.name !== 'IDENTIFIER' && (draft[col.name] ?? '') !== '') values[col.name] = draft[col.name];
    setSaving(true);
    try {
      const { row } = await addDatasetRowValues(datasetId, identifier, values);
      onAdded(row);
      setDraft({});
    } catch (err) { failed(err, 'Could not add the row'); }
    finally { setSaving(false); }
  }

  return (
    <tr className="border-b border-line bg-raised">
      <ValueInputs columns={columns} values={draft} idPrefix="new-row" formId="new-row-form" onChange={(name, value) => setDraft(d => ({ ...d, [name]: value }))} />
      <td className="px-2 py-2 text-right whitespace-nowrap align-top">
        <form onSubmit={save} id="new-row-form" className="inline-flex gap-1">
          <Button size="sm" type="submit" disabled={saving}>{saving ? 'Adding…' : 'Add'}</Button>
          <IconButton label="Cancel" size="sm" onClick={onCancel}><X /></IconButton>
        </form>
      </td>
    </tr>
  );
}

// ── Columns ──────────────────────────────────────────────────────────────────

function AddColumnForm({ columns, onSave, onCancel }: { columns: DatasetColumn[]; onSave: (next: DatasetColumn[]) => Promise<boolean>; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [secretChoice, setSecretChoice] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const key = name.trim();
  const problem = key ? keyProblem(key) : null;
  const reserved = isEnvironmentOnlyKey(key);
  const taken = columns.some(c => c.name === key);
  const secret = secretChoice ?? guessSecret(key);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!key || problem || reserved || taken) return;
    setSaving(true);
    const ok = await onSave([...columns, { name: key, secret }]);
    setSaving(false);
    if (ok) { setName(''); setSecretChoice(null); onCancel(); }
  }

  return (
    <form onSubmit={submit} className="bg-raised border border-dashed border-line-strong rounded-md p-4 mt-3">
      <div className="text-xs font-semibold text-muted mb-1">Add column</div>
      <p className="text-xs text-muted mb-3">A step uses a row's value by the column's name, for example <span className="font-mono">{'{{CARD_NUMBER}}'}</span>.</p>
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-60">
          <Input value={name} onChange={e => setName(typedKey(e.target.value))} placeholder="CARD_NUMBER" aria-label="Column name" className="font-mono" autoFocus autoComplete="off" invalid={!!problem || reserved || taken} />
          {problem && (
            <p className="text-xs text-danger-fg mt-1">{problem.message}. {problem.suggestion && <button type="button" className="underline font-medium" onClick={() => setName(problem.suggestion!)}>Use {problem.suggestion}</button>}</p>
          )}
          {!problem && reserved && <p className="text-xs text-danger-fg mt-1">{RESERVED_HINT}</p>}
          {!problem && taken && <p className="text-xs text-danger-fg mt-1">This dataset already has that column.</p>}
        </div>
        <label className="inline-flex items-center gap-1.5 text-sm text-ink mt-2" title="Stored encrypted and never shown again">
          <input type="checkbox" checked={secret} onChange={e => setSecretChoice(e.target.checked)} /> Secret
        </label>
        <Button type="submit" disabled={saving || !key || !!problem || reserved || taken}>{saving ? 'Adding…' : 'Add column'}</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        {!key && <span className="text-xs text-muted mt-2">Type a column name first.</span>}
      </div>
    </form>
  );
}

// ── CSV import ───────────────────────────────────────────────────────────────

function CSVImport({ datasetId, columns, onImported, onCancel }: { datasetId: string; columns: DatasetColumn[]; onImported: () => void; onCancel: () => void }) {
  const [csv, setCsv] = useState('');
  const [header, setHeader] = useState<'auto' | 'yes' | 'no'>('auto');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function pickFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error('That file is over 5 MB. Split it and import the parts.'); return; }
    try { setCsv(await file.text()); }
    catch { toast.error('Could not read that file'); }
  }

  async function handleImport() {
    if (!csv.trim()) return;
    setImporting(true);
    try {
      const r = await importDatasetCsv(datasetId, csv, header === 'auto' ? undefined : header === 'yes');
      const parts = [`${r.imported} ${r.imported === 1 ? 'row' : 'rows'} imported`];
      if (r.addedColumns.length) parts.push(`${r.addedColumns.length === 1 ? 'column' : 'columns'} added: ${r.addedColumns.map(c => c.name + (c.secret ? ' (secret)' : '')).join(', ')}`);
      if (r.repeated) parts.push(`${r.repeated} ${r.repeated === 1 ? 'line repeated' : 'lines repeated'} the name of an earlier line and replaced its values`);
      if (r.skipped) parts.push(`${r.skipped} skipped for having no identifier`);
      toast.success(parts.join(' · '), { duration: 8000 });
      setCsv('');
      onImported();
    } catch (err) { failed(err, 'Could not import the rows'); }
    finally { setImporting(false); }
  }

  return (
    <div className="bg-raised border border-dashed border-line-strong rounded-md p-4 mt-3">
      <div className="flex items-center gap-2 mb-1">
        <Upload className="w-4 h-4 text-muted" />
        <span className="text-xs font-semibold text-muted">Import rows from CSV</span>
      </div>
      <p className="text-xs text-muted mb-2">
        Paste the rows or choose a file. With a first line of column names, each value goes to the column of that name and new names become columns;
        without one, values go to this dataset's columns in order (<span className="font-mono">{columns.map(c => c.name).join(', ')}</span>).
        Put a value that contains a comma in double quotes. Values are stored exactly as written. A row whose identifier already exists is updated.
      </p>
      <Textarea
        value={csv}
        onChange={e => setCsv(e.target.value)}
        rows={6}
        aria-label="CSV rows"
        placeholder={'IDENTIFIER,USERNAME,PASSWORD\nGOLD-MEMBER,ada@example.com,example-password\nNEW-MEMBER,grace@example.com,"pass,with comma"'}
        className="font-mono"
      />
      <div className="flex flex-wrap items-center gap-3 mt-2">
        <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="hidden" onChange={e => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
        <Button variant="secondary" onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> Choose a file</Button>
        <label className="inline-flex items-center gap-2 text-xs text-muted">
          First line
          <Select value={header} onChange={e => setHeader(e.target.value as 'auto' | 'yes' | 'no')} aria-label="What the first line is">
            <option value="auto">Decide for me</option>
            <option value="yes">Is column names</option>
            <option value="no">Is a row</option>
          </Select>
        </label>
        <span className="flex-1" />
        {!csv.trim() && <span className="text-xs text-muted">Paste rows or choose a file first.</span>}
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button onClick={handleImport} disabled={importing || !csv.trim()}>{importing ? 'Importing…' : 'Import rows'}</Button>
      </div>
    </div>
  );
}

// ── Dataset detail ───────────────────────────────────────────────────────────

function DatasetDetail({ dataset, onDeleted, onCounts }: { dataset: DatasetInfo; onDeleted: (id: string) => void; onCounts: (id: string, rowCount: number) => void }) {
  const confirm = useConfirm();
  const { viewOnly } = useAuth();
  const [rows, setRows] = useState<DatasetRowData[]>([]);
  const [columns, setColumns] = useState<DatasetColumn[]>(dataset.columns);
  const [loading, setLoading] = useState(true);
  const [panel, setPanel] = useState<'row' | 'csv' | 'column' | null>(null);

  async function load() {
    try {
      const d = await listDatasetRows(dataset.id);
      setRows(d.rows); setColumns(d.columns);
      onCounts(dataset.id, d.rows.length);
    } catch (err) { failed(err, 'Could not load the rows'); }
  }
  useEffect(() => { setLoading(true); load().finally(() => setLoading(false)); }, [dataset.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const upsert = (row: DatasetRowData) => setRows(prev => {
    const next = [...prev.filter(r => r.id !== row.id), row].sort(byIdentifier);
    onCounts(dataset.id, next.length);
    return next;
  });

  async function saveColumns(next: DatasetColumn[]): Promise<boolean> {
    try {
      const { columns: saved } = await saveDatasetColumns(dataset.id, next);
      setColumns(saved);
      await load();   // a removed or newly secret column changes what the rows show
      return true;
    } catch (err) { failed(err, 'Could not change the columns'); return false; }
  }

  async function removeColumn(col: DatasetColumn) {
    if (!(await confirm({
      title: `Remove the column ${col.name}?`,
      message: `Its value is deleted from all ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}. Steps that use {{${col.name}}} will need the value from an environment.`,
      confirmLabel: 'Remove column', danger: true,
    }))) return;
    await saveColumns(columns.filter(c => c.name !== col.name));
  }

  async function makeColumnSecret(col: DatasetColumn) {
    if (!(await confirm({
      title: `Make ${col.name} a secret column?`,
      message: 'Its values are stored encrypted and never shown again in the dashboard or the API. A test that uses them can still type them: on a computer that runs tests, and in the own browser of an owner or admin who starts a run there. This cannot be undone: a secret column can be replaced or removed, not made readable.',
      confirmLabel: 'Make secret',
    }))) return;
    await saveColumns(columns.map(c => (c.name === col.name ? { ...c, secret: true } : c)));
  }

  // The rows as a CSV file the import reads back. Secret columns are empty in it: the
  // server never puts a secret value in the file.
  const secretNames = columns.filter(c => c.secret).map(c => c.name);
  async function downloadCsv() {
    try {
      await apiDownload(`/datasets/${dataset.id}/export.csv`, `${dataset.name.replace(/[^A-Za-z0-9._-]+/g, '-') || 'dataset'}.csv`);
      toast.success('CSV downloaded', secretNames.length > 0 ? { description: `Secret columns (${secretNames.join(', ')}) are empty in the file: secret values are never exported. Importing it back keeps the stored secrets.` } : undefined);
    } catch (err: any) { toast.error(err.message || 'The download did not work'); }
  }

  async function handleDelete() {
    const now = await listDatasets().then(r => r.datasets.find(d => d.id === dataset.id), () => undefined) ?? dataset;
    if (!(await confirm({
      title: `Delete "${dataset.name}"?`,
      message: `All ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} will be deleted. ${deleteDataSentence('dataset', now.test_count, now.plan_names ?? [], now.run_count)}`,
      confirmLabel: 'Delete dataset', danger: true,
    }))) return;
    try {
      await deleteDataset(dataset.id);
      onDeleted(dataset.id);
    } catch (err) { failed(err, 'Could not delete the dataset'); }
  }

  const toggle = (p: 'row' | 'csv' | 'column') => setPanel(cur => (cur === p ? null : p));
  // A new dataset is not empty: the server starts it with these three columns.
  const starter = rows.length === 0 && columns.map(c => c.name).join() === 'IDENTIFIER,USERNAME,PASSWORD';

  return (
    <div className="flex-1 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-ink flex items-center gap-2">
            <Table2 className="w-5 h-5 text-brand-500 shrink-0" /> <span className="truncate">{dataset.name}</span>
          </h3>
          <p className="text-xs text-subtle mt-0.5">{loading ? 'Loading…' : rows.length === 0 ? 'No rows yet' : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'} · ${columns.length} ${columns.length === 1 ? 'column' : 'columns'}`}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <Button disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => toggle('row')}><Plus className="w-4 h-4" /> Add row</Button>
          <Button variant="secondary" disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => toggle('column')}><Columns3 className="w-4 h-4" /> Add column</Button>
          <Button variant="secondary" disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => toggle('csv')}><Upload className="w-4 h-4" /> Import CSV</Button>
          {rows.length > 0 && <Button variant="secondary" onClick={downloadCsv} title={secretNames.length > 0 ? `Secret columns (${secretNames.join(', ')}) are empty in the file: secret values are never exported` : 'The rows as a CSV file that Import CSV reads back'}><Download className="w-4 h-4" /> Download CSV</Button>}
          {!viewOnly && <IconButton label="Delete dataset" tone="danger" onClick={handleDelete}><Trash2 /></IconButton>}
        </div>
      </div>

      <p className="text-xs text-muted mb-3">
        Each column has a name. A step that says <code className="font-mono bg-raised px-1 rounded">{'{{USERNAME}}'}</code> types this row's value from the USERNAME column, instead of the one the test was recorded with.
        A cell left empty is not used. To run a test once for every row, open the test and choose More, then Run once per row.
      </p>
      {!loading && starter && (
        <p className="text-xs text-muted mb-3" data-testid="starter-columns">
          We started it with three columns: IDENTIFIER (a name for each row, such as GOLD-MEMBER), USERNAME and PASSWORD. Add a row to fill them in, and add or remove columns to fit your test.
        </p>
      )}

      {panel === 'column' && <AddColumnForm columns={columns} onSave={saveColumns} onCancel={() => setPanel(null)} />}
      {panel === 'csv' && <CSVImport datasetId={dataset.id} columns={columns} onImported={() => { setPanel(null); load(); }} onCancel={() => setPanel(null)} />}

      {loading ? (
        <div className="text-subtle text-sm py-8 text-center">Loading rows…</div>
      ) : rows.length === 0 && panel !== 'row' ? (
        panel === null && <EmptyState icon={<Table2 />} title="No rows yet" hint="Add a row for each login or case the test should run with, or import them from a spreadsheet saved as a CSV file."
          action={viewOnly ? undefined : <div className="flex gap-2"><Button onClick={() => setPanel('row')}><Plus className="w-4 h-4" /> Add row</Button><Button variant="secondary" onClick={() => setPanel('csv')}><Upload className="w-4 h-4" /> Import CSV</Button></div>} />
      ) : (
        <div className="mt-3 overflow-x-auto rounded-md border border-line bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-raised border-b border-line">
                {columns.map(col => (
                  <th key={col.name} className="group/col px-3 py-2 text-left text-xs font-semibold text-muted whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 font-mono">
                      {col.name}
                      {col.secret && <span title="Secret: stored encrypted, never shown"><Lock className="w-3 h-3" aria-label="Secret" /></span>}
                      {!viewOnly && col.name !== 'IDENTIFIER' && !col.secret && col.name !== 'USERNAME' && (
                        <IconButton label={`Make ${col.name} secret`} size="sm" className="opacity-0 group-hover/col:opacity-100 focus:opacity-100" onClick={() => makeColumnSecret(col)}><Lock /></IconButton>
                      )}
                      {!viewOnly && col.name !== 'IDENTIFIER' && (
                        <IconButton label={`Remove column ${col.name}`} size="sm" tone="danger" className="opacity-0 group-hover/col:opacity-100 focus:opacity-100" onClick={() => removeColumn(col)}><Trash2 /></IconButton>
                      )}
                    </span>
                  </th>
                ))}
                <th className="px-2 py-2 w-20"></th>
              </tr>
            </thead>
            <tbody>
              {panel === 'row' && <AddRowLine datasetId={dataset.id} columns={columns} onAdded={upsert} onCancel={() => setPanel(null)} />}
              {rows.map(row => (
                <RowLine key={row.id} datasetId={dataset.id} row={row} columns={columns} onSaved={upsert}
                  onDeleted={id => setRows(prev => { const next = prev.filter(r => r.id !== id); onCounts(dataset.id, next.length); return next; })} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────

export function Datasets() {
  usePageTitle('Datasets');
  const [datasets, setDatasets] = useState<DatasetInfo[]>([]);
  const [loading, setLoading] = useState(true);
  // `?id=`: a link straight to one (the From code tab of a project links to its own).
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('id'));
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const selected = datasets.find(d => d.id === selectedId) || null;

  useEffect(() => {
    listDatasets()
      .then(d => { setDatasets(d.datasets); if (d.datasets.length === 1) setSelectedId(d.datasets[0].id); else setSelectedId(id => (id && d.datasets.some((x: { id: string }) => x.id === id) ? id : null)); })
      .catch(err => failed(err, 'Could not load the datasets'))
      .finally(() => setLoading(false));
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const { dataset } = await createDataset(name);
      setDatasets(prev => [...prev, dataset as DatasetInfo].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedId(dataset.id);
      setNewName('');
      setShowCreate(false);
    } catch (err) { failed(err, 'Could not create the dataset'); }
    finally { setCreating(false); }
  }

  const { viewOnly } = useAuth();
  const newButton = <Button disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => setShowCreate(v => !v)}><Plus className="w-4 h-4" /> New dataset</Button>;

  return (
    <div>
      <PageHeader
        title="Datasets"
        meta="A dataset is a table of values, such as ten logins. A test set to “Run once per row” runs once for each row. Every project can use it."
        actions={newButton}
      />

      {showCreate && !viewOnly && (
        <form onSubmit={handleCreate} className="bg-raised border border-line rounded-md px-5 py-4 mb-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-56">
            <label className="block text-xs font-medium text-muted mb-1" htmlFor="new-dataset-name">Dataset name</label>
            <Input id="new-dataset-name" autoFocus value={newName} onChange={e => setNewName(e.target.value)} placeholder="For example Returning customers" onKeyDown={e => e.key === 'Escape' && setShowCreate(false)} />
          </div>
          <Button type="submit" disabled={creating || !newName.trim()}>{creating ? 'Creating…' : 'Create'}</Button>
          <Button variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
          {!newName.trim() && <span className="text-xs text-muted pb-2.5" data-testid="create-reason">Type a name first.</span>}
        </form>
      )}

      {loading ? (
        <div className="text-subtle text-sm">Loading datasets…</div>
      ) : datasets.length === 0 ? (
        !showCreate && <Card><EmptyState icon={<Table2 />} title="No datasets yet" hint="A dataset is a table of values, such as ten logins. A test set to “Run once per row” runs once for each row." action={newButton} /></Card>
      ) : (
        <div className="flex flex-col lg:flex-row gap-5 lg:min-h-[400px]">
          <div className="lg:w-52 shrink-0">
            <ul className="space-y-1">
              {datasets.map(ds => (
                <li key={ds.id}>
                  <button onClick={() => setSelectedId(ds.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                      selectedId === ds.id ? 'bg-brand-50 text-brand-700 border border-brand-200' : 'text-ink hover:bg-raised border border-transparent'
                    }`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 min-w-0">
                        <Table2 className="w-4 h-4 opacity-60 shrink-0" />
                        <span className="truncate">{ds.name}</span>
                      </div>
                      <span className="text-xs text-subtle shrink-0 ml-1" title={`${ds.row_count} ${ds.row_count === 1 ? 'row' : 'rows'}`}>{ds.row_count}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex-1 min-w-0 bg-card rounded-md border border-line p-5">
            {selected ? (
              <DatasetDetail
                key={selected.id}
                dataset={selected}
                onDeleted={id => { setDatasets(prev => prev.filter(d => d.id !== id)); setSelectedId(null); }}
                onCounts={(id, rowCount) => setDatasets(prev => prev.map(d => (d.id === id && d.row_count !== rowCount ? { ...d, row_count: rowCount } : d)))}
              />
            ) : (
              <EmptyState icon={<Table2 />} title="Select a dataset" hint="Its columns and rows show here." />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
