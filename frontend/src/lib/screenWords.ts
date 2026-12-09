// The screen a test runs on, named by its numbers, in one way on every page (the third look of
// 2026-12-07, N6: the run dialog said "Desktop · 1920×1080", the run page "Desktop screen 1280 × 900"
// for a run at the recorded size, and the report just "Desktop": "Desktop" meant two sizes).
//   a run at the size the test was recorded at   → "1280 × 900 (as recorded)"
//   a run as a device, or at one of its sizes    → "Desktop (1920 × 1080)", "iPhone 15 (393 × 659)"
//   a run in the person's own browser            → "1440 × 813 (your browser’s window)"
// Pure; the sizes of the devices come from the server (GET /devices, and `screen` of a run).
export interface ScreenSize { width?: number | null; height?: number | null }
export interface ScreenDevice { id: string; label: string; viewport?: ScreenSize | null }
/** What a run says of its screen: the fields of a run as the API gives them (all optional). */
export interface ScreenRun { device_profile?: string | null; viewport?: ScreenSize | null; screen?: ScreenSize | null; execution?: string | null }

/** "1280 × 900"; null when the size is not known. */
export function sizeWords(size: ScreenSize | null | undefined): string | null {
  const w = Math.round(Number(size?.width)), h = Math.round(Number(size?.height));
  return w > 0 && h > 0 ? `${w} × ${h}` : null;
}

// A device's name when the list of devices is not loaded: "iphone-15" → "iPhone 15".
const NAMES: Record<string, string> = { iphone: 'iPhone', ipad: 'iPad', se: 'SE' };
export function deviceName(id?: string | null, devices?: { id: string; label: string }[]): string {
  if (!id || id === 'desktop') return 'Desktop';
  return devices?.find(d => d.id === id)?.label || id.split('-').map(w => NAMES[w.toLowerCase()] || w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/** A device in a list to choose from: "Desktop (1920 × 1080)", "iPhone 15 (393 × 659)". */
export function deviceChoice(device: { label: string; viewport?: ScreenSize | null }): string {
  const size = sizeWords(device.viewport);
  return size ? `${device.label} (${size})` : device.label;
}

/** The recorded size in the same list: "1280 × 900 (as recorded)". */
export const AS_RECORDED = 'as recorded';
export function recordedChoice(size: ScreenSize | null | undefined): string {
  const said = sizeWords(size);
  return said ? `${said} (${AS_RECORDED})` : 'As recorded';
}
/** The same choice for several tests at once (a batch): each has its own recorded size. */
export const EACH_AS_RECORDED = 'As recorded (each test at its own size)';

/** Did the run take the size its test was recorded at? (`runs.viewport` is kept for such a run, and for a run in the person's own browser.) */
export const ranAsRecorded = (run: ScreenRun | null | undefined): boolean => !!sizeWords(run?.viewport) && run?.execution !== 'browser' && (!run?.device_profile || run.device_profile === 'desktop');

/**
 * The screen of a run in one phrase; null when nothing is known of it (a run in the person's own
 * browser that has not reported its window yet).
 */
export function runScreen(run: ScreenRun | null | undefined, devices?: ScreenDevice[]): string | null {
  if (!run) return null;
  if (run.execution === 'browser') { const own = sizeWords(run.viewport) || sizeWords(run.screen); return own ? `${own} (your browser’s window)` : null; }
  if (ranAsRecorded(run)) return recordedChoice(run.viewport);
  const size = sizeWords(run.screen) || sizeWords(devices?.find(d => d.id === (run.device_profile || 'desktop'))?.viewport) || FALLBACK[run.device_profile || 'desktop'] || null;
  const name = deviceName(run.device_profile, devices);
  return size ? `${name} (${size})` : name;
}
// The two desktop sizes, for a list of runs that carries no `screen` (an older server answer).
const FALLBACK: Record<string, string> = { desktop: '1920 × 1080', laptop: '1366 × 768' };

/**
 * The screen of a batch from its runs: "As recorded (each test at its own size)" when a run took its
 * recorded size and they differ, the one phrase when all its runs had the same screen.
 */
export function batchScreen(runs: ScreenRun[], device?: string | null, devices?: ScreenDevice[]): string | null {
  const said = [...new Set(runs.map(r => runScreen(r, devices)).filter((s): s is string => !!s))];
  if (said.length === 1) return said[0];
  if (said.length > 1) return runs.some(ranAsRecorded) ? EACH_AS_RECORDED : null;
  return device ? runScreen({ device_profile: device }, devices) : null;
}
