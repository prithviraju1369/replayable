// Jira's rules that need no database and no network: the rights we ask for, what becomes of
// what a person types in the search box, how an answer of Jira reads here.
// A key of Jira's own ("WEB-3"). "WEB-T3" is how Zephyr names a test case: Jira knows none by it.
export const isIssueKey = (k) => typeof k === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,19}-\d{1,9}$/.test(k);

// The smallest rights every call needs, counted from Atlassian's own description of its API
// (releases 2 and 3). None can delete or manage anything: the two usual rights, read:jira-work
// and write:jira-work, would let us delete issues.
export const READS = ['application-role', 'avatar', 'field-configuration', 'field.default-value', 'field.option', 'field', 'group', 'issue-details', 'issue-link-type', 'issue-meta', 'issue-security-level', 'issue-type-hierarchy', 'issue-type', 'issue.changelog', 'issue.remote-link', 'issue.vote', 'issue', 'permission', 'project-category', 'project-version', 'project.component', 'project.property', 'project', 'status', 'user', 'attachment', 'comment.property', 'comment', 'instance-configuration', 'project-role'].map(s => `read:${s}:jira`);
export const WRITES = ['attachment', 'comment.property', 'comment', 'issue-link', 'issue.remote-link', 'issue'].map(s => `write:${s}:jira`);
export const SCOPES = [...READS, ...WRITES, 'offline_access'];
/** Without these nothing here works; the others are said where they are missing. */
export const NEEDED = ['read:issue:jira', 'read:issue-details:jira', 'read:project:jira', 'read:status:jira', 'read:issue-type:jira'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Only a text is a text: of anything else Jira might answer, nothing is shown.
const plain = (v, n) => (typeof v === 'string' ? v : '').slice(0, 4000).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** The sites Atlassian says the token may reach, those of Jira that can be opened. */
export function sitesOf(answer) {
  return (Array.isArray(answer) ? answer : []).flatMap(s => {
    if (!s || typeof s.id !== 'string' || typeof s.url !== 'string' || !UUID.test(s.id) || !Array.isArray(s.scopes) || !NEEDED.every(n => s.scopes.includes(n))) return [];
    let u; try { u = new URL(s.url); } catch { return []; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(u.hostname)) return [];
    return [{ id: s.id.toLowerCase(), url: u.origin, name: plain(s.name, 200) || u.hostname }];
  }).slice(0, 50);
}

/** Where a person is sent to agree. */
export function authorizeUrl(base, { clientId, redirectUri, state }) {
  const u = new URL('/authorize', base);
  for (const [k, v] of Object.entries({ audience: 'api.atlassian.com', client_id: clientId, scope: SCOPES.join(' '), redirect_uri: redirectUri, state, response_type: 'code', prompt: 'consent' })) u.searchParams.set(k, v);
  return u.href;
}

// What is typed becomes words of letters and digits, or a key of Jira's own form. Nothing else of
// it reaches the query: no quote, no operator, no function.
/** → JQL, or null when there is nothing to look for yet */
export function searchJql(text) {
  const t = plain(text, 200);
  const key = t.replace(/\s+/g, '').toUpperCase();
  if (isIssueKey(key)) return `issuekey = "${key}"`;
  const words = (t.match(/[\p{L}\p{N}]+/gu) || []).slice(0, 8).map(w => w.slice(0, 40));
  if (words.join('').length < 2) return null;
  return `${words.map(w => `summary ~ "${w}*"`).join(' AND ')} ORDER BY updated DESC`;
}

export const FIELDS = ['summary', 'status', 'issuetype'];
const brief = (i) => ({ key: i.key, title: plain(i.fields?.summary, 255), type: plain(i.fields?.issuetype?.name, 60), status: plain(i.fields?.status?.name, 60), done: i.fields?.status?.statusCategory?.key === 'done' });

/** An issue as the pages show it, or null for something that is none. */
export function itemOf(issue, siteUrl) {
  return issue && typeof issue === 'object' && isIssueKey(issue.key) ? { ...brief(issue), url: `${siteUrl}/browse/${issue.key}` } : null;
}
/** What is linked to a test case by a link about testing: the stories it may belong to. */
export function linkedTo(issue) {
  const seen = new Set(), list = issue?.fields?.issuelinks;
  return (Array.isArray(list) ? list.slice(0, 500) : []).flatMap(l => {
    const other = l?.inwardIssue || l?.outwardIssue;
    if (!other || !isIssueKey(other.key) || seen.has(other.key) || !/test/i.test([l.type?.name, l.type?.inward, l.type?.outward].map(x => plain(x, 60)).join(' '))) return [];
    seen.add(other.key); return [brief(other)];
  }).slice(0, 5);
}

/** The keys a page asks about: Jira's own form, each once. */
export const keysOf = (list, most = 100) => [...new Set((Array.isArray(list) ? list : typeof list === 'string' ? list.split(',') : []).slice(0, 1000).map(k => (typeof k === 'string' ? k.trim().toUpperCase() : '')).filter(isIssueKey))].slice(0, most);

/**
 * Plain text as Atlassian's document format: one paragraph a line, every character as it is. Nothing
 * in it becomes a link, a mark or a mention, whatever it holds.
 */
export function adfOf(text, most = 30_000) {
  const lines = String(text ?? '').slice(0, most).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').split('\n').slice(0, 2000);
  return { type: 'doc', version: 1, content: lines.map(l => (l.trim() ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph', content: [] })) };
}

/** Does this answer of Atlassian to a renewal say that the refresh token itself is over? Anything else (a wrong secret of ours, a wrong turn on the way) is not the person's connection ending. */
export function saysOver(status, data) {
  if (![400, 401, 403].includes(status) || !data || typeof data !== 'object') return false;
  const error = plain(data.error, 60), why = plain(data.error_description, 300);
  return error === 'invalid_grant' || (error === 'unauthorized_client' && /refresh.?token/i.test(why));
}
