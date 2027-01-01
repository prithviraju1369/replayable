import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { desktop } from '../lib/desktop';
import { DESKTOP_DOWNLOAD_URL, SCHEDULES_WHERE } from '../lib/links';
import { ThisMachine } from '../components/ThisMachine';
import { CLI_BROWSER, CLI_COMMAND, CLI_INSTALL, onlyOnServer, serverOption } from '../lib/commandLine';
import { screenshotKeeping } from '../lib/screenshots';
import { DateTime } from '../ui/format';
import { usePageTitle, Page } from '../ui';
import { BROWSER_ENGINES, DEFAULT_BROWSER, engineName } from '../lib/browserNames';

// "Where tests run" (route /workers): the computers registered to run this workspace's
// tests. Inside the desktop app the page is about this computer; in a browser it is about
// getting one connected.
interface Worker {
  id: string; kind: string; name: string; hostname: string | null; version: string | null;
  capabilities: Record<string, unknown>; last_seen_at: string; online: boolean; active_jobs: number;
  /** Whose computer it is (the person signed in to its desktop app); nobody's for a command-line runner. */
  user_id?: string | null; owner_name?: string | null; mine?: boolean;
  /** It also takes the runs of teammates. */
  shared?: boolean;
  /** Its screenshots never leave it; otherwise they are kept online. */
  keep_screenshots_local?: boolean;
}

// What a person reads; the technical word for all of them is "runner".
const KIND_LABEL: Record<string, string> = { desktop: 'Desktop app', local: 'Command line', ci: 'Build system (CI)', hosted: 'The server’s own runner' };
// The browsers a computer says it can run tests in. One that says nothing (a desktop app
// before 1.1.7, an older command-line runner) has Chrome only.
function browsersOf(w: Worker): string {
  const engines = Array.isArray(w.capabilities?.engines) ? (w.capabilities.engines as unknown[]).map(String) : null;
  if (w.kind === 'hosted') return BROWSER_ENGINES.map(engineName).join(', ');
  if (!engines) return DEFAULT_BROWSER;
  return engines.map(engineName).join(', ') || '—';
}
export function Workers() {
  usePageTitle('Where tests run');
  const { org, canManage } = useAuth();
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCli, setShowCli] = useState(false);
  const inDesktop = !!desktop();

  async function load() {
    try { const r = await apiFetch<{ workers: Worker[] }>('/workers'); setWorkers(r.workers); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);
  // "Also runs teammates' tests": its own person, an owner or an admin may change it.
  async function setShared(w: Worker, shared: boolean) {
    setWorkers(list => list.map(x => (x.id === w.id ? { ...x, shared } : x)));
    try { await apiFetch(`/workers/${w.id}`, { method: 'PUT', body: JSON.stringify({ shared }) }); }
    catch (e: any) { toast.error(e.message || 'Could not change that'); load(); }
  }
  // "Keep screenshots only on this computer": the same people may change it.
  async function setKeepLocal(w: Worker, keepScreenshotsLocal: boolean) {
    setWorkers(list => list.map(x => (x.id === w.id ? { ...x, keep_screenshots_local: keepScreenshotsLocal } : x)));
    try { await apiFetch(`/workers/${w.id}`, { method: 'PUT', body: JSON.stringify({ keepScreenshotsLocal }) }); }
    catch (e: any) { toast.error(e.message || 'Could not change that'); load(); }
  }

  const server = serverOption(window.location.origin);

  return (
    <Page width="narrow" className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-ink">Where tests run</h1>
        <p className="text-sm text-muted [overflow-wrap:anywhere]">Replayable picks where each test runs: your own computer first when it is on, then a teammate's computer that is free, then the server’s own runner. This page shows the computers connected to {org?.name}.</p>
      </div>

      {inDesktop && <ThisMachine computers={workers} onKeepLocal={setKeepLocal} />}

      {!inDesktop && <div className="bg-raised border border-line rounded p-4 text-sm space-y-3">
        <div className="font-medium text-ink">Run tests on your own computer</div>
        <p className="text-muted">The desktop app is a small program on your computer that runs your tests. Install it and sign in: it runs tests in the background and shows this dashboard.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer" className="inline-block px-3 py-1.5 rounded text-sm font-medium bg-brand-600 text-white hover:bg-brand-hover">Get the desktop app</a>
          {/* replayable://open only brings the installed app to the front (desktop/src/navigation.js). */}
          <span className="text-muted">Already installed? <a href="replayable://open" className="font-medium text-brand-700 hover:underline">Open the desktop app</a></span>
        </div>
        <p className="text-muted" data-testid="schedules-where">{SCHEDULES_WHERE}</p>
        <button className="text-xs text-muted hover:text-ink" onClick={() => setShowCli(v => !v)}>{showCli ? 'Hide the command line option' : 'Advanced: run tests from the command line (for developers)'}</button>
        {showCli && (
          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-muted">For a server, a build pipeline or a computer without the desktop app, the command-line runner runs the same tests. It needs Node.js 20 or later.</p>
            <ol className="list-decimal ml-5 space-y-1 text-muted">
              <li>Build it once from the Replayable repository: <code>npm install</code>, then <code>npm run build:runner</code>. It is one file, in <code>dist/npm</code>.</li>
              <li>Copy that file to the computer that will run the tests and install it there. It is not on npm, so install it from the file, never by its name alone.</li>
              <li>Create a key for that computer under Settings → API keys (choose <strong>Computer key (runs tests on a computer)</strong> in the list there). It is shown once.</li>
              <li>Start the runner with the key:</li>
            </ol>
            <pre className="bg-card border border-line rounded px-3 py-2 text-xs overflow-x-auto" data-testid="cli-worker">{`${CLI_INSTALL}\n${CLI_BROWSER}\n${CLI_COMMAND} worker ${server} --worker-key qa_worker_…`}</pre>
            <p className="text-xs text-muted">It stays running and takes your workspace's runs. Its screenshots are kept online.</p>
            <p className="text-muted">In a build pipeline (Jenkins, GitHub Actions, GitLab, Harness), keep the file in your repository and run the tests on the pipeline's own machine with a pipeline key (<strong>Pipeline key</strong> under Settings → API keys) in <code>QA_CI_KEY</code>:</p>
            <pre className="bg-card border border-line rounded px-3 py-2 text-xs overflow-x-auto" data-testid="cli-pipeline">{`${CLI_INSTALL}\n${CLI_BROWSER}\n${CLI_COMMAND} run-batch --here ${server} --tag smoke --env Staging --junit results.xml`}</pre>
            <p className="text-xs text-muted">The tests run there two at a time (<code>--parallel</code> changes that), never on another computer, and the step fails when a test fails. <code>{CLI_COMMAND} --help</code> lists everything.{onlyOnServer(window.location.origin) && ' The address above is this computer’s own: for another machine, put the address under which it reaches this server.'}</p>
          </div>
        )}
      </div>}

      <div className="space-y-2">
        <div className="text-sm font-medium text-ink">Connected computers</div>
        {loading ? <div className="text-sm text-subtle">Loading…</div> : workers.length === 0 ? (
          <p className="text-sm text-muted [overflow-wrap:anywhere]">No computer is connected to {org?.name} yet. Once you sign in to the desktop app on a computer, or start the command-line runner there, it appears here.</p>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm border border-line rounded">
            <thead className="bg-raised text-muted text-xs uppercase">
              <tr><th className="text-left px-3 py-2">Status</th><th className="text-left px-3 py-2">Name</th><th className="text-left px-3 py-2">Whose</th><th className="text-left px-3 py-2">Teammates' runs</th><th className="text-left px-3 py-2">Runs through</th><th className="text-left px-3 py-2">Computer</th><th className="text-left px-3 py-2">Browsers</th><th className="text-left px-3 py-2">Screenshots</th><th className="text-left px-3 py-2">Running now</th><th className="text-left px-3 py-2">Last seen</th></tr>
            </thead>
            <tbody>
              {workers.map(w => (
                <tr key={w.id} className="border-t">
                  <td className="px-3 py-2"><span className={`inline-block w-2 h-2 rounded-full mr-2 ${w.online ? 'bg-success-solid' : 'bg-line-strong'}`} />{w.online ? 'Online' : 'Offline'}</td>
                  <td className="px-3 py-2 [overflow-wrap:anywhere]">{w.name}</td>
                  <td className="px-3 py-2 text-muted [overflow-wrap:anywhere]">{w.mine ? 'Yours' : w.owner_name || 'Everyone'}</td>
                  <td className="px-3 py-2">
                    {!w.user_id ? <span className="text-muted" title="Nobody in particular is signed in on it, so it takes everyone's runs">Takes them</span>
                      : (
                      <label className="inline-flex items-center gap-2 text-muted" title={w.mine || canManage ? undefined : 'Its own person, an owner or an admin can change this'}>
                        <input type="checkbox" checked={w.shared !== false} disabled={!(w.mine || canManage)} onChange={e => setShared(w, e.target.checked)} aria-label={`${w.name} also runs teammates' tests`} />
                        {w.shared !== false ? 'Takes them' : 'Own runs only'}
                      </label>
                    )}
                    {/* A teammate's run is of use only when its screenshots reach that teammate. */}
                    {w.user_id && w.shared !== false && !(w.capabilities?.jobEvidence === true || w.capabilities?.evidence === 'cloud') && (
                      <div className="text-xs text-warning-fg mt-0.5" data-testid="needs-update" title="Needs desktop app version 1.1.21 or later">Update its desktop app: this version cannot send a teammate's screenshots</div>
                    )}
                  </td>
                  <td className="px-3 py-2">{KIND_LABEL[w.kind] || w.kind}</td>
                  <td className="px-3 py-2 text-muted [overflow-wrap:anywhere]">{w.hostname || '—'}</td>
                  <td className="px-3 py-2 text-muted">{browsersOf(w)}</td>
                  <td className="px-3 py-2 text-muted">{(() => {
                    const k = screenshotKeeping(w);
                    const may = w.mine || canManage;
                    return k.canSwitch ? (
                      <label className="inline-flex items-center gap-2" title={may ? k.hint || undefined : 'Its own person, an owner or an admin can change this'} data-testid="keep-screenshots">
                        <input type="checkbox" checked={!k.local} disabled={!may} onChange={e => setKeepLocal(w, !e.target.checked)} aria-label={`Keep the screenshots of ${w.name} online`} />
                        {k.label}
                      </label>
                    ) : <span title={k.hint || undefined}>{k.label}</span>;
                  })()}</td>
                  <td className="px-3 py-2">{w.active_jobs === 0 ? 'Idle' : `${w.active_jobs} ${w.active_jobs === 1 ? 'test' : 'tests'}`}</td>
                  <td className="px-3 py-2 text-muted"><DateTime value={w.last_seen_at} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
        <p className="text-xs text-subtle">A computer counts as online while its desktop app is open. This list refreshes on its own. <span title="Needs desktop app version 1.1.21 or later. Technical word for a computer that runs tests: runner." className="underline decoration-dotted cursor-help">A computer is yours when you are signed in to the desktop app on it.</span> A run on a teammate's computer uploads its screenshots so that the person who started it can see them.</p>
      </div>
    </Page>
  );
}
