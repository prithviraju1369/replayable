// Where a step's screenshot can be loaded from, by storage kind:
//   runner — written by the hosted runner to shared disk, served by the backend
//   cloud  — uploaded by a worker to platform storage (disk or S3 via signed redirect)
//   device — kept on the user's machine and served by their local worker over localhost
import type { RunResult } from '../types';

export type ScreenshotRef = { src: string; storage: 'runner' | 'cloud' | 'device' } | null;

// A picture removed by the keep period (backend retentionService): there is nothing to load.
export const screenshotExpired = (result: Pick<RunResult, 'screenshot_storage'>) => result.screenshot_storage === 'expired';
// A picture that was never kept: the organization's screenshot storage was full when the
// step ran (backend usageService.storageFull). Nothing to load either; the step says why.
export const screenshotNotKept = (result: Pick<RunResult, 'screenshot_storage'>) => result.screenshot_storage === 'full';
export const STORAGE_FULL_MESSAGE = 'Not kept: the screenshot storage was full when this step ran. The step itself ran and was checked as usual.';
export const SCREENSHOT_EXPIRED_MESSAGE = 'No longer kept. Screenshots are kept for a limited time.';

// Only web and inline-image addresses are used as a picture or a link (never javascript:),
// and the platform's own address for a picture a worker uploaded.
const SAFE_SRC = /^(https?:\/\/|data:image\/(png|jpe?g|webp|gif);)/i;
const OWN_SRC = /^\/api\/screenshots\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}\.(png|jpe?g)$/i;

export function screenshotRef(result: Pick<RunResult, 'screenshot_path' | 'screenshot_storage' | 'screenshot_url'>): ScreenshotRef {
  if (screenshotExpired(result) || screenshotNotKept(result)) return null;
  const storage = (result.screenshot_storage || 'runner') as 'runner' | 'cloud' | 'device';
  if (storage === 'device' || storage === 'cloud') {
    const url = result.screenshot_url;
    if (url && (SAFE_SRC.test(url) || (storage === 'cloud' && OWN_SRC.test(url)))) return { src: url, storage };
    // An uploaded picture is served by the platform under its key (`<run>/<file>`), which
    // is also the path the worker reported: rows written while the address was not kept
    // have only that.
    if (storage !== 'cloud') return null;
  }
  const path = result.screenshot_path;
  if (!path) return null;
  if (path.startsWith('/')) {
    const match = path.match(/([a-f0-9-]+\/step-\d+\.png)$/);
    return match ? { src: `/api/screenshots/${match[1]}`, storage } : null;
  }
  return { src: `/api/screenshots/${path}`, storage };
}

// ---- A picture kept on the computer that ran the test ("device") ----
// The desktop app serves it from that computer (http://localhost:<port>), so it shows only
// in a browser on that computer while the app is open. Since Chrome 142 a web page reaches
// "apps on this device" only when the person has allowed it (the permission Chrome's site
// settings call "Apps on device"): until then the picture does not load, in the person's own
// browser on the very computer that keeps it. The desktop app's own window is not held to it.
export const DEVICE_EVIDENCE_TITLE = 'Kept on the computer that ran the test, and shown from there';

/** A picture address on the viewer's own computer. */
export const isDeviceSrc = (src: string | null | undefined) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(String(src || ''));

// May this page reach apps on this computer? 'unknown': the browser has no such permission
// (Firefox, Safari, older Chrome, the desktop app), so nothing stands in the way there.
export type LoopbackAccess = 'granted' | 'denied' | 'prompt' | 'unknown';
export async function loopbackAccess(): Promise<LoopbackAccess> {
  const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
  if (!permissions?.query) return 'unknown';
  // The name of today, then the one Chrome started with.
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      const state = (await permissions.query({ name: name as PermissionName })).state;
      if (state === 'granted' || state === 'denied' || state === 'prompt') return state;
    } catch { /* this browser does not know the name */ }
  }
  return 'unknown';
}

// Why such a picture did not load and what to do, by what can be known here:
//   access         what the browser lets this page do (loopbackAccess)
//   computer       the computer that ran the test, by name (null: not known)
//   thisComputer   inside the desktop app: the computer the person is at
// `retry`: the label of a button that asks for the picture again (in a browser that asks
// first, that is what brings the question up), or null.
export function deviceEvidenceHint({ access, computer = null, thisComputer = null }: { access: LoopbackAccess; computer?: string | null; thisComputer?: string | null }): { text: string; retry: string | null } {
  const there = computer || 'the computer that ran the test';
  // New screenshots are kept online by default (backend lib/evidence.js):
  // this one is on a computer because it is older than that, the computer is set to keep
  // its screenshots, or the storage was used up when the test ran.
  const everywhere = ` New screenshots are kept online and show everywhere, unless "Keep screenshots only on this computer" is on for ${computer || 'that computer'} (Where tests run) or the storage is used up.`;
  // The person is at another computer than the one that ran it: nothing here can show it.
  if (computer && thisComputer && computer.toLowerCase() !== thisComputer.toLowerCase()) {
    return { text: `This screenshot is kept on ${computer}, the computer that ran the test, and shows only there.${everywhere}`, retry: null };
  }
  const kept = `This screenshot is kept by the Replayable desktop app on ${there}.`;
  if (access === 'prompt') return { text: `${kept} If that is this computer, your browser asks before this page may reach the app: press Show screenshot and choose Allow.${everywhere}`, retry: 'Show screenshot' };
  if (access === 'denied') return { text: `${kept} If that is this computer, your browser is blocking this page from the app. To allow it, click the icon at the left of the address bar, open Site settings and set "Apps on device" to Allow, then reload this page.${everywhere}`, retry: null };
  return { text: `${kept} To see it, open the desktop app on that computer and look at this run there, or in a browser on that computer.${everywhere}`, retry: 'Try again' };
}

// Where the screenshots of one computer's runs are kept, for the Where tests run page
// (the server's rule: backend lib/evidence.js). `local`: they stay on that computer.
// `canSwitch`: the person may choose (the switch is the computer's `keep_screenshots_local`).
export interface ScreenshotKeeping { local: boolean; label: string; hint: string | null; canSwitch: boolean }
export function screenshotKeeping(w: { kind: string; capabilities?: Record<string, unknown> | null; keep_screenshots_local?: boolean }): ScreenshotKeeping {
  if (w.kind === 'hosted') return { local: false, label: 'Kept online', hint: null, canSwitch: false };
  const own = String(w.capabilities?.evidence || '');
  const perJob = w.capabilities?.jobEvidence === true;
  if (w.keep_screenshots_local) {
    // A runner started to upload everything keeps doing so until it is a version that listens.
    const hint = own === 'cloud' ? 'This computer is still set to upload them itself: open the desktop app on it once (or restart the runner without --evidence cloud)' : 'Nothing leaves this computer, so it takes no teammate\'s runs';
    return { local: true, label: 'Only on this computer', hint, canSwitch: true };
  }
  if (own === 'cloud' || perJob) return { local: false, label: 'Kept online', hint: 'While there is storage left; after that they stay on the computer', canSwitch: true };
  return { local: true, label: 'Stay on the computer', hint: 'Needs desktop app 1.1.21 or later to keep them online', canSwitch: false };
}

