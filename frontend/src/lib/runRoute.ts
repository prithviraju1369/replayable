// Where a run goes is the platform's choice (backend lib/runRoute.js): the person's own
// computer, another computer of the organization, the cloud, and this browser when none of
// those can. The dashboard no longer asks: it reads the answer (GET /api/run-route, see
// useRunRoute.ts) and says it, with the reason, before the run starts. This file is the
// saying; it imports nothing, so it is tested as it is.

export interface RouteComputer { id: string; name: string; mine: boolean; ownerName: string | null; busy: boolean }

export interface RunRoute {
  /** where a run started now would go; 'none' = nothing of the organization's can take it now */
  place: 'computer' | 'cloud' | 'none';
  reason: string;
  computer: RouteComputer | null;
  /** the computer is running something else and the run waits its turn there */
  waiting: boolean;
  /** why the cloud is not in it: localhost | private-address | asked-local */
  cloud: string | null;
  /** computers that may take this run at all, and how many of those are online */
  registered: number;
  online: number;
  ownOnly: boolean;
  kind: 'any' | 'local' | 'hosted';
  scope: 'loopback' | 'private' | 'public';
  sharing: boolean;
  /** computers of the organization at all, whoever may use them */
  computers: number;
  computersOnline: number;
  mine: number;
  /** Inside the desktop app while that computer is getting ready: the seconds a run started now
   *  waits for it first; `place` is then where the run goes if it is not ready in that time.
   *  0 or missing (an older server): it does not wait. */
  hold?: number;
  /** The only computer online has an app too old for a step of this test: its name. */
  outdated?: string;
}

export type Place = 'computer' | 'cloud' | 'browser' | 'none' | 'unknown';
export type RouteAction = 'open-app' | 'get-app' | 'where-tests-run' | 'get-extension';

export interface RouteSaying {
  place: Place;
  title: string;
  detail: string;
  tone: 'ok' | 'wait' | 'stop';
  canRun: boolean;
  /** what the run request carries: the platform's choice ('auto') or this browser */
  execution: 'auto' | 'browser' | null;
  actions: RouteAction[];
  /** "Run it in this browser instead" can be offered */
  browserOffered: boolean;
}

export interface RouteContext {
  /** the Replayable Recorder extension answered in this browser */
  extension: boolean;
  /** why this person may not run it in their browser (the run carries private values), or null */
  browserRefused?: string | null;
  /** false where one browser window cannot do it: several runs at once, Firefox, WebKit, BrowserStack */
  browserPossible?: boolean;
  /** the person asked for this browser */
  preferBrowser?: boolean;
  /** the dashboard runs inside the desktop app: what that computer's test engine is doing */
  desktopWorker?: { state: string; error: string | null; keyError: string | null } | null;
  /** inside the desktop app: the name of that computer, as its test engine is registered */
  thisComputer?: string | null;
  /** inside the desktop app, just after it opens: its test engine runs and the platform does not see
   *  the computer yet (useComputerConnecting in useRunRoute.ts, a moment only) */
  connecting?: boolean;
  /** the answer could not be read (an older server, no connection): the server decides when the run starts */
  failed?: boolean;
  /** the question is about the organization's tests in general (the notice at the top of the page), not one test */
  general?: boolean;
}

/** The same number as the server's (backend lib/runRoute.js CLOUD_GRACE_SECONDS). */
export const CLOUD_GRACE_SECONDS = 15;

const BROWSER_HOW = 'The Replayable Recorder extension replays it in a new tab of this browser. Leave that tab alone until it finishes.';
const FREE_HERE = 'You can run as many tests there as you like.';
const FREE_THERE = 'You can run as many tests there as you like.';

function whose(c: RouteComputer): string {
  if (c.mine) return `your computer (${c.name})`;
  if (c.ownerName) return `${c.ownerName}'s computer (${c.name})`;
  return c.name;
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sentence = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** The platform sees no computer online, so a run would go to the cloud: may this be the moment in
 *  which the desktop app's own engine is still on its way to the platform? */
export function awaitsThisComputer(route: RunRoute | null, engineState: string | null | undefined): boolean {
  return engineState === 'running' && !!route && route.place === 'cloud' && route.reason === 'no-computer' && route.kind !== 'hosted' && route.computersOnline === 0;
}

// Inside the desktop app the person expects the run on the computer in front of them. When
// the cloud takes it because that computer is not online for the platform, the reason is
// that computer's own state, so that is what is said (never "open the desktop app").
function insteadOfThisComputer(base: Pick<RouteSaying, 'canRun' | 'execution' | 'actions' | 'browserOffered'>, w: NonNullable<RouteContext['desktopWorker']>, connecting: boolean): RouteSaying {
  // It has just started: a second or two and the run can go there, so it is not sent away.
  if (connecting && !w.error && !w.keyError && w.state === 'running') {
    return { place: 'computer', tone: 'wait', canRun: false, execution: null, actions: [], browserOffered: false, title: 'This computer is connecting', detail: 'One moment: the run goes to this computer as soon as it has connected. This updates by itself.' };
  }
  const cloud = { ...base, place: 'cloud' as const, tone: 'ok' as const, title: 'Runs in the cloud, not on this computer', actions: ['where-tests-run'] as RouteAction[] };
  const until = "this run goes to the server's own runner.";
  if (w.error || w.keyError) return { ...cloud, detail: `This computer cannot run it yet. ${sentence(w.error || w.keyError || '')} Until that is solved, ${until}` };
  if (w.state === 'starting') return { ...cloud, actions: [], title: 'Runs in the cloud while this computer gets ready', detail: `The first start downloads the test browser, which takes about a minute. Until this computer is ready, ${until} ${FREE_HERE}` };
  if (w.state === 'running') return { ...cloud, detail: `The test engine of this computer is running but has not reached Replayable. Until it has, ${until}` };
  if (w.state === 'crashed') return { ...cloud, detail: `The test engine of this computer stopped unexpectedly. Until it runs again, ${until}` };
  return { ...cloud, detail: `Test runs on this computer are paused. Resume them on Where tests run to run it here. Until then, ${until}` };
}

// Inside the desktop app, a run that goes to ANOTHER computer of the same person: why the
// one in front of them is not taking it, in one sentence.
function notThisComputer(w: NonNullable<RouteContext['desktopWorker']>): string {
  if (w.error || w.keyError) return `This computer cannot run it yet. ${sentence(w.error || w.keyError || '')}`;
  if (w.state === 'starting') return 'This computer is still getting ready.';
  if (w.state === 'running') return 'This computer is running another test or still connecting.';
  if (w.state === 'crashed') return 'The test engine of this computer stopped unexpectedly.';
  return 'Test runs on this computer are paused.';
}
const sameComputer = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function describeRoute(route: RunRoute | null, ctx: RouteContext): RouteSaying {
  const browserAllowed = ctx.extension && !ctx.browserRefused && ctx.browserPossible !== false;
  if (ctx.preferBrowser && browserAllowed) {
    return { place: 'browser', title: 'Runs in this browser', detail: `You chose this browser. ${BROWSER_HOW}`, tone: 'ok', canRun: true, execution: 'browser', actions: [], browserOffered: false };
  }
  if (!route) {
    if (ctx.failed) return { place: 'unknown', title: 'Replayable picks where this runs', detail: 'On a computer of yours when one is online, otherwise in the cloud.', tone: 'ok', canRun: true, execution: 'auto', actions: [], browserOffered: browserAllowed };
    return { place: 'unknown', title: 'Checking where this can run…', detail: '', tone: 'wait', canRun: false, execution: null, actions: [], browserOffered: false };
  }
  const base = { canRun: true, execution: 'auto' as const, actions: [] as RouteAction[], browserOffered: browserAllowed };

  // The computer that would take it has an app older than a step of this test.
  if (route.outdated) {
    const how = `The Replayable app on ${route.outdated} is too old for a step of this test. Install the current version of the app there, over the one it has.`;
    if (route.place === 'cloud') return { ...base, place: 'cloud', tone: 'ok', title: 'Runs in the cloud', detail: `${how} Until then the server's own runner takes this test.` };
    return { place: 'none', title: 'Update the app to run this', detail: how, tone: 'stop', canRun: false, execution: null, actions: ['where-tests-run'], browserOffered: browserAllowed };
  }

  // Inside the desktop app while this computer is getting ready: the run is started now
  // and waits for THIS computer (the server holds it, `route.hold` seconds at most), so it
  // runs where the person is. What `place` says is only where it goes after that.
  const w = ctx.desktopWorker;
  if ((route.hold || 0) > 0 && w && ctx.thisComputer && w.state === 'starting' && !w.error && !w.keyError && (route.place === 'cloud' || (route.place === 'computer' && route.computer))) {
    const c = route.computer;
    const after = route.place === 'cloud' ? 'the cloud (the server’s own runner)' : c!.mine ? `your other computer, ${c!.name}` : whose(c!);
    return { ...base, place: 'computer', tone: 'ok', title: 'Runs on this computer when it is ready', detail: `This computer is getting ready: the first start downloads the test browser, which takes about a minute. The run waits for it. If it is not ready after ${route.hold} seconds, the run goes to ${after}.` };
  }

  if (route.place === 'computer' && route.computer) {
    const c = route.computer;
    if (route.waiting) {
      return { ...base, place: 'computer', tone: 'wait', title: `Runs on ${whose(c)} when it is free`, detail: `It is running another test now. This run starts when that one ends.` };
    }
    // Inside the desktop app the person may have several computers: say whether it is the
    // one in front of them, and when it is not, why and what happens to the screenshots.
    if (c.mine && ctx.desktopWorker && ctx.thisComputer) {
      if (sameComputer(c.name, ctx.thisComputer)) return { ...base, place: 'computer', tone: 'ok', title: 'Runs on this computer', detail: `${c.name} is online and idle. ${FREE_HERE}` };
      const shots = route.sharing ? 'Its screenshots are uploaded so that you can see them here.' : 'Its screenshots stay on that computer.';
      return { ...base, place: 'computer', tone: 'ok', title: `Runs on your other computer, ${c.name}`, detail: `${notThisComputer(ctx.desktopWorker)} ${c.name} is online and idle, so the run goes there. ${shots}`, actions: ['where-tests-run'] };
    }
    if (c.mine) return { ...base, place: 'computer', tone: 'ok', title: 'Runs on your computer', detail: `${c.name} is online and idle. ${FREE_HERE}` };
    if (c.ownerName) return { ...base, place: 'computer', tone: 'ok', title: `Runs on ${c.ownerName}'s computer`, detail: `${c.name} is online and idle, and takes teammates' runs. Its screenshots are uploaded so that you can see them.` };
    return { ...base, place: 'computer', tone: 'ok', title: `Runs on ${c.name}`, detail: 'A computer of your workspace that is online and idle.' };
  }

  if (route.place === 'cloud') {
    if (route.reason === 'computers-busy' && route.computer) {
      return { ...base, place: 'cloud', tone: 'ok', title: 'Runs on whichever is free first', detail: `${capital(whose(route.computer))} is running another test. If it is still busy after ${CLOUD_GRACE_SECONDS} seconds, this run goes to the cloud (the server’s own runner).` };
    }
    if (route.reason === 'engine-missing') {
      return { ...base, place: 'cloud', tone: 'ok', title: 'Runs in the cloud', detail: "The browser you picked is not installed on a computer of yours that is online, so it runs on the server's own runner." };
    }
    // Inside the desktop app: about this computer, unless the platform does see a computer
    // online while this one's engine runs (then it is seen, and may not take this run).
    if (route.reason === 'no-computer' && ctx.desktopWorker && route.kind !== 'hosted' && !(ctx.desktopWorker.state === 'running' && route.computersOnline > 0)) {
      return insteadOfThisComputer(base, ctx.desktopWorker, !!ctx.connecting);
    }
    if (route.reason === 'no-computer') {
      const detail = route.computers === 0
        ? "On the server's own runner. To run it on a computer of yours instead, open the desktop app there."
        : "None of your computers is online, so it runs on the server's own runner.";
      return { ...base, place: 'cloud', tone: 'ok', title: 'Runs in the cloud', detail, actions: ctx.desktopWorker ? [] : ['open-app'] };
    }
    return { ...base, place: 'cloud', tone: 'ok', title: 'Runs in the cloud', detail: "On the server's own runner." };
  }

  // Nothing of the organization's can take it now.
  const why = route.reason;
  if (browserAllowed) {
    const because = why === 'runner-off' ? "The server's own runner is not running, and no computer of yours is online."
      : why === 'localhost' ? 'This test opens a site on your own computer, and the desktop app is not open here.'
      : why === 'private-address' ? 'This test opens a site on your own network, and no computer of yours is online.'
      : 'No computer of yours is online.';
    return { place: 'browser', title: 'Runs in this browser', detail: `${because} ${BROWSER_HOW}`, tone: 'ok', canRun: true, execution: 'browser', actions: ctx.desktopWorker ? [] : ['open-app'], browserOffered: false };
  }
  const stop = { place: 'none' as const, tone: 'stop' as const, canRun: false, execution: null, browserOffered: false };
  // Inside the desktop app this computer is what runs the tests: say what it is doing.
  if (ctx.desktopWorker) {
    const w = ctx.desktopWorker;
    const title = 'This computer cannot run it yet';
    if (w.error) return { ...stop, title, detail: w.error, actions: ['where-tests-run'] };
    if (w.keyError) return { ...stop, title, detail: w.keyError, actions: ['where-tests-run'] };
    if (w.state === 'starting') return { ...stop, tone: 'wait', title: 'This computer is getting ready', detail: 'The first start downloads the test browser, which takes about a minute. This updates by itself.', actions: [] };
    if (w.state === 'running') return { ...stop, tone: 'wait', title: 'This computer is connecting', detail: 'One moment. This updates by itself.', actions: [] };
    return { ...stop, title: 'Test runs on this computer are paused', detail: 'Resume them on Where tests run, and tests can start.', actions: ['where-tests-run'] };
  }
  const start = ctx.general ? 'run your tests' : 'run this test';
  const extension: RouteAction[] = ctx.extension || ctx.browserPossible === false ? [] : ['get-extension'];
  if (why === 'runner-off') {
    const startIt = 'The person who runs this server can start it: docker compose up -d runner.';
    if (route.kind === 'hosted') return { ...stop, title: 'The server’s own runner is not running', detail: `Only it can take this run. ${startIt}`, actions: [] };
    return { ...stop, title: `Nothing can ${start} now`, detail: `The server’s own runner is not running, and no computer of yours is online. Open the Replayable app on your computer, or start the runner. ${startIt}`, actions: ['open-app', 'get-app', ...extension] };
  }
  if (why === 'localhost') return { ...stop, title: 'Open the app to run this test', detail: `This test opens a site on your own computer (localhost), so only that computer can run it. Open the Replayable app there. ${FREE_THERE}`, actions: ['open-app', 'get-app', ...extension] };
  if (why === 'private-address') return { ...stop, title: 'Open the app to run this test', detail: 'This test opens a site on your own network, which the cloud cannot reach. Open the Replayable app on a computer in that network.', actions: ['open-app', 'get-app', ...extension] };
  if (why === 'engine-missing') return { ...stop, title: 'Install the browser you picked', detail: 'It is not installed on a computer of yours that is online, and the cloud is not available to this run. Install it in the desktop app: Where tests run → Browsers on this computer.', actions: ['where-tests-run'] };
  if (route.computers === 0) return { ...stop, title: `One step left: choose where to ${start}`, detail: 'The easiest is your own computer: get the Replayable app, open it and sign in.', actions: ['get-app', 'open-app', ...extension] };
  if (route.registered === 0) return { ...stop, title: `Sign in to the app to ${start}`, detail: `None of the connected computers is yours. Open the Replayable app on your computer and sign in. ${FREE_THERE}`, actions: ['open-app', 'get-app', ...extension] };
  return { ...stop, title: `Open the app to ${start}`, detail: `Your computer is not connected right now. Open the Replayable app on it, and you can start at once. ${FREE_THERE}`, actions: ['open-app', ...extension] };
}

/** What a run's page says while nothing has taken the run yet. Inside the desktop app while
 *  that computer is getting ready, a run started there is waiting for it (the server holds
 *  it: backend lib/runRoute.js FROM_COMPUTER_READY_SECONDS), and that is said. */
export function queuedSaying(w: RouteContext['desktopWorker']): { title: string; hint: string } {
  if (w && w.state === 'starting' && !w.error && !w.keyError) {
    return { title: 'Waiting for a browser', hint: 'This computer is still getting ready: the first start downloads the test browser, which takes about a minute. A run started here waits for it. This page updates by itself.' };
  }
  return { title: 'Waiting for a browser', hint: 'Steps appear here as they run. This page updates by itself.' };
}

/** The query of GET /api/run-route for a run. */
export interface RouteQuery { sessionId?: string | null; environmentId?: string | null; engines?: string[]; grid?: boolean; local?: boolean; /** the computer the run would be started on (inside the desktop app) */ from?: string | null; /** that computer is still getting ready (its first start) */ fromState?: 'starting' | null }
export function routeQuery(q: RouteQuery = {}): string {
  const p: string[] = [];
  if (q.sessionId) p.push(`sessionId=${encodeURIComponent(q.sessionId)}`);
  if (q.sessionId && q.environmentId) p.push(`environmentId=${encodeURIComponent(q.environmentId)}`);
  const extra = (q.engines || []).filter(e => e === 'firefox' || e === 'webkit');
  if (extra.length) p.push(`engines=${extra.join(',')}`);
  if (q.grid) p.push('grid=1');
  if (q.local) p.push('execution=local');
  if (q.from) p.push(`from=${encodeURIComponent(q.from)}`);
  if (q.from && q.fromState === 'starting') p.push('fromState=starting');
  return p.length ? `?${p.join('&')}` : '';
}
