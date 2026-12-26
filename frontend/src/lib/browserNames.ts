// One list of browser names for every screen (the QA-terms review of 2026-12-07, N11: the batch
// form, the run dialog and the run page each had their own names). A tester knows a browser by the
// name people use, so that is all a screen says (the third look of 2026-12-07, finding 9:
// "Chrome (Chromium)" and "Safari (WebKit)" were jargon on the way in):
//
//   chromium → Chrome   firefox → Firefox   webkit → Safari
//
// What really runs is the engine each is built on (Chromium, WebKit: not Apple's Safari app itself).
// That is said once, as small print, where a tester picks a browser (ENGINE_SMALL_PRINT).
// What the server stores and answers (run.grid.label, the JUnit file's names) keeps its own
// words: published values are not renamed. This file only decides what a screen shows.
// Pure; imports nothing.

export const BROWSER_NAMES: Record<string, string> = { chromium: 'Chrome', firefox: 'Firefox', webkit: 'Safari' };
/** The engine behind each name, for the small print only. */
export const ENGINE_NAMES: Record<string, string> = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };
/** Said once, small, where a browser is picked: what really runs. */
export const ENGINE_SMALL_PRINT = 'Technical details: “Chrome” runs as Chromium and “Safari” as WebKit, the engines those browsers are built on. A page that works in WebKit almost always works in Safari itself, but it is not Apple’s own app.';
/** The browser of a run that asked for none. */
export const DEFAULT_BROWSER = BROWSER_NAMES.chromium;
/** The built-in engines, in the order they are offered. */
export const BROWSER_ENGINES = ['chromium', 'firefox', 'webkit'] as const;

/** The browsers of BrowserStack a batch plan may name (backend lib/browserstack.js GRID_BROWSERS), in a list of names. */
export const GRID_NAMES: Record<string, string> = {
  'edge-win11': 'Edge on Windows 11', 'firefox-win11': 'Firefox on Windows 11', 'webkit-mac': 'Safari on OS X Sonoma',
  'chrome-win11': 'Chrome on Windows 11', 'chrome-mac': 'Chrome on OS X Sonoma',
};

/** The name of a browser by its id, built in or BrowserStack's; an id that is neither stays as it is. */
export function engineName(id: string | null | undefined): string {
  const key = String(id ?? '').toLowerCase();
  return BROWSER_NAMES[key] || GRID_NAMES[key] || String(id ?? '');
}

/** "Chrome, Firefox and Safari" */
export function engineNames(ids: readonly string[], last = 'and'): string {
  const names = ids.map(engineName);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`;
}

type GridLike = { provider?: string | null; id?: string | null; label?: string | null; browser?: string | null; browserVersion?: string | null; os?: string | null; osVersion?: string | null; engine?: string | null };

// A name the server or an older run wrote for a built-in engine, as every screen says it now.
const OLD_NAMES: [RegExp, string][] = [
  [/^(?:WebKit \(Safari['’]s engine\)|Safari \(WebKit\)|WebKit|playwright-webkit)$/i, BROWSER_NAMES.webkit],
  [/^(?:Chromium|playwright-chromium)$/i, BROWSER_NAMES.chromium],
  [/^(?:playwright-firefox)$/i, BROWSER_NAMES.firefox],
];
/** A browser name as the server says it ("Chromium", "WebKit (Safari's engine) · OS X Sonoma"), in the words of the list above. */
export function browserWords(name: string | null | undefined): string {
  const said = String(name ?? '').trim();
  if (!said) return '';
  // "<name>[ version] · <system>": only the name is ours to say.
  const [first, ...rest] = said.split(' · ');
  const m = /^(.*?)( \d[\w.]*)?$/.exec(first) || [first, first, ''];
  const hit = OLD_NAMES.find(([re]) => re.test(m[1]));
  return [`${hit ? hit[1] : m[1]}${m[2] || ''}`, ...rest].join(' · ');
}

/**
 * The browser of a run, from what the run keeps (`run.grid`): "Firefox" for a built-in engine,
 * "Edge · Windows 11" for a BrowserStack run, "Safari · OS X Sonoma" for BrowserStack's
 * WebKit. '' when the run keeps none (it ran in the usual browser: DEFAULT_BROWSER).
 */
export function gridLabel(g: GridLike | null | undefined): string {
  if (!g) return '';
  const version = g.browserVersion && g.browserVersion !== 'latest' ? ` ${g.browserVersion}` : '';
  // The engine decides the name: runs were stored with "Safari" and with "WebKit (Safari's engine)".
  const webkit = g.browser === 'playwright-webkit' || g.engine === 'webkit';
  // BrowserStack's Chrome and Edge are browsers of their own name; only the built-in engine is "Chrome".
  const builtIn = g.provider !== 'browserstack' && BROWSER_NAMES[String(g.engine || g.id || '').toLowerCase()];
  const name = webkit ? BROWSER_NAMES.webkit : builtIn || browserWords(g.label || g.browser || g.engine || '');
  if (g.provider !== 'browserstack' || !g.os) return `${name}${version}`;
  return `${name}${version} · ${g.os} ${g.osVersion || ''}`.trim();
}

/** The browser a run page, a report or a bug names: the run's own, or the usual one. */
export const browserOfRun = (g: GridLike | null | undefined): string => gridLabel(g) || DEFAULT_BROWSER;

// ── Device or screen size ────────────────────────────────────────────────────
// The list that holds "Desktop 1280×800" and "iPhone 15 · 393×659" was labelled "Screen size",
// and the run's header said "Desktop screen" (N11, F18): an iPhone is a device, not a size.
/** The label of that list, and of the run header's fact. */
export const DEVICE_LABEL = 'Device or screen size';
