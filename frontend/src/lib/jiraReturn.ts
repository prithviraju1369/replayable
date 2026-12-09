// What Atlassian sends back with a person (a code and the state of the sign-in) leaves the address
// before anything else runs: not in the history, not in an address a file is asked from, not in
// what a sign-in page remembers to come back to. It waits here until the page takes it, once.
const SLOT = 'jira_back', MINUTES = 15;
export interface JiraReturn { state: string; code: string | null; error: string | null }
let memory: string | null = null;

export function stashJiraReturn(loc: Pick<Location, 'pathname' | 'search'> = window.location, history: Pick<History, 'replaceState' | 'state'> = window.history, store: Pick<Storage, 'setItem'> | null = session()): void {
  if (loc.pathname.replace(/\/+$/, '') !== '/jira/connected') return;
  const q = new URLSearchParams(loc.search), state = q.get('state');
  if (loc.search) history.replaceState(history.state, '', loc.pathname);
  if (!state) return;
  memory = JSON.stringify({ state, code: q.get('code'), error: q.get('error'), at: Date.now() });
  try { store?.setItem(SLOT, memory); } catch { /* kept in memory, as long as this page lives */ }
}
export function takeJiraReturn(store: Pick<Storage, 'getItem' | 'removeItem'> | null = session()): JiraReturn | null {
  let raw = memory; memory = null;
  try { raw = raw ?? store?.getItem(SLOT) ?? null; store?.removeItem(SLOT); } catch { /* not kept */ }
  try {
    const b = JSON.parse(raw || 'null');
    return b && typeof b.state === 'string' && Date.now() - b.at < MINUTES * 60_000 ? { state: b.state, code: b.code ?? null, error: b.error ?? null } : null;
  } catch { return null; }
}
function session(): Storage | null { try { return window.sessionStorage; } catch { return null; } }
