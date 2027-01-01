import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useApp } from '../context/AppContext';
import { ProjectCard, ProjectRow } from '../components/ProjectCard';
import { createProject } from '../lib/api';
import { useWorkspaceStats, runTime } from '../lib/workspaceStats';
import { EXTENSION_INSTALL_URL } from '../lib/links';
import { SameNameWarning, projectWithName, tidyName } from '../components/ProjectRename';
import { Plus, FolderOpen, LayoutGrid, List, Search } from 'lucide-react';
import { PageHeader, Page, Button, Input, Select, Card, EmptyState, IconButton, usePageTitle, cx } from '../ui';
import { useConfirm } from '../ui/confirm';
import { toast } from 'sonner';
import { PASS_RATE_LINE } from '../lib/passRate';
import { toastError } from '../lib/planToast';
import { useAuth } from '../context/AuthContext';
import { VIEW_ONLY_WHY } from '../lib/viewOnly';

type View = 'list' | 'grid';
type Sort = 'activity' | 'name' | 'failing';
const VIEW_KEY = 'qa_projects_view';

export function Projects() {
  usePageTitle('Projects');
  const { projects, isLoading, refreshProjects } = useApp();
  const { stats } = useWorkspaceStats(projects);
  const [params, setParams] = useSearchParams();
  const [showForm, setShowForm] = useState(params.get('new') === '1');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('activity');
  const confirm = useConfirm();
  const { viewOnly } = useAuth();
  const [view, setView] = useState<View>(() => { try { return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } });

  useEffect(() => { if (params.get('new') === '1') { setShowForm(true); params.delete('new'); setParams(params, { replace: true }); } }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  function chooseView(v: View) { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window */ } }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    // A name that is taken is asked about BEFORE the second project exists (the small line under
    // the field is easy to miss, and Enter is quick). Every way to a new project ends in this form.
    const twin = projectWithName(projects, name);
    if (twin && !(await confirm({ title: `You already have a project called “${twin.name}”. Create it anyway?`, message: 'Two projects with one name are hard to tell apart in the menu and in lists.', confirmLabel: 'Create it anyway', cancelLabel: 'Choose another name' }))) return;
    setSaving(true);
    try {
      await createProject({ name: tidyName(name), description });
      setName(''); setDescription('');
      setShowForm(false);
      toast.success(`Project “${tidyName(name)}” created`);
      await refreshProjects();
    } catch (err: any) {
      toastError(err, 'The project could not be created');
    } finally { setSaving(false); }
  }

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = projects.filter(p => !needle || `${p.name} ${p.description || ''}`.toLowerCase().includes(needle));
    const activity = (id: string, fallback: string) => new Date(stats[id]?.lastActivity || fallback).getTime() || 0;
    if (sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'failing') rows.sort((a, b) => (stats[b.id]?.failing.length || 0) - (stats[a.id]?.failing.length || 0) || a.name.localeCompare(b.name));
    else rows.sort((a, b) => activity(b.id, b.updated_at) - activity(a.id, a.updated_at));
    return rows;
  }, [projects, q, sort, stats]);

  const totalTests = projects.reduce((n, p) => n + (stats[p.id]?.sessions.length || 0), 0);
  const failingProjects = projects.filter(p => (stats[p.id]?.failing.length || 0) > 0).length;
  const weekRuns = projects.reduce((n, p) => n + (stats[p.id]?.runs.filter(r => runTime(r) > Date.now() - 7 * 86_400_000).length || 0), 0);

  if (isLoading) return <Page><div className="h-8 w-48 rounded bg-raised animate-pulse" /><div className="mt-6 h-64 rounded-xl bg-raised animate-pulse" /></Page>;

  const form = showForm && !viewOnly && (
    <form onSubmit={handleCreate} className="p-3 rounded-xl border border-brand-200 bg-brand-50/40 mb-4 qa-fade-up space-y-2" aria-label="New project">
      <p className="text-xs text-muted">A project holds the tests of one website or app. Name it after the site, for example “Web shop”.</p>
      <div className="flex flex-col md:flex-row md:items-center gap-2">
        <Input value={name} onChange={e => setName(e.target.value)} placeholder="Project name, for example Web shop" aria-label="Project name" className="md:max-w-xs" autoFocus maxLength={120} />
        <Input value={description} onChange={e => setDescription(e.target.value)} placeholder="What it covers (optional)" aria-label="Description" className="md:flex-1" />
        <div className="flex gap-2">
          <Button type="submit" disabled={saving || !tidyName(name)} aria-describedby="new-project-why">{saving ? 'Creating…' : 'Create project'}</Button>
          <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
        </div>
      </div>
      {/* Why the button is grey, in sight (not only on hover); and a name that is taken, before it is made twice. */}
      {!tidyName(name) ? <p id="new-project-why" className="text-xs text-muted">Type a project name to create it.</p> : <SameNameWarning name={name} />}
    </form>
  );

  return (
    <Page>
      <PageHeader
        title="Projects"
        meta={projects.length ? <>{projects.length} {projects.length === 1 ? 'project' : 'projects'} · {totalTests} tests · {weekRuns} runs this week{failingProjects > 0 && <span className="text-danger-fg"> · {failingProjects} with a test whose last run failed</span>}</> : 'Group your tests by the site or app they cover'}
        actions={<Button disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => setShowForm(s => !s)} aria-expanded={showForm}><Plus /> New project</Button>}
      />
      {form}
      {projects.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FolderOpen />}
            title="No projects yet"
            hint="A project holds the tests of one website or app, and their runs. Create one, then record a test with the Replayable Recorder in Chrome, or describe one to Ask Replayable."
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => setShowForm(true)}><Plus className="w-4 h-4" /> New project</Button>
                <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-600 hover:text-brand-800">Get the recorder</a>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="relative flex-1 min-w-48 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle pointer-events-none" aria-hidden />
              <Input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a project" aria-label="Find a project" className="pl-9" />
            </div>
            <Select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label="Sort projects" className="w-44">
              <option value="activity">Recent activity</option>
              <option value="failing">Most failed tests</option>
              <option value="name">Name</option>
            </Select>
            <div className="ml-auto inline-flex p-0.5 rounded-lg border border-line bg-raised" role="group" aria-label="View">
              <IconButton size="sm" label="List view" aria-pressed={view === 'list'} onClick={() => chooseView('list')} className={cx(view === 'list' && 'bg-card text-ink shadow-sm ring-1 ring-line')}><List /></IconButton>
              <IconButton size="sm" label="Grid view" aria-pressed={view === 'grid'} onClick={() => chooseView('grid')} className={cx(view === 'grid' && 'bg-card text-ink shadow-sm ring-1 ring-line')}><LayoutGrid /></IconButton>
            </div>
          </div>
          {visible.length === 0 ? (
            <Card><EmptyState title={`No project matches “${q}”`} hint="Try another word, or create it." action={<Button variant="secondary" disabled={viewOnly} title={viewOnly ? VIEW_ONLY_WHY : undefined} onClick={() => { setName(q); setShowForm(true); }}><Plus /> Create “{q}”</Button>} /></Card>
          ) : view === 'list' ? (
            <div className="rounded-xl border border-line bg-card shadow-sm overflow-hidden">
              <div className="hidden md:grid grid-cols-[minmax(0,2.4fr)_minmax(0,1.3fr)_7rem_5rem_6rem_auto] gap-x-4 px-4 py-2 text-xs font-medium text-muted bg-raised/50 border-b border-line">
                <span>Project</span><span>Latest run</span><span>Recent runs</span><span className="text-right">Pass rate</span><span className="text-right">Activity</span><span className="w-[7.25rem]" />
              </div>
              <ul>{visible.map(p => <ProjectRow key={p.id} project={p} stats={stats[p.id]} onDeleted={refreshProjects} />)}</ul>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {visible.map(p => <ProjectCard key={p.id} project={p} stats={stats[p.id]} onDeleted={refreshProjects} />)}
            </div>
          )}
          {/* How a project's pass rate is counted, printed (not only in a tooltip). */}
          {visible.some(p => stats[p.id]?.passRate7 != null) && <p className="mt-3 px-1 text-xs text-muted" data-testid="pass-rate-line">Pass rate, last 7 days: of the runs that finished, the share that passed. {PASS_RATE_LINE}</p>}
        </>
      )}
    </Page>
  );
}
