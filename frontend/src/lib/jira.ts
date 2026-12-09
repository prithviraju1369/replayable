// Jira, as the person at the screen sees it (backend services/jiraService.js): whether it is
// connected, what they can find, and the names behind the keys a page shows.
import { useEffect, useState } from 'react';
import { apiFetch, getAuthToken } from './api';
import { isIssueKey, type JiraItem, type JiraSeen, type JiraSite } from './jiraWords';

export * from './jiraWords';
export interface JiraState { available: boolean; site: { url: string; name: string } | null; you: { connected: boolean; ended: boolean; since: string | null } | null; canChooseSite: boolean }
const post = <T,>(path: string, body: unknown) => apiFetch<T>(`/jira/${path}`, { method: 'POST', body: JSON.stringify(body) });
export const jiraState = () => apiFetch<JiraState>('/jira');
export const jiraStart = () => post<{ url: string }>('start', {}).then(d => d.url);
export const jiraFinish = (body: { state: string; code?: string; error?: string }) => post<{ connected?: boolean; site?: { name: string }; choose?: JiraSite[] }>('finish', body);
export const jiraChoose = (state: string, siteId: string) => post<{ connected: boolean; site: { name: string } }>('choose', { state, siteId });
export const jiraDisconnect = () => apiFetch('/jira/connection', { method: 'DELETE' });
export const jiraRemoveSite = () => apiFetch('/jira/site', { method: 'DELETE' });
export const jiraSearch = (q: string) => post<{ items: JiraItem[] }>('search', { q }).then(d => d.items);

// The line on each story (backend services/jiraLinesService.js). `by` and `notWritten` only for owners and admins.
export interface JiraLines { leftAsTheyAre?: boolean; on: boolean; closing: boolean; spaces: string[]; checkedAt: string | null; stopped: { code: string; words: string } | null; by?: { name: string; you: boolean }; written?: number; writtenOn?: { stories: number; testCases: number }; notWritten?: { key: string; kind?: 'story' | 'case'; why: string }[] }
/** A Jira space of the stories linked here; `name` null when Jira does not show it to this person. */
export interface JiraSpace { key: string; name: string | null; stories: number; testCases: number; chosen: boolean }
// The sprints and versions of the stories linked here, as Jira shows them to this person (backend services/jiraPlanService.js).
export interface JiraPlan { id: string; name: string; stories: string[]; tests: number; state?: 'active' | 'future' | 'closed'; released?: boolean }
export interface JiraPlans { sprints: JiraPlan[]; versions: JiraPlan[]; partial?: { asked: number; linked: number }; notListed?: { sprints: number; versions: number } }
export const jiraPlans = () => apiFetch<JiraPlans & { ok: boolean }>('/jira/plans');
/** How a batch of a sprint or version is named: by the keys of its stories. */
export function jiraScopeLabel(scope: { kind: string; stories: string[] }): string {
  const k = scope.stories.slice(0, 5).join(', ') + (scope.stories.length > 5 ? ` and ${scope.stories.length - 5} more` : '');
  return `Jira ${scope.kind === 'version' ? 'version' : 'sprint'}: ${k}`;
}
// A bug made in Jira from a failed run, as this person (backend services/jiraBugService.js).
export interface JiraBugMade { key: string; url: string | null; related: string[]; notRelated: string[]; linkedRun?: boolean; noted?: boolean; again?: boolean; found?: boolean; textNotSent?: boolean; /** the picture of the failed step: added, not kept by the server, or Jira did not take it */ picture?: 'attached' | 'none' | 'refused' | 'failed' }
export const jiraBugSpaces = () => apiFetch<{ spaces: { key: string; name: string }[] }>('/jira/bug-spaces').then(d => d.spaces);
export const jiraBugTypes = (space: string) => apiFetch<{ types: { id: string; name: string }[]; bug: string | null }>(`/jira/bug-types?${new URLSearchParams({ space })}`);
export const jiraCreateBug = (body: { formId: string; sessionId: string; runId: string; space: string; typeId: string; title: string; text: string; picture: boolean }) => post<JiraBugMade>('bugs', body);
// A Jira bug when a scheduled run of a test fails, for this person and test (backend services/jiraAutoBugService.js).
export interface JiraScheduleAsk { sessionId: string; space: string | null; typeId: string | null; kind: string | null; picture: boolean; stopped: { code: string; words: string } | null }
export const jiraScheduleAsks = () => apiFetch<{ asks: JiraScheduleAsk[] }>('/jira/schedule-bugs').then(d => d.asks);
export const jiraScheduleAskSet = (testId: string, body: { space: string; typeId: string; picture: boolean }) => apiFetch<{ ask: JiraScheduleAsk }>(`/jira/schedule-bugs/${encodeURIComponent(testId)}`, { method: 'PUT', body: JSON.stringify(body) }).then(d => d.ask);
export const jiraScheduleAskEnd = (testId: string) => apiFetch(`/jira/schedule-bugs/${encodeURIComponent(testId)}`, { method: 'DELETE' });
export const jiraLines = () => apiFetch<{ lines: JiraLines }>('/jira/lines').then(d => d.lines);
export const jiraSpaces = () => apiFetch<{ spaces: JiraSpace[] }>('/jira/spaces').then(d => d.spaces);
export const jiraLinesOn = (spaces: string[]) => apiFetch<{ lines: JiraLines }>('/jira/lines', { method: 'PUT', body: JSON.stringify({ spaces }) }).then(d => d.lines);
export const jiraLinesOff = () => apiFetch<{ lines: JiraLines }>('/jira/lines', { method: 'DELETE' }).then(d => d.lines);
const jiraItems = (keys: string[], links: string | null) => apiFetch<{ items: JiraSeen[] }>(`/jira/items?${new URLSearchParams({ keys: keys.join(','), ...(links ? { links } : {}) })}`).then(d => d.items);

// One question for all that show a key on the page; asked anew when the page is looked at again,
// because connecting happens in another tab. The newest question's answer counts. One that fails
// changes nothing of what is known, and is asked again a little later.
let state: JiraState | null = null, of: string | null = null, askedAt = 0, turn = 0, asking: Promise<void> | null = null, failures = 0, again: number | undefined;
const told = new Set<(s: JiraState | null) => void>();
export function refreshJira(): Promise<void> {
  const mine = ++turn, token = getAuthToken();
  window.clearTimeout(again);
  // Another person or workspace: nothing of before is theirs.
  if (token !== of) { state = null; of = token; told.forEach(f => f(null)); }
  const p: Promise<void> = jiraState().then(s => { if (mine === turn) { state = s; failures = 0; } }, () => { if (mine === turn && failures++ < 8 && told.size) again = window.setTimeout(refreshJira, 15_000); })
    .then(() => { if (asking === p) asking = null; if (mine === turn) { askedAt = Date.now(); told.forEach(f => f(state)); } });
  asking = p;
  return p;
}
export function useJira(): JiraState | null {
  const [s, setS] = useState(getAuthToken() === of ? state : null);
  useEffect(() => {
    told.add(setS);
    if (getAuthToken() !== of || !state || Date.now() - askedAt > 60_000) { if (!asking || getAuthToken() !== of) refreshJira(); } else setS(state);
    const look = () => { if (Date.now() - askedAt > 5_000 || getAuthToken() !== of) refreshJira(); };
    window.addEventListener('focus', look);
    return () => { told.delete(setS); window.removeEventListener('focus', look); };
  }, []);
  return s;
}

/** What this person sees behind the keys on the page. Empty without a connection: then the keys stand alone. `links`: the one whose links are wanted. */
export function useJiraItems(keys: (string | null | undefined)[], links: string | null = null): { seen: Map<string, JiraSeen>; problem: string } {
  const on = !!useJira()?.you?.connected;
  const [r, setR] = useState<{ seen: Map<string, JiraSeen>; problem: string }>({ seen: new Map(), problem: '' });
  const list = [...new Set(keys.filter(isIssueKey).map(k => k!.trim().toUpperCase()))].slice(0, 100).sort().join(','), one = isIssueKey(links) ? links!.trim().toUpperCase() : null;
  useEffect(() => {
    if (!on || !list) { setR({ seen: new Map(), problem: '' }); return; }
    let live = true;
    // A page that is only passed through asks nothing.
    const t = window.setTimeout(() => jiraItems(list.split(','), one).then(items => { if (live) setR({ seen: new Map(items.map(i => [i.key, i])), problem: '' }); }, e => { if (live) setR({ seen: new Map(), problem: e.message || 'Jira could not be asked' }); }), 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [on, list, one]);
  return r;
}
