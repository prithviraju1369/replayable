import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { CircleAlert, Globe, Laptop, Server, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { desktop, useDesktopStatus } from '../lib/desktop';
import { detectExtension } from '../lib/extensionBridge';
import { describeRoute } from '../lib/runRoute';
import type { RouteAction } from '../lib/runRoute';
import { onPhone } from '../lib/useRecorderStatus';
import { useRunRoute } from '../lib/useRunRoute';
import { DESKTOP_DOWNLOAD_URL, EXTENSION_INSTALL_URL } from '../lib/links';
import { RunPlace } from './RunPlace';

// Pages where the notice has no business: the person is setting things up or reading, not running tests.
const QUIET_PAGES = ['/settings', '/guide', '/admin'];
const HIDDEN_KEY = 'qa_nowhere_notice_hidden';
function hiddenFor(orgId: string | undefined) { try { return !!orgId && localStorage.getItem(HIDDEN_KEY) === orgId; } catch { return false; } }

// Said at the top of the pages where tests are worked on, before anybody presses Run: nothing can
// run this workspace's tests right now (no computer of the person's is online, no recorder in
// this browser), and what each way out is, in one line
// each. Gone by itself as soon as something can run; a person can also close it (the test's own
// page still says it when they press Run).
export function NowhereToRunNotice() {
  const { type, viewOnly, org } = useAuth();
  const { pathname } = useLocation();
  const inApp = !!desktop();
  const status = useDesktopStatus();
  const [extension, setExtension] = useState<boolean | null>(inApp ? false : null);
  const [hidden, setHidden] = useState(() => hiddenFor(org?.id));
  useEffect(() => { setHidden(hiddenFor(org?.id)); }, [org?.id]);
  useEffect(() => {
    if (inApp) return;
    let alive = true;
    detectExtension().then(v => { if (alive) setExtension(!!v); }).catch(() => { if (alive) setExtension(false); });
    return () => { alive = false; };
  }, [inApp]);
  const quiet = QUIET_PAGES.some(p => pathname === p || pathname.startsWith(`${p}/`));
  // Not on a phone: none of the ways can be set up there.
  const asks = type === 'user' && !viewOnly && !hidden && !quiet && !onPhone();
  const [showing, setShowing] = useState(false);
  // Nobody needs a place to run tests before there is a test: a new person's first screen is the welcome.
  const [hasTest, setHasTest] = useState(false);
  useEffect(() => {
    if (!asks || hasTest) return;
    let alive = true;
    apiFetch<{ onboarding: { hasSession: boolean } }>('/orgs/current/onboarding').then(r => { if (alive) setHasTest(!!r.onboarding?.hasSession); }).catch(() => {});
    return () => { alive = false; };
  }, [asks, hasTest, pathname]);
  // Read once, and again when the person comes back to the page; every few seconds only
  // while the notice is up, so that it goes when the app comes online.
  const { route } = useRunRoute({}, { enabled: asks && hasTest, pollMs: showing ? 6000 : 0 });
  const waitingForApp = inApp && !status;
  const saying = describeRoute(route, { extension: !!extension, desktopWorker: status ? status.worker : null, general: true });
  const show = asks && hasTest && !!route && extension !== null && !waitingForApp && saying.place === 'none';
  useEffect(() => { setShowing(show); }, [show]);
  if (!show) return null;
  function hide() { try { if (org?.id) localStorage.setItem(HIDDEN_KEY, org.id); } catch { /* private window */ } setHidden(true); }
  // Inside the desktop app the notice is about that computer (getting ready, paused): said as it is.
  if (inApp) return <RunPlace saying={saying} heading={null} className="mb-4 no-print" />;
  return <WaysToRun title={saying.title} actions={saying.actions} runnerOff={route?.reason === 'runner-off'} onHide={hide} />;
}

// The ways tests can run, each with what it is. Only the ways the route offers are listed.
function WaysToRun({ title, actions, runnerOff, onHide }: { title: string; actions: RouteAction[]; runnerOff: boolean; onHide: () => void }) {
  const has = (a: RouteAction) => actions.includes(a);
  // On a phone the ways are one tap away, so the notice does not fill the first screen.
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 768);
  const link = 'font-medium underline underline-offset-2';
  const ways = [
    (has('get-app') || has('open-app')) && (
      <Way key="computer" icon={<Laptop />} name="Your own computer">
        The Replayable app runs tests on this computer, and can do so at set times.{' '}
        {has('get-app') && <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={link}>Get the app</a>}{has('get-app') && has('open-app') && ' · '}
        {has('open-app') && <a href="replayable://open" className={link}>{has('get-app') ? 'I have it: open the app' : 'Open the app'}</a>}
      </Way>
    ),
    has('get-extension') && (
      <Way key="browser" icon={<Globe />} name="This browser">
        The Replayable Recorder replays a test in a tab while you watch.{' '}
        <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noreferrer" className={link}>Get the recorder</a>
      </Way>
    ),
    runnerOff && (
      <Way key="server" icon={<Server />} name="The server’s own runner">
        It is not running. The person who runs this server can start it: <code>docker compose up -d runner</code>
      </Way>
    ),
    has('where-tests-run') && (
      <Way key="where" icon={<Laptop />} name="Your computers">
        <Link to="/workers" className={link}>Where tests run</Link>
      </Way>
    ),
  ].filter(Boolean);
  return (
    <div className="mb-4 no-print rounded-lg border border-warning-border bg-warning-bg text-warning-fg px-4 py-3" role="status" data-testid="run-place" data-place="none">
      <div className="flex items-start gap-2.5">
        <CircleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{title}</div>
          <p className="text-xs mt-0.5">Nothing can run tests yet. {open ? 'Pick one of these:' : <button type="button" className="font-medium underline underline-offset-2" onClick={() => setOpen(true)} aria-expanded={false}>Show the {ways.length === 1 ? 'way' : `${ways.length} ways`} to run them</button>}</p>
        </div>
        <button type="button" onClick={onHide} aria-label="Hide this notice" title="Hide this notice. A test's own page still says it when you press Run." className="shrink-0 -mr-1 -mt-0.5 grid place-items-center w-7 h-7 rounded-md hover:bg-warning-border/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning-border"><X className="w-4 h-4" aria-hidden /></button>
      </div>
      {open && <ul className="mt-2 grid gap-x-6 gap-y-2 md:grid-cols-3 pl-[26px]">{ways}</ul>}
    </div>
  );
}

function Way({ icon, name, children }: { icon: React.ReactNode; name: string; children: React.ReactNode }) {
  return (
    <li className="text-xs leading-snug min-w-0">
      <div className="font-semibold [&>svg]:inline [&>svg]:w-3.5 [&>svg]:h-3.5 [&>svg]:mr-1.5 [&>svg]:-mt-0.5">{icon}{name}</div>
      <p className="mt-0.5">{children}</p>
    </li>
  );
}
