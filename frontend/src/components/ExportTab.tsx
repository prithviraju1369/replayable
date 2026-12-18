import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { Button } from '../ui';
import { FindBox, matches } from '../ui/Picker';
import { fetchProjects, fetchSessions, fetchEnvironments, fetchDatasets, exportBundle } from '../lib/api';
import type { Project, Session, Environment, Dataset } from '../types';

export function ExportTab() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selectedProjectIds, setSelectedProjectIds] = useState<Set<string>>(new Set());
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(null);
  const [findProject, setFindProject] = useState('');
  const [findTest, setFindTest] = useState('');
  const [projectSessions, setProjectSessions] = useState<Session[]>([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(new Set());
  const [selectedEnvironmentNames, setSelectedEnvironmentNames] = useState<Set<string>>(new Set());
  const [selectedDatasetNames, setSelectedDatasetNames] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchProjects().then(d => setProjects(d.projects)).catch(console.error);
    fetchEnvironments().then(d => setEnvironments(d.environments)).catch(console.error);
    fetchDatasets().then(d => setDatasets(d.datasets)).catch(console.error);
  }, []);

  async function toggleExpand(projectId: string) {
    if (expandedProjectId === projectId) {
      setExpandedProjectId(null);
      return;
    }
    setExpandedProjectId(projectId);
    const data = await fetchSessions(projectId);
    setProjectSessions(data.sessions);
  }

  function toggleInSet(setter: (updater: (prev: Set<string>) => Set<string>) => void, value: string) {
    setter(prev => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value); else next.add(value);
      return next;
    });
  }

  const hasSelection =
    selectedProjectIds.size > 0 || selectedSessionIds.size > 0 ||
    selectedEnvironmentNames.size > 0 || selectedDatasetNames.size > 0;

  async function handleExport() {
    setExporting(true);
    setError('');
    try {
      const { bundle, added } = await exportBundle({
        projectIds: [...selectedProjectIds],
        sessionIds: [...selectedSessionIds],
        environmentNames: [...selectedEnvironmentNames],
        datasetNames: [...selectedDatasetNames],
      });
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `replayable-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      // A chosen test that runs another test's steps is only whole with it.
      if (added?.length) toast.success(`${added.length === 1 ? 'One more test is' : `${added.length} more tests are`} in the file`, { description: `${added.map(t => `“${t}”`).join(', ')}: the tests you chose run ${added.length === 1 ? 'its' : 'their'} steps.`, duration: 8000 });
    } catch (err: any) {
      setError(err.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">Tick what to take along, then download the file. Passwords and other secret values are never put in it. <span className="text-subtle" title="Technical detail">(The file is named replayable-export-date.json.)</span></p>
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <h3 className="text-sm font-semibold text-ink">Projects</h3>
          {projects.length > 8 && <span className="text-xs text-muted">{selectedProjectIds.size ? `${selectedProjectIds.size} ticked` : 'None ticked'}</span>}
          <FindBox value={findProject} onChange={setFindProject} count={projects.length} placeholder="Find a project" className="w-56 max-w-full ml-auto" />
        </div>
        <div className="border rounded-lg divide-y max-h-[28rem] overflow-y-auto">
          {projects.filter(p => matches({ value: p.id, label: p.name }, findProject) || selectedProjectIds.has(p.id) || expandedProjectId === p.id).map(p => (
            <div key={p.id}>
              <div className="flex items-center gap-2 px-3 py-2">
                <label className="flex-1 min-w-0 flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedProjectIds.has(p.id)}
                    onChange={() => toggleInSet(setSelectedProjectIds, p.id)}
                  />
                  <span className="text-sm truncate" title={p.name}>{p.name}</span>
                </label>
                <button onClick={() => toggleExpand(p.id)} aria-expanded={expandedProjectId === p.id} aria-label={`${expandedProjectId === p.id ? 'Hide tests of' : 'Pick tests of'} ${p.name} instead`} className="text-xs text-brand-600 hover:underline shrink-0">
                  {expandedProjectId === p.id ? 'Hide tests' : 'Pick tests instead'}
                </button>
              </div>
              {expandedProjectId === p.id && (
                <div className="pl-8 pr-3 pb-2 space-y-1">
                  <FindBox value={findTest} onChange={setFindTest} count={projectSessions.length} placeholder="Find a test" className="mb-1 max-w-xs" />
                  {projectSessions.filter(s => matches({ value: s.id, label: s.title || '' }, findTest) || selectedSessionIds.has(s.id)).map(s => (
                    <label key={s.id} className="flex items-center gap-2 text-sm text-muted">
                      <input
                        type="checkbox"
                        checked={selectedSessionIds.has(s.id)}
                        onChange={() => toggleInSet(setSelectedSessionIds, s.id)}
                      />
                      {s.title}
                    </label>
                  ))}
                  {projectSessions.length === 0 && <p className="text-xs text-subtle">No tests</p>}
                </div>
              )}
            </div>
          ))}
          {projects.length === 0 && <p className="text-xs text-subtle px-3 py-2">No projects</p>}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-ink mb-2">Environments</h3>
        <div className="border rounded-lg divide-y">
          {environments.map(e => (
            <label key={e.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={selectedEnvironmentNames.has(e.name)}
                onChange={() => toggleInSet(setSelectedEnvironmentNames, e.name)}
              />
              {e.name}
            </label>
          ))}
          {environments.length === 0 && <p className="text-xs text-subtle px-3 py-2">No environments</p>}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-ink mb-2">Datasets</h3>
        <div className="border rounded-lg divide-y">
          {datasets.map(d => (
            <label key={d.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={selectedDatasetNames.has(d.name)}
                onChange={() => toggleInSet(setSelectedDatasetNames, d.name)}
              />
              {d.name}
            </label>
          ))}
          {datasets.length === 0 && <p className="text-xs text-subtle px-3 py-2">No datasets</p>}
        </div>
      </div>

      {error && <div className="text-sm text-danger-fg">{error}</div>}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handleExport} disabled={!hasSelection || exporting}>{exporting ? 'Exporting…' : 'Download export'}</Button>
        {!hasSelection && <span className="text-sm text-muted" data-testid="export-reason">Tick what to export first.</span>}
      </div>
    </div>
  );
}
