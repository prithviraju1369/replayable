// Talks to the Replayable Recorder extension through its content script on this page
// (window.postMessage, same window only). The extension answers only on the dashboard's
// origin. Used for "Run in this browser": the extension replays the session in a new tab
// with the user's own cookies and headers and reports results like any other run.
const PING_TIMEOUT_MS = 800;
const RUN_TIMEOUT_MS = 12_000;
export const EXTENSION_MISSING_MESSAGE = 'The Replayable Recorder extension is not responding on this page. Make sure it is installed, enabled and signed in, then reload this page and try again.';

/** What the extension says about itself in its PONG. `signedIn` is whether it holds a token
 *  for this dashboard's backend; undefined from versions that predate the one-click connect. */
export interface ExtensionInfo { version: string; signedIn?: boolean; features: string[] }

let detected: Promise<ExtensionInfo | null> | null = null;
// What the answering extension says it can do (`features` in its PONG; older versions send none).
let features: string[] = [];
export function extensionFeatures(): string[] { return features; }
/** A replay speed for "Run in this browser": normal, a pause after each step, or step by step. */
export type BrowserRunSpeed = 'normal' | 'slow' | 'step';

export function detectExtension(force = false): Promise<ExtensionInfo | null> {
  if (detected && !force) return detected;
  detected = new Promise<ExtensionInfo | null>((resolve) => {
    const timer = setTimeout(() => { window.removeEventListener('message', onMessage); resolve(null); }, PING_TIMEOUT_MS);
    function onMessage(ev: MessageEvent) {
      if (ev.source !== window || ev.data?.type !== 'QA_EXTENSION_PONG') return;
      clearTimeout(timer); window.removeEventListener('message', onMessage);
      features = Array.isArray(ev.data.features) ? ev.data.features.map(String) : [];
      resolve({ version: String(ev.data.version || 'installed'), signedIn: typeof ev.data.signedIn === 'boolean' ? ev.data.signedIn : undefined, features });
    }
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'QA_EXTENSION_PING' }, '*');
  });
  return detected;
}

/** The result of asking the extension to start its sign-in hand-off (QA_CONNECT_START):
 *  `already` when it holds a token for this backend, else the hand-off code to approve. */
export type ConnectStart = { already: true } | { code: string };
const CONNECT_TIMEOUT_MS = 10_000;
export function startExtensionConnect(): Promise<ConnectStart> {
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { window.removeEventListener('message', onMessage); reject(new Error('The recorder did not answer within 10 s. Reload this page and try again.')); }, CONNECT_TIMEOUT_MS);
    function onMessage(ev: MessageEvent) {
      if (ev.source !== window || ev.data?.type !== 'QA_CONNECT_RESULT' || ev.data.requestId !== requestId) return;
      clearTimeout(timer); window.removeEventListener('message', onMessage);
      if (ev.data.error) reject(new Error(String(ev.data.error)));
      else if (ev.data.already) resolve({ already: true });
      else if (ev.data.code) resolve({ code: String(ev.data.code) });
      else reject(new Error('The recorder gave no sign-in code. Reload this page and try again.'));
    }
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'QA_CONNECT_START', requestId }, '*');
  });
}

/** "Open my site": the recorder opens it in a new tab with its own window on it ('open-site', 1.0.61).
 *  False when it cannot (an older recorder, none): the page opens the tab itself. */
export function openSiteWithRecorder(url: string): Promise<boolean> {
  if (!features.includes('open-site')) return Promise.resolve(false);
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    const end = (ok: boolean) => { clearTimeout(timer); window.removeEventListener('message', onMessage); resolve(ok); };
    const timer = setTimeout(() => end(false), 1500);
    function onMessage(ev: MessageEvent) { if (ev.source === window && ev.data?.type === 'QA_OPEN_SITE_RESULT' && ev.data.requestId === requestId) end(!!ev.data.ok); }
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'QA_OPEN_SITE', requestId, url }, '*');
  });
}

/** The recorder can make this browser forget the tested site before a run ("Start clean", 1.0.61). */
export const startsClean = () => features.includes('clean-start');

/** The recorder takes a row of data for a run in this browser (1.0.45). */
export const takesRow = () => features.includes('run-data');

// A fresh ping first: the detection made when the page loaded can be stale (the extension
// was reloaded or disabled since), and a dead bridge would otherwise mean a silent wait.
export async function runInBrowser(sessionId: string, options: { environmentId?: string; speed?: BrowserRunSpeed; /** a row of data, or 'none' */ row?: string; /** forget the tested site first; not said: as the last time */ clean?: boolean } = {}): Promise<{ runId: string; total: number }> {
  if (!(await detectExtension(true))) throw new Error(EXTENSION_MISSING_MESSAGE);
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { window.removeEventListener('message', onMessage); reject(new Error('The extension accepted the request but did not start the run within 12 s. Check that it is signed in to this workspace (extension popup).')); }, RUN_TIMEOUT_MS);
    function onMessage(ev: MessageEvent) {
      if (ev.source !== window || ev.data?.type !== 'QA_RUN_IN_BROWSER_RESULT' || ev.data.requestId !== requestId) return;
      clearTimeout(timer); window.removeEventListener('message', onMessage);
      if (ev.data.error) reject(new Error(ev.data.error));
      else resolve({ runId: ev.data.runId, total: ev.data.total });
    }
    window.addEventListener('message', onMessage);
    // Without `speed` (an extension from before replay speed) the extension's own setting applies.
    window.postMessage({ type: 'QA_RUN_IN_BROWSER', requestId, sessionId, environmentId: options.environmentId || null, ...(options.speed ? { speed: options.speed } : {}), ...(options.row ? { row: options.row } : {}), ...(typeof options.clean === 'boolean' ? { clean: options.clean } : {}) }, '*');
  });
}

/** "Record steps here": the recorder records in a tab and inserts each step into this test
 *  after `afterSequence`, in order (QA_RECORD_INTO). Needs the 'record-into' feature in the
 *  PONG. Resolves once the recorder has started; rejects with its reason (another workspace,
 *  signed out, …). */
const RECORD_INTO_TIMEOUT_MS = 15_000;
export interface RecordIntoRequest { sessionId: string; afterSequence: number; startUrl?: string | null; testName: string; orgId?: string | null }
export async function recordInto(request: RecordIntoRequest): Promise<void> {
  if (!(await detectExtension(true))) throw new Error(EXTENSION_MISSING_MESSAGE);
  if (!features.includes('record-into')) throw new Error('This version of the Replayable Recorder cannot record into a test. Update it in chrome://extensions, then reload this page.');
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { window.removeEventListener('message', onMessage); reject(new Error('The recorder did not answer within 15 s. Reload this page and try again.')); }, RECORD_INTO_TIMEOUT_MS);
    function onMessage(ev: MessageEvent) {
      if (ev.source !== window || ev.data?.type !== 'QA_RECORD_INTO_RESULT' || ev.data.requestId !== requestId) return;
      clearTimeout(timer); window.removeEventListener('message', onMessage);
      if (ev.data.ok) resolve();
      else reject(new Error(String(ev.data.error || 'The recorder could not start recording')));
    }
    window.addEventListener('message', onMessage);
    window.postMessage({
      type: 'QA_RECORD_INTO', requestId, sessionId: request.sessionId, afterSequence: request.afterSequence,
      ...(request.startUrl ? { startUrl: request.startUrl } : {}), testName: request.testName, ...(request.orgId ? { orgId: request.orgId } : {}),
    }, '*');
  });
}
