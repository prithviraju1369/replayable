import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Trash2, ShieldCheck, X, Plus, Settings2, ChevronRight, Figma } from 'lucide-react';
import type { Project } from '../types';
import { formatDate } from '../lib/utils';
import { deleteProject, addProjectHeaders, removeProjectHeader, fetchSessions } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { RenameProjectForm } from './ProjectRename';
import type { ProjectStats } from '../lib/workspaceStats';
import { PASS_RATE_RULE } from '../lib/passRate';
import { useConfirm } from '../ui/confirm';
import { cx, runLabel, shownRunStatus } from '../ui';
import { DateTime } from '../ui/format';
import { RunDot, RunStrip, ProjectMark } from '../ui/RunViz';
import { ProjectFigma } from './ProjectFigma';

// Request headers every run of the project sends. Normally filled automatically: when the
// recording browser adds a header on its own (a bot-protection bypass extension, a proxy),
// the extension saves it here. Values are never shown; a header can be removed or added.
function RunHeaders({ project }: { project: Project }) {
  const [names, setNames] = useState<string[]>(project.request_header_names || []);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  async function remove(n: string) { const r = await removeProjectHeader(project.id, n); setNames(r.request_header_names); }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !value) return;
    const r = await addProjectHeaders(project.id, { [name.trim()]: value });
    setNames(r.request_header_names); setName(''); setValue(''); setAdding(false);
  }
  if (names.length === 0 && !adding) {
    return <button onClick={() => setAdding(true)} className="mt-3 text-xs text-subtle hover:text-brand-700 flex items-center gap-1" title="Only if your site blocks automated browsers: the person who runs the site gives you a name and a secret value that let your tests in. Most projects need none. Runs send it to the tested site only (its own domain and subdomains), never to other sites its pages load."><Plus className="w-3 h-3" /> Request header</button>;
  }
  return (
    <div className="mt-3">
    <div className="flex flex-wrap items-center gap-1.5" title="Sent with everything a run of this project asks the tested site for. Kept from your browser while recording, when it adds one.">
      {names.map(n => (
        <span key={n} className="inline-flex items-center gap-1 text-xs bg-success-bg text-success-fg border border-success-border px-2 py-0.5 rounded">
          <ShieldCheck className="w-3 h-3" /> {n}
          <button onClick={() => remove(n)} className="ml-0.5 hover:text-danger-fg" title={`Stop sending ${n}`} aria-label={`Stop sending ${n}`}><X className="w-3 h-3" /></button>
        </span>
      ))}
      {adding ? (
        <form onSubmit={add} className="flex items-center gap-1">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Header-Name" aria-label="The header's name" className="w-32 px-2 py-0.5 border border-line-strong bg-card text-ink rounded text-xs font-mono" />
          <input value={value} onChange={e => setValue(e.target.value)} placeholder="value" aria-label="Its secret value" type="password" autoComplete="off" className="w-28 px-2 py-0.5 border border-line-strong bg-card text-ink rounded text-xs font-mono" />
          <button type="submit" className="text-xs text-brand-700 font-medium">Save</button>
          <button type="button" onClick={() => setAdding(false)} className="text-xs text-subtle">Cancel</button>
        </form>
      ) : (
        <button onClick={() => setAdding(true)} className="text-xs text-subtle hover:text-brand-700" title="Add a request header by hand" aria-label="Add a request header">+</button>
      )}
    </div>
    </div>
  );
}

// What goes with the project, said in numbers before it is deleted.
export function deleteProjectMessage(tests: number | null): string {
  const what = tests === null ? 'Every test in this project, with its runs and results,'
    : tests === 0 ? 'This project has no tests. The project'
    : tests === 1 ? 'The 1 test in this project, with its runs and results,'
    : `All ${tests} tests in this project, with their runs and results,`;
  return `${what} will be deleted. This cannot be undone.`;
}

function useDelete(project: Project, onDeleted?: () => void) {
  const confirm = useConfirm();
  return async (e: React.MouseEvent) => {
    e.preventDefault();
    // Counted now, not from the list's numbers: a test recorded a minute ago goes too.
    const tests = await fetchSessions(project.id).then(r => r.sessions.length).catch(() => null);
    if (!(await confirm({ title: `Delete "${project.name}"?`, message: deleteProjectMessage(tests), confirmLabel: tests ? `Delete project and ${tests} ${tests === 1 ? 'test' : 'tests'}` : 'Delete project', danger: true }))) return;
    await deleteProject(project.id);
    onDeleted?.();
  };
}

// The way into a project's settings, with its word next to the icon.
function SettingsButton({ project, open, onClick }: { project: Project; open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} aria-label={open ? `Hide settings for ${project.name}` : `Settings for ${project.name}`} title="Rename the project, add a Figma token for design checks, or delete it"
      className={cx('inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', open ? 'bg-raised text-ink' : 'text-muted hover:text-ink hover:bg-raised')}>
      <Settings2 className="w-3.5 h-3.5" aria-hidden /> Settings
    </button>
  );
}

// The project's own settings: its name, request headers, the Figma token, links, delete.
function ProjectSettings({ project, onDeleted }: { project: Project; onDeleted?: () => void }) {
  const handleDelete = useDelete(project, onDeleted);
  const { viewOnly } = useAuth();
  return (
    <div className="text-sm" data-testid="project-settings">
      {/* What this is, and under each title one plain sentence before anything is opened (the third look of 2026-12-07, finding 6). */}
      <p className="text-xs text-muted mb-3">Settings of this project only. Most projects need nothing here but a name.</p>
      {!viewOnly && <>
        <div className="text-xs font-medium text-muted">Name</div>
        <p className="text-xs text-subtle mb-1.5">What the project is called in lists and reports, for example the name of the site it tests.</p>
        <RenameProjectForm project={project} compact />
      </>}
      <div className="mt-4 text-xs font-medium text-muted" title="For sites that block automated visits: a secret your site's team gives you, sent with every visit a run makes to your site.">Advanced: sent with every run</div>
      <p className="text-xs text-subtle" data-testid="request-header-who">Only if your site blocks automated browsers: the person who runs the site gives you a name and a secret value that let your tests in, sent with every visit a run makes. Most projects need none.</p>
      <RunHeaders project={project} />
      <div className="mt-4 text-xs font-medium text-muted">Design checks</div>
      <p className="text-xs text-subtle mb-1.5">Compare your pages with your Figma design. Only the Figma token is kept here; the Figma link is pasted in the recorder when a design check is added.</p>
      <ProjectFigma project={project} />
      <div className="mt-4 pt-3 border-t border-line flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-subtle">Created {formatDate(project.created_at)} · <Link to="/environments" className="hover:text-brand-700">Environments</Link></span>
        <button onClick={handleDelete} className="inline-flex items-center gap-1.5 text-xs text-subtle hover:text-danger-fg rounded px-1.5 py-1 hover:bg-danger-bg" aria-label={`Delete project ${project.name}`}><Trash2 className="w-3.5 h-3.5" /> Delete project</button>
      </div>
    </div>
  );
}

function LatestRun({ stats }: { stats: ProjectStats | null | undefined }) {
  if (stats === undefined || stats === null) return <span className="inline-block h-3 w-20 rounded bg-raised animate-pulse" />;
  const r = stats.latest;
  if (!r) return <span className="text-xs text-subtle">No runs yet</span>;
  return (
    <Link to={`/runs/${r.id}/results`} className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink min-w-0" title={r.session_title || undefined}>
      <RunDot status={shownRunStatus(r)} className="!w-2 !h-2" /> <span className="truncate">{runLabel(r)} <DateTime value={r.started_at || r.stopped_at || null} /></span>
    </Link>
  );
}

// `/projects?settings=<project id>` opens that project's settings and brings it into view: the
// recorder and the test page send a person here to save the Figma token (the review of 2026-12-21:
// nothing said where the token goes).
function useOpenByLink(project: Project) {
  const [params] = useSearchParams();
  const asked = params.get('settings') === project.id;
  const [open, setOpen] = useState(asked);
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => { if (asked) { setOpen(true); ref.current?.scrollIntoView({ block: 'center' }); } }, [asked]);
  return { open, setOpen, ref };
}

function figmaConnected(p: Project) { return !!(p.figma?.configured ?? p.has_figma_token); }

// One row of the projects list.
export function ProjectRow({ project, stats, onDeleted }: { project: Project; stats?: ProjectStats | null; onDeleted?: () => void }) {
  const { open, setOpen, ref } = useOpenByLink(project);
  const tests = stats?.sessions.length;
  return (
    <li ref={ref as any} className="border-t border-line first:border-t-0">
      <div className="group relative grid grid-cols-[1fr_auto] md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.3fr)_7rem_5rem_6rem_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-raised/50">
        <Link to={`/projects/${project.id}/tests`} className="flex items-center gap-3 min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          <ProjectMark name={project.name} />
          <div className="min-w-0">
            <div className="text-sm font-medium text-ink truncate" title={project.name}>{project.name}</div>
            <div className="text-xs text-muted truncate" title={project.description || undefined}>{project.description || (tests != null ? `${tests} ${tests === 1 ? 'test' : 'tests'}` : ' ')}</div>
          </div>
        </Link>
        <div className="hidden md:block min-w-0"><LatestRun stats={stats} /></div>
        <div className="hidden md:block">{stats ? <RunStrip runs={stats.runs} slots={14} /> : null}</div>
        <div className="hidden md:block text-right text-sm tabular-nums text-ink" title={PASS_RATE_RULE}>{stats?.passRate7 != null ? `${stats.passRate7}%` : <span className="text-subtle">–</span>}</div>
        <div className="hidden md:block text-right text-xs text-muted"><DateTime value={stats?.lastActivity || project.updated_at} /></div>
        <div className="flex items-center gap-1 justify-end">
          {figmaConnected(project) && <span className="hidden lg:inline-flex text-subtle" title="Figma token saved"><Figma className="w-3.5 h-3.5" aria-label="Figma token saved" /></span>}
          <SettingsButton project={project} open={open} onClick={() => setOpen(o => !o)} />
          <Link to={`/projects/${project.id}/tests`} aria-label={`Open ${project.name}`} className="hidden md:grid place-items-center w-7 h-7 rounded-md text-subtle group-hover:text-ink hover:bg-raised"><ChevronRight className="w-4 h-4" /></Link>
        </div>
        <div className="md:hidden col-span-2 flex items-center gap-3 pl-11 text-xs text-muted">
          <LatestRun stats={stats} />{stats?.passRate7 != null && <span>· {stats.passRate7}% passed</span>}
        </div>
      </div>
      {open && <div className="px-4 pb-4 md:pl-[3.75rem] bg-raised/30 border-t border-line pt-3 qa-fade-up"><ProjectSettings project={project} onDeleted={onDeleted} /></div>}
    </li>
  );
}

// A project as a tile in the grid view.
export function ProjectCard({ project, stats, onDeleted }: { project: Project; stats?: ProjectStats | null; onDeleted?: () => void }) {
  const { open, setOpen, ref } = useOpenByLink(project);
  const tests = stats?.sessions.length;
  return (
    <div ref={ref as any} className="group bg-card rounded-xl border border-line shadow-sm hover:border-line-strong transition-colors flex flex-col">
      <div className="p-4 flex items-start gap-3">
        <ProjectMark name={project.name} size="lg" />
        <Link to={`/projects/${project.id}/tests`} className="min-w-0 flex-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          {/* A long name or description takes two lines at most; the full text is in the tooltip. */}
          <h3 className="text-sm font-semibold text-ink break-words line-clamp-2 group-hover:text-brand-700" title={project.name}>{project.name}</h3>
          <p className="text-xs text-muted break-words line-clamp-2 mt-0.5" title={project.description || undefined}>{project.description || 'No description'}</p>
        </Link>
        <SettingsButton project={project} open={open} onClick={() => setOpen(o => !o)} />
      </div>
      <div className="px-4 pb-4 grid grid-cols-3 gap-2 text-center">
        {[['Tests', tests ?? '–'], ['Pass rate', stats?.passRate7 != null ? `${stats.passRate7}%` : '–'], ['Last run failed', stats ? stats.failing.length : '–']].map(([l, v]) => (
          <div key={l as string} className="rounded-lg bg-raised/60 py-2" title={l === 'Pass rate' ? PASS_RATE_RULE : undefined}>
            <div className={cx('text-base font-semibold tabular-nums', l === 'Last run failed' && stats?.failing.length ? 'text-danger-fg' : 'text-ink')}>{v}</div>
            <div className="text-[11px] text-muted">{l}</div>
          </div>
        ))}
      </div>
      <div className="mt-auto px-4 py-3 border-t border-line flex items-center justify-between gap-3">
        <LatestRun stats={stats} />
        {stats && <RunStrip runs={stats.runs} slots={12} />}
      </div>
      <div className="px-4 pb-3 flex items-center gap-3 text-xs">
        <Link to={`/projects/${project.id}/tests`} className="font-medium text-brand-700 hover:underline">Tests</Link>
        <Link to={`/projects/${project.id}/runs`} className="font-medium text-brand-700 hover:underline">Runs</Link>
        {figmaConnected(project) ? <span className="ml-auto inline-flex items-center gap-1 text-subtle"><Figma className="w-3 h-3" /> Figma token saved</span>
          : <button onClick={() => setOpen(true)} className="ml-auto inline-flex items-center gap-1 text-subtle hover:text-brand-700"><Figma className="w-3 h-3" /> Add a Figma token</button>}
      </div>
      {open && <div className="px-4 pb-4 pt-3 border-t border-line bg-raised/30 rounded-b-xl qa-fade-up"><ProjectSettings project={project} onDeleted={onDeleted} /></div>}
    </div>
  );
}
