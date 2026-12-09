// A project's name, changed in place: the pencil next to the title on the project's page, and the
// "Name" line in the project's settings. Two projects may carry one name (the recorder and imports
// find a project by its id), so a name that is taken is a warning to read, not a refusal.
import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { toast } from 'sonner';
import type { Project } from '../types';
import { useApp } from '../context/AppContext';
import { updateProject } from '../lib/api';
import { Button, IconButton, Input } from '../ui';

// A name as it is stored: on one line, without spaces around it.
export const tidyName = (s: string) => s.replace(/\s+/g, ' ').trim();

// Another project of the workspace that already has this name (capitals and spaces do not make it another name).
export function projectWithName(projects: Project[], name: string, exceptId?: string): Project | undefined {
  const want = tidyName(name).toLowerCase();
  if (!want) return undefined;
  return projects.find(p => p.id !== exceptId && tidyName(p.name).toLowerCase() === want);
}

// `exceptId` set: the line sits under a project's OWN name (its settings, its title), so it speaks of
// "another project": "You already have a project called X" under X reads as a warning about itself.
export function SameNameWarning({ name, exceptId, className }: { name: string; exceptId?: string; className?: string }) {
  const { projects } = useApp();
  const twin = projectWithName(projects, name, exceptId);
  if (!twin) return null;
  return (
    <p role="status" className={`text-xs text-warning-fg ${className || ''}`}>
      {exceptId
        ? <>Another project is also called “{twin.name}”. Two projects with one name are hard to tell apart: give this one another name, or leave it if you mean it.</>
        : <>You already have a project called “{twin.name}”. Two projects with one name are hard to tell apart: choose another name, or go on if you mean it.</>}
    </p>
  );
}

export function RenameProjectForm({ project, onDone, autoFocus, compact }: { project: Project; onDone?: () => void; autoFocus?: boolean; compact?: boolean }) {
  const { refreshProjects } = useApp();
  const [name, setName] = useState(project.name);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setName(project.name); }, [project.id, project.name]);
  const tidy = tidyName(name);
  const why = !tidy ? 'A project needs a name.' : tidy.length > 120 ? 'Use 120 characters at most.' : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (why) return;
    if (tidy === project.name) { onDone?.(); return; }
    setSaving(true);
    try {
      await updateProject(project.id, { name: tidy });
      await refreshProjects();
      toast.success(`Renamed to “${tidy}”`);
      onDone?.();
    } catch (err: any) { toast.error(err.message); } finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} aria-label="Rename project" className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={name} onChange={e => setName(e.target.value)} aria-label="Project name" maxLength={160} autoFocus={autoFocus} className={compact ? 'h-8 max-w-xs' : 'max-w-sm'}
          onKeyDown={e => { if (e.key === 'Escape') { setName(project.name); onDone?.(); } }} />
        <Button type="submit" size="sm" variant="secondary" disabled={saving || !!why}>{saving ? 'Saving…' : 'Save name'}</Button>
        {onDone && <Button type="button" size="sm" variant="ghost" onClick={() => { setName(project.name); onDone(); }}>Cancel</Button>}
      </div>
      {why ? <p className="text-xs text-danger-fg" role="alert">{why}</p> : <SameNameWarning name={name} exceptId={project.id} />}
    </form>
  );
}

// The title of the project's page: the name, and a pencil that turns it into the form above.
export function ProjectTitle({ project, fallback, mayEdit }: { project?: Project; fallback: string; mayEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  useEffect(() => { setEditing(false); }, [project?.id]);
  if (project && editing) return <RenameProjectForm project={project} onDone={() => setEditing(false)} autoFocus compact />;
  return (
    <div className="flex items-center gap-1 min-w-0">
      <h1 className="text-xl font-semibold tracking-tight text-ink truncate" title={project?.name}>{project?.name || fallback}</h1>
      {project && mayEdit && <IconButton size="sm" label="Rename project" onClick={() => setEditing(true)}><Pencil /></IconButton>}
    </div>
  );
}
