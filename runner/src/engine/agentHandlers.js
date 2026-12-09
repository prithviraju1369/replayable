// Replay handlers for the step types the browser-agent records in addition to the
// extension's set. Their specs are JSON in action.value (see
// browser-agent/agent/action_mapper.py). Tab handlers receive the BrowserContext
// via the context arg and may return a new `page`, which the executor adopts for
// every following step.
import { openWaitOf } from './codeLocator.js';

const NEW_TAB_WAIT_MS = 5000;

function parseSpec(action, type) {
  try {
    return JSON.parse(action.value || '{}') || {};
  } catch {
    throw new Error(`The settings of this step cannot be read (its value is not valid JSON): ${String(action.value).slice(0, 80)}`);
  }
}

// The agent takes storage snapshots as evidence for the human review; on replay
// there is nothing to assert, so the step passes and keeps the timeline aligned.
export async function handleStorageSnapshot() {
  return { selectorUsed: null };
}

export async function assertCookie(page, action, { context }) {
  const spec = parseSpec(action, 'assert-cookie');
  if (!spec.name) throw new Error('This check does not say which cookie to look at');
  const cookies = await context.cookies();
  const found = cookies.find(c => c.name === spec.name && (!spec.domain || c.domain === spec.domain));
  const shouldExist = spec.exists !== false;
  if (!shouldExist) {
    if (found) throw new Error(`The cookie “${spec.name}” is set, but it should not be`);
    return { selectorUsed: null };
  }
  if (!found) throw new Error(`The cookie “${spec.name}” is not set`);
  if (spec.expectedValue != null && found.value !== spec.expectedValue) {
    // What a cookie holds may be a sign-in: neither value is said (as browserSteps.js assertBrowser).
    throw new Error(`The cookie “${spec.name}” does not hold the value the step expects`);
  }
  return { selectorUsed: null };
}

export async function assertStorage(page, action) {
  const spec = parseSpec(action, 'assert-storage');
  if (!spec.key) throw new Error('This check does not say which stored value to look at');
  const scope = spec.scope === 'sessionStorage' ? 'sessionStorage' : 'localStorage';
  const value = await page.evaluate(
    ([s, k]) => (s === 'sessionStorage' ? window.sessionStorage : window.localStorage).getItem(k),
    [scope, spec.key]
  );
  const shouldExist = spec.exists !== false;
  if (!shouldExist) {
    if (value !== null) throw new Error(`The stored value “${spec.key}” (${scope}) is set, but it should not be`);
    return { selectorUsed: null };
  }
  if (value === null) throw new Error(`The stored value “${spec.key}” (${scope}) is not set`);
  if (spec.expectedValue != null && value !== spec.expectedValue) {
    throw new Error(`The stored value “${spec.key}” (${scope}) does not hold the value the step expects`);
  }
  return { selectorUsed: null };
}

function targetIndex(spec) {
  const idx = spec.to_tab_index ?? spec.tab_index;
  if (typeof idx !== 'number' || idx < 0) throw new Error('This step does not say which tab it is about');
  return idx;
}

// The recorder (Chrome extension) names a tab by the order it OPENED in (`tab_ordinal`:
// 0 = the tab the test starts in, 1 = the first tab a step opened, …), a number that does
// not shift when another tab closes. `tabs` is the run's list in that order, closed tabs
// kept in place (testExecutor.js). The agent's steps carry the live index only
// (`to_tab_index` / `tab_index` into context.pages()) and are handled as before; the
// recorder sends that index too, for engines from before ordinals.
function ordinalOf(spec, tabs) {
  return Array.isArray(tabs) && Number.isInteger(spec.tab_ordinal) && spec.tab_ordinal >= 0 ? spec.tab_ordinal : null;
}
export const TAB_NEVER_OPENED = (kind, ordinal, open) => `Tab ${ordinal + 1} of this test never opened (tabs opened so far: ${open}). The step that opens it did not open a new tab this time`;
export const TAB_CLOSED = (ordinal) => `Tab ${ordinal + 1} of this test has been closed, so the test cannot continue in it`;

async function waitForOrdinal(tabs, ordinal, timeoutMs = NEW_TAB_WAIT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (ordinal >= tabs.length && Date.now() < deadline) await new Promise(r => setTimeout(r, 100));
  return tabs[ordinal] || null;
}

export async function handleSwitchTab(page, action, { context, tabs } = {}) {
  const spec = parseSpec(action, 'switch-tab');
  const ordinal = ordinalOf(spec, tabs);
  if (ordinal != null) {
    // Opened by the previous step (target=_blank, window.open): give it a moment to appear.
    const target = await waitForOrdinal(tabs, ordinal, openWaitOf(action, NEW_TAB_WAIT_MS));
    if (!target) throw new Error(TAB_NEVER_OPENED('switch-tab', ordinal, tabs.length));
    if (target.isClosed()) throw new Error(TAB_CLOSED(ordinal));
    await target.bringToFront();
    await target.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
    return { selectorUsed: null, page: target };
  }
  const idx = targetIndex(spec);
  let pages = context.pages();
  if (idx >= pages.length) {
    // The tab the agent switched to was opened by the previous step (popup / target=_blank);
    // give it a moment to appear.
    await context.waitForEvent('page', { timeout: NEW_TAB_WAIT_MS }).catch(() => null);
    pages = context.pages();
  }
  const target = pages[idx];
  if (!target) throw new Error(`There is no tab number ${idx + 1} to switch to (open tabs: ${pages.length})`);
  await target.bringToFront();
  await target.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
  return { selectorUsed: null, page: target };
}

export async function handleCloseTab(page, action, { context, tabs } = {}) {
  const spec = parseSpec(action, 'close-tab');
  const ordinal = ordinalOf(spec, tabs);
  if (ordinal != null) {
    const target = await waitForOrdinal(tabs, ordinal, 0);
    if (!target) throw new Error(TAB_NEVER_OPENED('close-tab', ordinal, tabs.length));
    // The recorder cannot tell a tab the person closed from one that closed itself (a
    // sign-in popup): `if_open` says "closed by now", so a tab already gone is a pass.
    const already = target.isClosed();
    if (already && spec.if_open !== true) throw new Error(`Tab ${ordinal + 1} of this test is already closed`);
    const open = tabs.filter(p => !p.isClosed() && p !== target);
    if (open.length === 0) throw new Error('This step would close the last open tab');
    if (!already) await target.close();
    // Where the run continues when it was in the closed tab: the tab opened most recently
    // before it that is still open (its opener, usually), else the first one left.
    const before = tabs.slice(0, ordinal).reverse().find(p => !p.isClosed());
    const next = page !== target && !page.isClosed?.() ? page : (before || open[0]);
    if (next !== page) await next.bringToFront();
    return { selectorUsed: null, page: next };
  }
  const idx = targetIndex(spec);
  const pages = context.pages();
  const target = pages[idx];
  if (!target) throw new Error(`There is no tab number ${idx + 1} to close (open tabs: ${pages.length})`);
  await target.close();
  const remaining = context.pages();
  if (remaining.length === 0) throw new Error('This step closed the last open tab');
  const next = remaining.includes(page) ? page : remaining[Math.min(idx, remaining.length - 1)];
  await next.bringToFront();
  return { selectorUsed: null, page: next };
}
