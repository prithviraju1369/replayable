import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Upload } from 'lucide-react';
import { previewImportBundle, runImport } from '../lib/api';
import { useApp } from '../context/AppContext';
import { Button, Callout, Card } from '../ui';
import type { ExportBundle, ImportPreviewSummary, ImportResult } from '../types';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// The steps that cannot run, by the test they are in.
function byTest(problems: NonNullable<ImportPreviewSummary['problems']>) {
  const out = new Map<string, string[]>();
  for (const p of problems) {
    const key = p.test ? `Test “${p.test}”` : 'In the file';
    out.set(key, [...(out.get(key) || []), p.step ? `step ${p.step}: ${p.problem}` : p.problem]);
  }
  return [...out.entries()];
}

export function ImportTab() {
  const { refreshProjects } = useApp();
  const [bundle, setBundle] = useState<ExportBundle | null>(null);
  const [summary, setSummary] = useState<ImportPreviewSummary | null>(null);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    setResult(null);
    setFileName(file.name);
    try {
      const text = await file.text();
      let parsed: ExportBundle;
      try { parsed = JSON.parse(text) as ExportBundle; } catch { throw new Error('This is not an Replayable export file, or it was cut off. Choose the file you downloaded with Export (its name starts with replayable-export).'); }
      const { summary: s } = await previewImportBundle(parsed);
      setBundle(parsed);
      setSummary(s);
    } catch (err: any) {
      setError(err.message || 'The file could not be read');
      setBundle(null);
      setSummary(null);
    } finally {
      input.value = '';   // the same file can be chosen again after it was corrected
    }
  }

  const problems = summary?.problemCount || 0;
  async function handleConfirm() {
    if (!bundle) return;
    setImporting(true);
    setError('');
    try {
      const { result: r } = await runImport(bundle, problems > 0);
      setResult(r);
      setBundle(null);
      setSummary(null);
      refreshProjects();
    } catch (err: any) {
      setError(err.message || 'The import did not work');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Brings projects, tests, environments and datasets from a file made with Export. You see what is in it before anything is added. Passwords and other secret values are never in the file: you enter them again.</p>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFile} aria-label="Export file" className="hidden" />
        <Button variant={summary ? 'secondary' : 'primary'} onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> {fileName ? 'Choose another file…' : 'Choose a file…'}</Button>
        <span className="text-sm text-muted" data-testid="import-file-name">{fileName || 'No file chosen yet. It is the file you downloaded with Export.'}</span>
      </div>
      {error && <Callout tone="danger">{error}</Callout>}

      {summary && (
        <Card className="p-5 space-y-4 text-sm text-ink">
          <div>
            <p className="font-medium">{count(summary.newProjectCount, 'project')} with {count(summary.newSessionCount, 'test')} will be added{(summary.projects || []).length > 0 ? `: ${summary.projects!.join(', ')}` : ''}.</p>
            {(summary.besideExisting || []).map(b => <p key={b.addedAs} className="text-muted mt-1">You already have a project “{b.name}”. It stays as it is; the one from the file is added as “{b.addedAs}”.</p>)}
            {summary.environments.map(e => <p key={e.originalName} className="text-muted mt-1">Environment “{e.originalName}”{e.finalName !== e.originalName ? `, added as “${e.finalName}”` : ''}</p>)}
            {summary.datasets.map(d => <p key={d.originalName} className="text-muted mt-1">Dataset “{d.originalName}”{d.finalName !== d.originalName ? `, added as “${d.finalName}”` : ''}</p>)}
          </div>

          {problems > 0 && (
            <Callout tone="warning" title={problems === 1 ? 'One thing in this file cannot run as it is' : `${problems} things in this file cannot run as they are`}>
              <ul className="space-y-1.5">
                {byTest(summary.problems || []).slice(0, 20).map(([where, lines]) => <li key={where}><span className="font-medium">{where}</span><List items={lines} /></li>)}
              </ul>
              {problems > (summary.problems || []).length && <p className="mt-1">And {problems - (summary.problems || []).length} more.</p>}
            </Callout>
          )}
          {(summary.missingTests || []).length > 0 && (
            <Note title="Some tests need a test that is not in this file">
              <List items={summary.missingTests!.map(m => `“${m.test}” runs the steps of “${m.uses}”. Until you choose another test on that step, it cannot run.`)} />
            </Note>
          )}
          {(summary.secretsToEnter || []).length > 0 && (
            <Note title="These secret values are not in the file. Enter them again after the import:">
              <List items={summary.secretsToEnter!.map(x => `${x.where}: ${x.names.join(', ')}`)} />
            </Note>
          )}
          {(summary.noValue || []).length > 0 && (
            <Note title="These names have no value in the file. Define them in an environment before you run the tests:">
              <List items={summary.noValue!.map(x => `${x.name} (${count(x.tests, 'test')})`)} />
            </Note>
          )}
          {(summary.environmentsLeftOut || 0) > 0 && <Note title={`${count(summary.environmentsLeftOut!, 'environment')} in this file will be left out: only an owner or admin can add environments.`} />}
          {summary.droppedEnvironmentRefs > 0 && <Note title={`${count(summary.droppedEnvironmentRefs, 'test')} will have no default environment: the one ${summary.droppedEnvironmentRefs === 1 ? 'it uses' : 'they use'} is not added.`} />}
          {summary.droppedDatasetRefs > 0 && <Note title={`${count(summary.droppedDatasetRefs, 'test')} will have no dataset row: the dataset ${summary.droppedDatasetRefs === 1 ? 'it uses' : 'they use'} is not in this file.`} />}
          {(summary.emptyTests || 0) > 0 && <Note title={`${count(summary.emptyTests!, 'test')} in this file ${summary.emptyTests === 1 ? 'has' : 'have'} no steps.`} />}

          <Button onClick={handleConfirm} disabled={importing}>{importing ? 'Importing…' : problems > 0 ? 'Import as it is' : 'Import'}</Button>
        </Card>
      )}

      {result && (
        <Callout tone="success" title={`${count(result.createdProjects.length, 'project')} added`}>
          {result.createdProjects.map(p => <p key={p.id}><Link to={`/projects/${p.id}/tests`} className="underline">{p.name}</Link></p>)}
        </Callout>
      )}
    </div>
  );
}

function List({ items }: { items: ReactNode[] }) { return <ul className="list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>; }
function Note({ title, children }: { title: string; children?: ReactNode }) { return <div className="text-warning-fg"><p>{title}</p>{children}</div>; }
