// What a page does with a key and with what Jira says about it: no server, no page.
export interface JiraItem { key: string; title: string; type: string; status: string; done: boolean; url: string }
export interface JiraSite { id: string; name: string; url: string }
/** `found: false`: Jira shows this person no such issue; `null`: Jira could not say just now. `now`: the key it has today, when it was moved. */
export type JiraSeen = ({ found: true; now?: string; linked?: Omit<JiraItem, 'url'>[] } & JiraItem) | { found: false | null; key: string };

/** A key of Jira's own ("WEB-3"); "WEB-T3" is how Zephyr names a test case. */
export const isIssueKey = (k: string | null | undefined) => /^[A-Za-z][A-Za-z0-9_]{0,19}-\d{1,9}$/.test((k || '').trim());

export const seenAs = (seen: Map<string, JiraSeen>, key: string | null | undefined) => seen.get((key || '').trim().toUpperCase()) ?? null;
/** Only an https address of Jira becomes a link. */
export const jiraUrl = (url: string | undefined) => (/^https:\/\/[a-z0-9.-]+\/browse\/[A-Za-z0-9_-]+$/.test(url || '') ? url : undefined);
/** Stories Jira links to the test case, and the test does not have yet. */
export function offered(seen: Map<string, JiraSeen>, testCase: string | null, stories: string[]): Omit<JiraItem, 'url'>[] {
  const i = seenAs(seen, testCase), have = new Set(stories.map(s => s.trim().toUpperCase()));
  return i?.found ? (i.linked || []).filter(l => !have.has(l.key)) : [];
}

/** A whole key, meant as it stands: Jira's own, or a test case of Zephyr's. */
/** A test case of Zephyr ("TT-T12"): never an issue of Jira, so Jira is not asked about it. */
export const isCaseKey = (t: string | null | undefined) => /^[A-Za-z][A-Za-z0-9_]*-[Tt]\d{1,9}$/.test((t || '').trim());
export const isWholeKey = (t: string) => isIssueKey(t) || isCaseKey(t);
export interface Choice { key: string; item: JiraItem | null }
/** What can be chosen for what is typed. Words are never a key by themselves: only when that line is chosen. */
export const choicesFor = (q: string, items: JiraItem[]): Choice[] => isCaseKey(q) ? [] : [...items.map(item => ({ key: item.key, item })), ...(q && !isWholeKey(q) && q.length <= 60 ? [{ key: q, item: null }] : [])];
/** What Enter takes: what is marked; else a whole key as typed; else nothing. `null` while the answer to what is typed is not there. */
// A Zephyr key typed in full is taken as it is: what Jira found by its words is something else.
export const enterTakes = (q: string, choices: Choice[] | null, at: number): string | null => (isCaseKey(q) ? q.trim() : choices && choices[at] ? choices[at].key : isWholeKey(q) ? q.trim() : null);
/** What leaving the box takes: a whole key, and nothing a person only looked for. */
export const leavingTakes = (q: string, choices: Choice[] | null): string | null => (!isWholeKey(q) ? null : isCaseKey(q) ? q.trim() : choices?.[0]?.item && choices.length === 1 ? choices[0].key : q.trim());
/** The space of a key ("TT" of "TT-12"), or null. */
export const spaceOfKey = (k: string | null | undefined): string | null => (isIssueKey(k) ? k!.trim().toUpperCase().slice(0, k!.trim().lastIndexOf('-')) : null);

/**
 * What became of a failed run of a batch whose starter asked for Jira bugs (backend
 * services/jiraAutoBugService.js marks each run): a bug and its key, the bug of the same failure or
 * cause, or why none. null: not looked at yet.
 */
export function batchBugWords(mark: string | null | undefined): { text: string; key?: string } | null {
  if (!mark) return null;
  const at = mark.indexOf(':'), what = at < 0 ? mark : mark.slice(0, at), key = at < 0 ? '' : mark.slice(at + 1);
  if (what === 'MADE' && isIssueKey(key)) return { text: 'Jira bug', key };
  if (what === 'DUPLICATE' && isIssueKey(key)) return { text: 'Same failure as Jira bug', key };
  if (what === 'SAME_AS' && isIssueKey(key)) return { text: 'Same cause as Jira bug', key };
  if (what === 'STILL_OPEN' && isIssueKey(key)) return { text: 'Already reported, still open in Jira:', key };
  if (what === 'NOT_A_FAILURE') return { text: 'No Jira bug: not a real failure (the site refused the browser, nothing was checked, or it did not start)' };
  if (what === 'BATCH_FULL') return { text: 'No Jira bug: at most 10 are made from one batch. Open the run to report it.' };
  if (what === 'TEST_FULL') return { text: 'No Jira bug: this test already names 50 bugs.' };
  if (what === 'NOT_MADE') return { text: 'No Jira bug: Jira did not take it. Open the run to report it.' };
  return null;
}
