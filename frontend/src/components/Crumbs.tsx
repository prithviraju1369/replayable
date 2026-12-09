// Where this page is, as links back: Project › Tests › the test › this run. Also tells the
// sidebar which project is open, so it stays highlighted on a test, a run and a report.
import { Fragment, useEffect } from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';

export interface Crumb { label: string; to?: string }
export function Crumbs({ items, projectId }: { items: Crumb[]; projectId?: string | null }) {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('qa:project', { detail: projectId || null }));
    return () => { window.dispatchEvent(new CustomEvent('qa:project', { detail: null })); };
  }, [projectId]);
  return (
    <nav className="mb-3 flex flex-wrap items-center gap-1.5 text-sm min-w-0 no-print" aria-label="Breadcrumb">
      {items.map((c, i) => (
        <Fragment key={i}>
          {i > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 text-subtle" aria-hidden />}
          {c.to ? <Link to={c.to} className="text-brand-600 hover:underline truncate max-w-[18rem]">{c.label}</Link> : <span className="text-muted truncate max-w-[18rem]" aria-current="page">{c.label}</span>}
        </Fragment>
      ))}
    </nav>
  );
}
export function crumbsOf({ projectId, projectName, sessionId, testTitle, runId, here }: { projectId?: string | null; projectName?: string | null; sessionId?: string | null; testTitle?: string | null; runId?: string | null; here?: string }): Crumb[] {
  const items: Crumb[] = [{ label: 'Projects', to: '/projects' }];
  if (projectId) items.push({ label: projectName || 'Project', to: `/projects/${projectId}/tests` });
  if (sessionId) items.push({ label: testTitle || 'Test', ...(here || runId ? { to: `/tests/${sessionId}` } : {}) });
  if (runId) items.push({ label: 'Run', to: `/runs/${runId}/results` });
  if (here) items.push({ label: here });
  return items;
}
