import { Picker } from '../ui/Picker';
import { screenshotKeeping } from '../lib/screenshots';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch, listSavedBatches, runSavedBatch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { desktop, useDesktopStatus, scheduleLabel, type DesktopSchedule } from '../lib/desktop';
import { DateTime } from '../ui/format';
import { useConfirm } from '../ui/confirm';
import { Select, Button, Badge } from '../ui';
import { ScheduleJiraBugs } from './ScheduleJiraBugs';
import { DESKTOP_DOWNLOAD_URL } from '../lib/links';
import { tabName } from './RunPlans';
import { jiraScheduleAsks, useJira, type JiraScheduleAsk } from '../lib/jira';
import { BROWSER_NAMES, ENGINE_SMALL_PRINT } from '../lib/browserNames';

const atLeast = (v: string, min: string) => {
  const a = String(v || '').split('.').map(Number), b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
  return true;
};

// Shown on the "Where tests run" page (route /workers) only inside the desktop app: whether
// this computer is ready to run tests, what it is running, the schedules kept on it, and its
// settings. How the app runs tests (its background process, the key it uses) is plumbing the
// app handles itself.
const EVERY: [number, string][] = [[15, 'Every 15 minutes'], [30, 'Every 30 minutes'], [60, 'Every hour'], [360, 'Every 6 hours'], [1440, 'Every 24 hours']];
const DAILY = 'daily';
const btn = 'px-3 py-1.5 rounded text-sm font-medium';
const primary = `${btn} bg-brand-600 text-white hover:bg-brand-hover disabled:opacity-50`;
const subtle = `${btn} border border-line-strong text-ink hover:bg-raised disabled:opacity-50`;

/** `computers`: the organization's computers as the page lists them; `onKeepLocal` changes one's "keep screenshots only on this computer". */
export function ThisMachine({ computers = [], onKeepLocal }: { computers?: { id: string; name: string; kind: string; mine?: boolean; user_id?: string | null; capabilities?: Record<string, unknown>; keep_screenshots_local?: boolean }[]; onKeepLocal?: (w: any, keep: boolean) => void }) {
  const d = desktop();
  const s = useDesktopStatus();
  // This computer as the platform knows it. Where its screenshots are kept is decided
  // there (backend lib/evidence.js): online by default, unless this
  // computer is set to keep them. The app's own older setting ("upload them") is put back
  // to its default once, so that the platform's rule is the only one.
  const here = s ? computers.find(c => c.kind === 'desktop' && c.name.toLowerCase() === String(s.hostname || '').toLowerCase() && (c.mine || !c.user_id)) || null : null;
  const keeping = here ? screenshotKeeping(here) : null;
  useEffect(() => { if (d && keeping?.canSwitch && s?.worker.evidence === 'cloud') d.updateSettings({ evidence: 'device' }); }, [keeping?.canSwitch, s?.worker.evidence]); // eslint-disable-line react-hooks/exhaustive-deps
  const { canManage } = useAuth();
  const jiraConnected = !!useJira()?.you?.connected;
  const [bugAsks, setBugAsks] = useState<Map<string, JiraScheduleAsk>>(new Map());
  useEffect(() => { if (jiraConnected) jiraScheduleAsks().then(list => setBugAsks(new Map(list.map(a => [a.sessionId, a])))).catch(() => {}); }, [jiraConnected]);
  const setBugAsk = (sessionId: string, a: JiraScheduleAsk | null) => setBugAsks(m => { const n = new Map(m); if (a) n.set(sessionId, a); else n.delete(sessionId); return n; });
  const confirm = useConfirm();
  const [advanced, setAdvanced] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState<{ id: string; title: string; project: string }[]>([]);
  const [pickSession, setPickSession] = useState('');
  // Batch plans can be scheduled from app 1.1.43 (an older app would start them as a test). A plan with a tab
  // per environment is offered once for each: a tab is started by its own id, in its environment.
  const [savedBatches, setSavedBatches] = useState<{ id: string; name: string }[]>([]);
  const [pickEvery, setPickEvery] = useState<string>(DAILY);
  const [pickTime, setPickTime] = useState('09:00');
  const [proxy, setProxy] = useState('');

  useEffect(() => { if (s) setProxy(s.worker.proxyUrl || ''); }, [s?.worker.proxyUrl]);

  useEffect(() => {
    if (!d) return;
    (async () => {
      try {
        const { projects } = await apiFetch<{ projects: { id: string; name: string }[] }>('/projects');
        // Every project's tests at once (one after the other was slow with many projects).
        const lists = await Promise.all(projects.map(p => apiFetch<{ sessions: { id: string; title: string; status: string }[] }>(`/sessions?projectId=${p.id}`).then(r => ({ p, r })).catch(() => null)));
        const all: { id: string; title: string; project: string }[] = [];
        for (const l of lists) if (l) for (const x of l.r.sessions) if (x.status === 'completed') all.push({ id: x.id, title: x.title, project: l.p.name });
        setSessions(all);
        listSavedBatches().then(r => setSavedBatches(r.savedBatches.flatMap(b => (b.tabs.length > 1 ? b.tabs.map(t => ({ id: t.id, name: `${b.name} · ${tabName(t)}` })) : [{ id: b.id, name: b.name }])))).catch(() => {});
        if (!pickSession && all[0]) setPickSession(all[0].id);
      } catch { /* the schedules form just stays empty */ }
    })();
  }, []);

  if (!d || !s) return null;
  const w = s.worker;
  const ready = w.state === 'running';
  const starting = w.state === 'starting';
  const atLogin = s.startAtLogin;
  // Desktop app versions before these settings existed do not report them: nothing is offered there.
  const canShowBrowser = typeof w.showBrowser === 'boolean';
  const canNotify = typeof w.runNotices === 'boolean';   // desktop app 1.1.22 and later
  const canDaily = canShowBrowser;   // time-of-day schedules arrived in the same version
  const canSavedBatches = !!s && atLeast(s.version, '1.1.43');

  async function toggle() {
    setBusy(true);
    try { const r = ready ? await d!.stopWorker() : await d!.startWorker(); if (!r.ok) toast.error(r.error || 'Could not change'); }
    finally { setBusy(false); }
  }

  async function setStartAtLogin(on: boolean) {
    const r = await d!.setStartAtLogin?.(on);
    if (!r?.ok) toast.error(r?.error || 'Could not change that setting');
    return !!r?.ok;
  }

  async function addSchedule() {
    const batch = pickSession.startsWith('batch:') ? savedBatches.find(b => `batch:${b.id}` === pickSession) : null;
    const x = batch ? { id: batch.id, title: batch.name, project: 'Batch plan' } : sessions.find(v => v.id === pickSession); if (!x) return;
    const daily = canDaily && pickEvery === DAILY;
    if (daily && !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickTime)) { toast.error('Choose a time of day'); return; }
    const first = s!.schedules.length === 0;
    const schedule: DesktopSchedule = { id: String(Date.now()), sessionId: x.id, ...(batch ? { kind: 'saved-batch' as const } : {}), title: `${x.project} / ${x.title}`, everyMinutes: daily ? 1440 : Number(pickEvery) || 60, ...(daily ? { atTime: pickTime } : {}), createdAt: new Date().toISOString(), enabled: true };
    const r = await d!.setSchedules([...s!.schedules, schedule]);
    if (!r.ok) { toast.error(r.error || 'Could not save'); return; }
    // Schedules stop when the app is not running: with the first one, offer to start it with the computer.
    if (first && atLogin?.supported && !atLogin.enabled) {
      const yes = await confirm({ title: 'Start Replayable when you sign in to this computer?', message: 'Scheduled tests only run while Replayable is open. Starting it with the computer keeps them running after a restart. You can change this any time on this page.', confirmLabel: 'Turn on', cancelLabel: 'Not now' });
      if (yes && await setStartAtLogin(true)) toast.success('Replayable will start when you sign in to this computer');
    }
  }
  async function removeSchedule(id: string) {
    const r = await d!.setSchedules(s!.schedules.filter(x => x.id !== id)); if (!r.ok) toast.error(r.error || 'Could not save');
  }
  async function runNow(sessionId: string, kind?: string) {
    if (kind === 'saved-batch') {
      try { await runSavedBatch(sessionId); toast.success('The batch plan has started'); } catch (err: any) { toast.error(err.message || 'Could not start'); }
      return;
    }
    const r = await d!.runNow(sessionId); if (!r.ok) toast.error(r.error || 'Could not start'); else toast.success('Run queued for this computer');
  }

  async function installBrowser(id: string) {
    const r = await d!.installBrowser?.(id); if (!r?.ok) toast.error(r?.error || 'Could not start the download');
  }
  async function cancelBrowser(id: string) {
    const r = await d!.cancelBrowserInstall?.(id); if (!r?.ok) toast.error(r?.error || 'Could not stop the download');
  }
  // Desktop app versions before 1.1.7 report no browsers and cannot install any: nothing is offered there.
  const browsers = d.installBrowser ? (s.browsers || []) : [];

  const running = ready && w.job ? (w.job.title ? `Running ${w.job.title}` : 'Running a test') : null;
  const stateLabel = running || (ready ? 'This computer is ready to run tests' : starting ? 'Getting ready…' : w.state === 'crashed' ? 'Test runs stopped unexpectedly' : w.error ? 'Could not start' : 'Test runs on this computer are paused');
  const dot = running ? 'bg-brand-600' : ready ? 'bg-success-solid' : starting ? 'bg-warning-solid' : w.state === 'crashed' ? 'bg-danger-solid' : 'bg-line-strong';
  const mac = s.platform === 'darwin';

  return (
    <section className="border border-line rounded p-4 space-y-3">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="text-xs uppercase text-subtle">This computer · {s.hostname} · version {s.version}</div>
          <div className="flex items-center gap-2 mt-1 text-ink font-medium"><span className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${dot}`} /><span className="break-words min-w-0">{stateLabel}</span></div>
          <p className="text-xs text-muted mt-1">Your runs and the scheduled runs below happen here, in the background, while the app is open.</p>
        </div>
        <button className={ready ? subtle : primary} disabled={busy || starting} onClick={toggle}>{ready ? 'Pause' : 'Resume'}</button>
      </div>

      {s.update?.available && (
        <div className="text-sm text-info-fg bg-info-bg border border-info-border rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <span>Version {s.update.available} is available. You have {s.version}. Download it and install it over this one; your sign-in and schedules are kept.</span>
          <button className={subtle} onClick={() => d!.openExternal(s.update!.downloadUrl || DESKTOP_DOWNLOAD_URL)}>Download</button>
        </div>
      )}
      {s.update?.ready && (
        <p className="text-xs text-muted">Version {s.update.ready} is ready. It installs when you quit Replayable, or choose "Restart to update" from the {mac ? 'menu bar' : 'tray'} icon.</p>
      )}
      {s.session?.needsSignIn && (
        <div className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <span>{s.session.message || 'Your sign-in on this computer has expired.'} Scheduled runs are not starting until you sign in again.</span>
          <button className={subtle} onClick={() => d!.signInWithBrowser()}>Sign in again</button>
        </div>
      )}
      {!w.hasKey && w.keyError && (
        <div className="text-sm text-warning-fg bg-warning-bg border border-warning-border rounded px-3 py-2">{w.keyError}</div>
      )}
      {w.error && (
        <div className="text-sm text-danger-fg bg-danger-bg border border-danger-border rounded px-3 py-2">{w.error} Use Resume to try again; the log under Advanced has details.</div>
      )}
      {starting && !w.browsersReady && (
        <p className="text-xs text-muted">Downloading the test browser (about 150 MB, once). {w.log.length ? <span className="font-mono">{w.log[w.log.length - 1]}</span> : null}</p>
      )}
      {!w.browsersReady && !ready && !starting && (
        <p className="text-xs text-subtle">The first start downloads the test browser once. It takes about a minute.</p>
      )}

      <div className="space-y-2">
        <div className="text-sm font-medium text-ink">Scheduled runs on this computer</div>
        <p className="text-xs text-muted">Repeat a recorded test every day at a time you choose, or every so often. Scheduled runs only start while this app is open{atLogin?.supported && !atLogin.enabled ? ' (see "Start Replayable when I sign in" below)' : ''}; results appear under the project's Runs.</p>
        {sessions.length === 0 ? (
          <p className="text-xs text-muted">Record a test first; completed tests can be scheduled here.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Run</span>
            <Picker value={pickSession} onChange={setPickSession} className="!w-72 max-w-full" label="Test to schedule" searchPlaceholder="Find a test, project or plan" recentKey="schedule" testId="schedule-test"
              items={[...(savedBatches.length > 0 && canSavedBatches ? savedBatches.map(b => ({ value: `batch:${b.id}`, label: b.name, group: 'Batch plans' })) : []),
                ...sessions.map(x => ({ value: x.id, label: x.title, group: x.project }))]} />
            <Select value={canDaily ? pickEvery : (pickEvery === DAILY ? '60' : pickEvery)} onChange={e => setPickEvery(e.target.value)} aria-label="How often">
              {canDaily && <option value={DAILY}>Every day at</option>}
              {EVERY.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
            </Select>
            {canDaily && pickEvery === DAILY && (
              <input type="time" value={pickTime} onChange={e => setPickTime(e.target.value)} aria-label="Time of day, on this computer's clock" className="border border-line-strong rounded px-2 py-1 bg-card text-ink" />
            )}
            <button className={subtle} onClick={addSchedule}>Add</button>
          </div>
        )}
        {s.schedulesElsewhere?.map(w => (
          <p key={w.orgId} className="text-xs text-muted" data-testid="schedules-elsewhere">{w.count === 1 ? '1 scheduled run' : `${w.count} scheduled runs`} of {w.name ? <span className="text-ink">{w.name}</span> : 'another workspace'} {w.count === 1 ? 'waits' : 'wait'}: this computer runs the schedules of the workspace it is signed in to. Switch back to it to start {w.count === 1 ? 'it' : 'them'} again.</p>
        ))}
        {s.schedules.length > 0 && (
          <div className="overflow-x-auto">
          <table className="w-full text-sm border border-line rounded">
            <thead className="bg-raised text-muted text-xs uppercase"><tr><th className="text-left px-3 py-2">Test</th><th className="text-left px-3 py-2">How often</th><th className="text-left px-3 py-2">Next run</th><th className="text-left px-3 py-2">Last run</th><th className="px-3 py-2" /></tr></thead>
            <tbody>
              {s.schedules.map(x => (
                <tr key={x.id} className="border-t">
                  <td className="px-3 py-2">{x.title}{x.kind !== 'saved-batch' && <ScheduleJiraBugs sessionId={x.sessionId} ask={bugAsks.get(x.sessionId) || null} onChange={a => setBugAsk(x.sessionId, a)} />}</td>
                  <td className="px-3 py-2 text-muted">{scheduleLabel(x)}</td>
                  <td className="px-3 py-2 text-muted">
                    {s.session?.needsSignIn ? 'Not until you sign in again'
                      : !ready ? 'Not while paused'
                      : !x.nextRunAt ? '—'
                      : new Date(x.nextRunAt).getTime() <= Date.now() + 45_000 ? 'In a moment'
                      : <DateTime value={x.nextRunAt} />}
                  </td>
                  <td className="px-3 py-2 text-muted">
                    <DateTime value={x.lastRunAt} />
                    {x.lastOutcome && x.lastOutcome.state !== 'queued' && x.lastOutcome.message && (
                      <div className={`text-xs mt-0.5 ${x.lastOutcome.state === 'failed' ? 'text-danger-fg' : 'text-warning-fg'}`}>{x.lastOutcome.state === 'skipped' && !/^Skipped/i.test(x.lastOutcome.message) ? 'Skipped: ' : ''}{x.lastOutcome.message}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button className="text-brand-600 hover:underline mr-3" onClick={() => runNow(x.sessionId, x.kind)}>Run now</button>
                    <button className="text-danger-fg hover:underline" onClick={() => removeSchedule(x.id)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {browsers.length > 0 && (
        <div className="space-y-2 border-t border-line pt-3">
          <div className="text-sm font-medium text-ink">Browsers on this computer</div>
          <p className="text-xs text-muted">Tests run in Chrome. Firefox and Safari are downloaded only when you install them here, or when a run you start for this computer needs one; each takes a few hundred MB. They are the same builds our cloud uses.</p>
          <p className="text-[11px] text-subtle">{ENGINE_SMALL_PRINT}</p>
          <ul className="divide-y divide-line border border-line rounded">
            {browsers.map(b => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span className="text-ink min-w-0 flex-1 break-words">{BROWSER_NAMES[b.id] || b.label}</span>
                {b.installing ? (
                  <>
                    <span className="text-xs text-muted" role="status">
                      {b.installing.forRun ? 'Downloading for a test run' : 'Downloading'}
                      {b.installing.percent != null ? `: ${b.installing.percent}%` : '…'}
                      {b.installing.total ? ` of ${b.installing.total}` : ''}
                    </span>
                    <progress className="w-24" max={100} value={b.installing.percent ?? undefined} aria-label={`Download of ${BROWSER_NAMES[b.id] || b.label}`} />
                    {!b.installing.forRun && <Button size="sm" variant="secondary" onClick={() => cancelBrowser(b.id)}>Cancel</Button>}
                  </>
                ) : b.installed ? (
                  <Badge tone="success">Installed</Badge>
                ) : b.installed === null ? (
                  <span className="text-xs text-subtle">Checking…</span>
                ) : b.id === 'chromium' ? (
                  <span className="text-xs text-muted">Downloaded when this computer gets ready to run tests</span>
                ) : (
                  <>
                    <span className="text-xs text-muted">Not installed</span>
                    <Button size="sm" variant="secondary" onClick={() => installBrowser(b.id)}>Install</Button>
                  </>
                )}
                {b.error && <span className="basis-full text-xs text-danger-fg">The download did not finish: {b.error}. Check the connection and choose Install again.</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(atLogin?.supported || canShowBrowser || canNotify) && (
        <div className="space-y-2 text-sm border-t border-line pt-3">
          {atLogin?.supported && (
            <label className="flex items-start gap-2">
              <input type="checkbox" role="switch" className="mt-1" checked={atLogin.enabled} onChange={e => setStartAtLogin(e.target.checked)} />
              <span>Start Replayable when I sign in to this computer <span className="block text-xs text-muted">Scheduled tests only run while Replayable is open. It starts quietly in the {mac ? 'menu bar' : 'tray'}.</span></span>
            </label>
          )}
          {canShowBrowser && (
            <label className="flex items-start gap-2">
              <input type="checkbox" role="switch" className="mt-1" checked={!!w.showBrowser} onChange={async e => { const r = await d.updateSettings({ showBrowser: e.target.checked }); if (!r.ok) toast.error(r.error || 'Could not change that setting'); }} />
              <span>Show the browser while tests run <span className="block text-xs text-muted">A browser window opens on this computer for each test, so you can watch it. Off, tests run out of sight. Changing this restarts a test that is running now.</span></span>
            </label>
          )}
          {canNotify && (
            <label className="flex items-start gap-2">
              <input type="checkbox" role="switch" className="mt-1" checked={w.runNotices !== false} data-testid="run-notices" onChange={async e => { const r = await d.updateSettings({ runNotices: e.target.checked }); if (!r.ok) toast.error(r.error || 'Could not change that setting'); }} />
              <span>Tell me when a test starts and ends <span className="block text-xs text-muted">A notification on this computer for a test you started, wherever it runs, and for any test that runs on a computer of yours, with how it went. If you are signed in on several computers, each of them shows it. A batch gets one at its start and one at its end.</span></span>
            </label>
          )}
        </div>
      )}

      <button className="text-xs text-muted hover:text-ink" onClick={() => setAdvanced(v => !v)}>{advanced ? 'Hide advanced' : 'Advanced'}</button>
      {advanced && (
        <div className="space-y-3 text-sm border-t border-line pt-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={w.autoStart} onChange={e => d.updateSettings({ autoStartWorker: e.target.checked })} />
            Be ready to run tests whenever the app is open
          </label>
          {keeping?.canSwitch && here && onKeepLocal ? (
            <label className="flex items-center gap-2" data-testid="keep-screenshots-here">
              <input type="checkbox" checked={keeping.local} onChange={e => onKeepLocal(here, e.target.checked)} />
              Keep screenshots only on this computer <span className="text-xs text-muted">(otherwise they are kept online, so they show everywhere, while there is storage left)</span>
            </label>
          ) : (
            // Not known to the platform yet (its test engine has not connected), or an app that cannot upload per run.
            <p className="text-xs text-muted">{keeping ? `${keeping.label}. ${keeping.hint || ''}` : 'Screenshots are kept online, so they show everywhere. Once this computer has connected you can choose to keep them only here.'}</p>
          )}
          <label className="block">
            <span className="text-muted">Proxy for test runs <span className="text-xs">(optional, e.g. a US endpoint when a site serves regions differently)</span></span>
            <div className="flex gap-2 mt-1">
              <input value={proxy} onChange={e => setProxy(e.target.value)} placeholder="http://user:password@proxy.example.com:8080" className="flex-1 border border-line-strong rounded px-2 py-1 bg-card" />
              <button className={subtle} onClick={() => d.updateSettings({ proxyUrl: proxy.trim() || null })}>Save</button>
            </div>
          </label>
          <button className="text-xs text-muted hover:text-ink" onClick={() => setShowLog(v => !v)}>{showLog ? 'Hide log' : 'Show log'}</button>
          {showLog && <pre className="bg-inverse text-neutral-200 text-xs rounded p-2 max-h-48 overflow-auto">{(w.log || []).join('\n') || 'Nothing yet.'}</pre>}
          {!canManage && <p className="text-xs text-muted">Members can run tests here once an owner or admin has signed in on this computer.</p>}
          <p className="text-xs text-subtle">Connected to {s.apiUrl}</p>
        </div>
      )}
    </section>
  );
}
