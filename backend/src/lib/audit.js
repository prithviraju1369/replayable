// The audit log's rules, with no database: the list of recorded actions, what each may
// keep in `details`, how an event reads in plain words, and the CSV form.
// services/auditService.js writes and reads the rows; routes/auditLog.js serves them.
//
// What is never here: a secret. An action declares the few short facts it keeps (`fields`);
// anything else handed to the recorder is dropped, a field can only be a short text, a
// number, a yes/no or a list of names, and no field may be named like a secret value. So a
// saved key is "the AI key was saved", a variable is its NAME, a webhook is "saved".

const ROLE = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' };
const role = (r) => ROLE[r] || r || 'a role';
// As Settings names the kinds of key (review round three, D9: "CI pipeline" and "runner" were the technical words).
const KEY_KIND = { org: 'full access', ci: 'pipeline key', worker: 'computer key', legacy: 'legacy' };
const AI_ANALYSIS = { off: 'off', failures: 'failed runs only', all: 'every run' };
const SIGN_IN = { password: 'with a password', google: 'with Google', app: 'in the desktop app or the recorder', switch: 'by switching workspace', invitation: 'by accepting an invitation' };
const named = (e, fallback) => (e.target?.name ? `"${e.target.name}"` : fallback);
const list = (v) => (Array.isArray(v) && v.length ? v.join(', ') : '');
const fromTo = (d, show = (v) => `"${v}"`) => (d.from != null && d.to != null ? ` from ${show(d.from)} to ${show(d.to)}` : d.to != null ? ` to ${show(d.to)}` : '');
const PLACEHOLDER_KIND = { date: 'a date', random_number: 'a random number', random_letters: 'random letters', unique_email: 'a new email address', unique_text: 'a new text', timestamp: 'the time of the run' };

// field type: 's' short text, 'n' number, 'b' yes/no, 'names' a list of names, or a list of
// the only words the field may hold.
// { group, label (for the filter), fields, say(event) → one sentence }
export const ACTIONS = {
  'auth.signed_in': { group: 'Sign-in', label: 'Signed in', fields: { method: 's', client: 's' },
    say: (e) => `Signed in ${SIGN_IN[e.details.method] || ''}`.trim() },
  'auth.sign_in_failed': { group: 'Sign-in', label: 'Sign-in failed', fields: { method: 's', reason: 's' },
    say: (e) => `A sign-in to ${e.target?.name || 'an account'} was refused: wrong password` },

  // A person about their own account (routes/auth.js). Never the password, never the reason's words.
  'account.password_changed': { group: 'Own account', label: 'Password changed', fields: {}, say: () => 'Changed their own password; their other sessions were signed out' },
  'account.deletion_requested': { group: 'Own account', label: 'Account deletion asked for', fields: { reasonGiven: 'b', onlyOwner: 'b' },
    say: (e) => `Asked support to delete their account${e.details.onlyOwner ? ' and this workspace, of which they are the only owner' : ''}. Nothing was deleted by the app` },
  'account.deletion_withdrawn': { group: 'Own account', label: 'Account deletion request withdrawn', fields: {}, say: () => 'Withdrew their request to delete their account. Nothing was deleted by the app' },

  'organization.created': { group: 'Workspace', label: 'Workspace created', fields: {}, say: (e) => `Created the workspace ${named(e, '')}`.trim() },
  'organization.renamed': { group: 'Workspace', label: 'Workspace renamed', fields: { from: 's', to: 's' }, say: (e) => `Renamed the workspace${fromTo(e.details)}` },

  'member.invited': { group: 'People', label: 'Person invited', fields: { role: 's', emailed: 'b' }, say: (e) => `Invited ${e.target?.name || 'someone'} as ${role(e.details.role)}` },
  'member.invitation_revoked': { group: 'People', label: 'Invitation withdrawn', fields: { role: 's' }, say: (e) => `Withdrew the invitation of ${e.target?.name || 'someone'}` },
  'member.joined': { group: 'People', label: 'Person joined', fields: { role: 's' }, say: (e) => `Joined the workspace as ${role(e.details.role)}` },
  'member.role_changed': { group: 'People', label: 'Role changed', fields: { from: 's', to: 's' }, say: (e) => `Changed the role of ${e.target?.name || 'a person'}${fromTo(e.details, role)}` },
  'member.removed': { group: 'People', label: 'Person removed', fields: { role: 's' }, say: (e) => `Removed ${e.target?.name || 'a person'} from the workspace` },

  'api_key.created': { group: 'API keys', label: 'API key created', fields: { kind: 's' }, say: (e) => `Created the API key ${named(e, '')} (${KEY_KIND[e.details.kind] || e.details.kind || 'key'})` },
  'api_key.revoked': { group: 'API keys', label: 'API key revoked', fields: { kind: 's' }, say: (e) => `Revoked the API key ${named(e, '')}`.trim() },

  'app.approved': { group: 'Connected apps', label: 'App connected', fields: { returnsTo: 's' }, say: (e) => `Allowed the app ${named(e, '')} to connect`.replace('  ', ' ') },
  'app.removed': { group: 'Connected apps', label: 'App removed', fields: { connectedBy: 's' }, say: (e) => `Removed the connected app ${named(e, '')}`.trim() },

  'jira.connected': { group: 'Connected apps', label: 'Jira connected', fields: { site: 's' }, say: (e) => `Connected their Jira account${e.details.site ? ` (${e.details.site})` : ''}` },
  'jira.disconnected': { group: 'Connected apps', label: 'Jira disconnected', fields: {}, say: () => 'Disconnected their Jira account' },
  'jira.site_removed': { group: 'Connected apps', label: 'Jira site removed', fields: {}, say: (e) => `Removed the Jira site ${named(e, '')} and everybody's connection to it`.replace('  ', ' ') },
  'jira.lines_on': { group: 'Connected apps', label: 'Jira story lines on', fields: { spaces: 'names' }, say: (e) => `Turned on the result line on stories in Jira, written as them${list(e.details.spaces) ? ` (spaces ${list(e.details.spaces)})` : ''}` },
  'jira.bug_created': { group: 'Connected apps', label: 'Bug made in Jira', fields: { bug: 's' }, say: (e) => `Made the bug ${e.details.bug || ''} in Jira from a failed run of ${e.target?.name || 'a test'}`.replace('  ', ' ') },
  'zephyr.connected': { group: 'Connected apps', label: 'Zephyr connected', fields: { region: 's' }, say: (e) => `Gave the workspace's Zephyr key${e.details.region ? ` (${String(e.details.region).toUpperCase()})` : ''}: finished batches go to Zephyr` },
  'zephyr.projects': { group: 'Connected apps', label: 'Zephyr projects chosen', fields: { projects: 'names' }, say: (e) => `Chose the Zephyr projects results go to${list(e.details.projects) ? `: ${list(e.details.projects)}` : ''}` },
  'zephyr.disconnected': { group: 'Connected apps', label: 'Zephyr disconnected', fields: {}, say: () => 'Took away the Zephyr key: no more results go to Zephyr' },
  'jira.autobugs_on': { group: 'Connected apps', label: 'Automatic Jira bugs on', fields: { space: 's' }, say: (e) => `Turned on bugs made by themselves from failed runs${e.details.space ? `, in ${e.details.space}` : ''}, as them` },
  'jira.autobugs_off': { group: 'Connected apps', label: 'Automatic Jira bugs off', fields: {}, say: () => 'Turned off bugs made by themselves from failed runs' },
  'jira.batch_bugs': { group: 'Connected apps', label: 'Jira bugs asked for a batch', fields: { space: 's' }, say: (e) => `Started a batch and asked for a Jira bug for each failed test${e.details.space ? `, in ${e.details.space}` : ''}, as them` },
  'jira.schedule_bugs': { group: 'Connected apps', label: 'Jira bugs asked for a scheduled test', fields: { space: 's' }, say: (e) => `Asked for a Jira bug when a scheduled run of this test fails${e.details.space ? `, in ${e.details.space}` : ''}, as them` },
  'jira.lines_off': { group: 'Connected apps', label: 'Jira story lines off', fields: {}, say: () => 'Turned off the result line on stories in Jira' },

  'settings.slack_changed': { group: 'Settings', label: 'Slack settings changed', fields: { webhook: ['saved', 'removed'], notify: ['failures', 'all'] },
    say: (e) => [e.details.webhook === 'saved' ? 'Saved the Slack webhook' : e.details.webhook === 'removed' ? 'Removed the Slack webhook' : null,
      e.details.notify ? `${e.details.webhook ? 'set' : 'Set'} Slack messages to ${e.details.notify === 'all' ? 'every finished run' : 'failures only'}` : null].filter(Boolean).join(' and ') || 'Changed the Slack settings' },
  'settings.ai_key_saved': { group: 'Settings', label: 'AI key saved', fields: { provider: 's' }, say: (e) => `Saved the ${e.details?.provider === 'anthropic' ? 'Claude' : e.details?.provider === 'google' ? 'Gemini' : 'OpenAI'} key` },
  'settings.ai_key_removed': { group: 'Settings', label: 'AI key removed', fields: { provider: 's' }, say: (e) => `Removed the ${e.details?.provider === 'anthropic' ? 'Claude' : e.details?.provider === 'google' ? 'Gemini' : 'OpenAI'} key` },
  'settings.ai_analysis_changed': { group: 'Settings', label: 'AI analysis default changed', fields: { from: 's', to: 's' },
    say: (e) => `Changed automatic AI analysis${fromTo(e.details, (v) => AI_ANALYSIS[v] || v)}` },
  'settings.ai_limits_changed': { group: 'Settings', label: 'AI limits changed', fields: { stepCap: 'n', monthlyRunCap: 'n', monthlyTokenCap: 'n', cleared: 'names', claudeModel: 's', defaultModel: 's' }, say: (e) => (e.details?.defaultModel ? `Made ${e.details.defaultModel} Ask Replayable's default model` : e.details?.claudeModel ? `Chose ${e.details.claudeModel} for Ask Replayable` : 'Changed the limits of Ask Replayable') },
  'settings.browserstack_saved': { group: 'Settings', label: 'BrowserStack account saved', fields: {}, say: () => 'Saved the BrowserStack account' },
  'settings.browserstack_removed': { group: 'Settings', label: 'BrowserStack account removed', fields: {}, say: () => 'Removed the BrowserStack account' },

  // Single sign-on (routes/sso.js). The issuer and the domain, never the client secret.
  'sso.provider_saved': { group: 'Single sign-on', label: 'Identity provider saved', fields: { issuer: 's', secretReplaced: 'b' },
    say: (e) => `Saved the identity provider${e.details.issuer ? ` ${e.details.issuer}` : ''} for single sign-on${e.details.secretReplaced ? ', with a new client secret' : ''}` },
  'sso.provider_removed': { group: 'Single sign-on', label: 'Identity provider removed', fields: { issuer: 's' }, say: (e) => `Removed the identity provider${e.details.issuer ? ` ${e.details.issuer}` : ''}: single sign-on is off` },
  'sso.required_on': { group: 'Single sign-on', label: 'Single sign-on required', fields: {}, say: () => 'Made single sign-on required for this workspace' },
  'sso.required_off': { group: 'Single sign-on', label: 'Single sign-on no longer required', fields: {}, say: () => 'Stopped requiring single sign-on for this workspace' },
  'sso.domain_added': { group: 'Single sign-on', label: 'Email domain added', fields: {}, say: (e) => `Added the email domain ${e.target?.name || ''} for single sign-on`.replace('  ', ' ') },
  'sso.domain_verified': { group: 'Single sign-on', label: 'Email domain verified', fields: {}, say: (e) => `Verified the email domain ${e.target?.name || ''}`.trim() },
  'sso.domain_removed': { group: 'Single sign-on', label: 'Email domain removed', fields: {}, say: (e) => `Removed the email domain ${e.target?.name || ''}`.trim() },

  'saved_batch.created': { group: 'Projects and tests', label: 'Saved batch created', fields: {}, say: (e) => `Saved the batch ${named(e, '')}`.trim() },
  'saved_batch.changed': { group: 'Projects and tests', label: 'Saved batch changed', fields: {}, say: (e) => `Changed the saved batch ${named(e, '')}`.trim() },
  'saved_batch.deleted': { group: 'Projects and tests', label: 'Saved batch deleted', fields: {}, say: (e) => `Deleted the saved batch ${named(e, '')}`.trim() },
  'project.created': { group: 'Projects and tests', label: 'Project created', fields: {}, say: (e) => `Created the project ${named(e, '')}`.trim() },
  'project.renamed': { group: 'Projects and tests', label: 'Project renamed', fields: { from: 's', to: 's' }, say: (e) => (e.details.from ? `Renamed the project "${e.details.from}" to ${named(e, 'a new name')}` : `Renamed the project ${named(e, '')}`) },
  'project.deleted': { group: 'Projects and tests', label: 'Project deleted', fields: { tests: 'n' },
    say: (e) => `Deleted the project ${named(e, '')}${e.details.tests ? ` with ${e.details.tests} ${e.details.tests === 1 ? 'test' : 'tests'}` : ''}` },
  'project.request_headers_changed': { group: 'Projects and tests', label: 'Request headers changed', fields: { added: 'names', removed: 'names' },
    say: (e) => `${e.details.removed?.length ? `Removed the request header ${list(e.details.removed)} from` : `Set the request header ${list(e.details.added)} on`} the project ${named(e, '')}`.trim() },
  // What changed about the project's Figma connection: `access` 'saved' / 'removed' for the token,
  // 'set' / 'removed' for the file. Never the token, never the file's key.
  'project.figma_changed': { group: 'Projects and tests', label: 'Figma connection changed', fields: { access: ['saved', 'removed'], file: ['set', 'removed'] },
    say: (e) => {
      const parts = [];
      if (e.details.access) parts.push(e.details.access === 'saved' ? 'saved a Figma token' : 'removed the Figma token');
      if (e.details.file) parts.push(e.details.file === 'set' ? 'set the Figma file' : 'removed the Figma file');
      const text = `${parts.join(' and ') || 'changed the Figma connection'} ${e.details.access === 'removed' && !e.details.file ? 'of' : 'for'} the project ${named(e, '')}`.trim();
      return text.charAt(0).toUpperCase() + text.slice(1);
    } },
  'test.deleted': { group: 'Projects and tests', label: 'Test deleted', fields: { project: 's', bulk: 'b' }, say: (e) => `Deleted the test ${named(e, '')}`.trim() },
  'run.deleted': { group: 'Projects and tests', label: 'Run deleted', fields: { status: 's' }, say: (e) => `Deleted a run of the test ${named(e, '')}`.trim() },
  'test.links_changed': { group: 'Projects and tests', label: 'Links of a test changed', fields: { testCase: 's', stories: 'n', bugs: 'n' },
    say: (e) => `Changed what the test ${named(e, '')} is linked to: ${e.details.testCase ? `test case ${e.details.testCase}` : 'no test case'}, ${e.details.stories || 0} ${e.details.stories === 1 ? 'story' : 'stories'}, ${e.details.bugs || 0} open ${e.details.bugs === 1 ? 'bug' : 'bugs'}`.trim() },
  'test.secret_replaced': { group: 'Projects and tests', label: 'Recorded secret replaced', fields: { variable: 's' }, say: (e) => `Replaced the recorded secret ${e.details.variable || ''} of the test ${named(e, '')}`.replace('  ', ' ').trim() },

  'environment.created': { group: 'Environments and data', label: 'Environment created', fields: { copiedFrom: 's' },
    say: (e) => `Created the environment ${named(e, '')}${e.details.copiedFrom ? ` as a copy of "${e.details.copiedFrom}"` : ''}` },
  'environment.renamed': { group: 'Environments and data', label: 'Environment renamed', fields: { from: 's', to: 's' }, say: (e) => (e.details.from ? `Renamed the environment "${e.details.from}" to ${named(e, 'a new name')}` : `Renamed the environment ${named(e, '')}`) },
  'environment.deleted': { group: 'Environments and data', label: 'Environment deleted', fields: { variables: 'names' }, say: (e) => `Deleted the environment ${named(e, '')}`.trim() },
  'environment.variable_set': { group: 'Environments and data', label: 'Variable set', fields: { variable: 's', isSecret: 'b', isNew: 'b' },
    say: (e) => `${e.details.isNew ? 'Added' : 'Changed'} the ${e.details.isSecret ? 'secret ' : ''}variable ${e.details.variable || ''} on the environment ${named(e, '')}`.trim() },
  'environment.variable_changed': { group: 'Environments and data', label: 'Variable renamed or made secret', fields: { variable: 's', renamedTo: 's', madeSecret: 'b' },
    say: (e) => ([e.details.renamedTo ? `Renamed the variable ${e.details.variable || ''} to ${e.details.renamedTo}` : null, e.details.madeSecret ? `${e.details.renamedTo ? 'and made it' : `Made the variable ${e.details.variable || ''}`} secret` : null]
      .filter(Boolean).join(' ') || 'Changed a variable').concat(` on the environment ${named(e, '')}`).trim() },
  'environment.variable_deleted': { group: 'Environments and data', label: 'Variable deleted', fields: { variable: 's' }, say: (e) => `Deleted the variable ${e.details.variable || ''} from the environment ${named(e, '')}`.trim() },
  // Page elements (routes/pageElements.js): the name and how many tests, never a selector.
  'element.changed': { group: 'Projects and tests', label: 'Page element changed', fields: { tests: 'n', separate: 'b' }, say: (e) => `Changed the page element ${named(e, '')} in ${e.details.tests || 0} ${e.details.tests === 1 ? 'test' : 'tests'}${e.details.separate ? ' only' : ''}` },
  'element.joined': { group: 'Projects and tests', label: 'Page elements joined', fields: { tests: 'n', joined: 's' }, say: (e) => `Joined the page element ${e.details.joined ? `"${e.details.joined}"` : ''} into ${named(e, '')}`.replace('  ', ' ') },
  'element.deleted': { group: 'Projects and tests', label: 'Page element deleted', fields: {}, say: (e) => `Deleted the page element ${named(e, '')}`.trim() },
  // Dynamic placeholders (routes/dynamicPlaceholders.js): the name and the kind, never a value made.
  'placeholder.created': { group: 'Environments and data', label: 'Placeholder created', fields: { kind: 's' }, say: (e) => `Created the placeholder ${e.target?.name || ''}${PLACEHOLDER_KIND[e.details.kind] ? ` (${PLACEHOLDER_KIND[e.details.kind]})` : ''}`.replace('  ', ' ').trim() },
  'placeholder.changed': { group: 'Environments and data', label: 'Placeholder changed', fields: { kind: 's', renamedFrom: 's' }, say: (e) => (e.details.renamedFrom ? `Renamed the placeholder ${e.details.renamedFrom} to ${e.target?.name || 'a new name'}` : `Changed the placeholder ${e.target?.name || ''}`.trim()) },
  'placeholder.deleted': { group: 'Environments and data', label: 'Placeholder deleted', fields: { usedBy: 'n' }, say: (e) => `Deleted the placeholder ${e.target?.name || ''}${e.details.usedBy ? `, still written in ${e.details.usedBy} ${e.details.usedBy === 1 ? 'test' : 'tests'}` : ''}`.replace('  ', ' ').trim() },
  'dataset.deleted': { group: 'Environments and data', label: 'Dataset deleted', fields: { rows: 'n' }, say: (e) => `Deleted the dataset ${named(e, '')}${e.details.rows ? ` with ${e.details.rows} ${e.details.rows === 1 ? 'row' : 'rows'}` : ''}` },

  'data.exported': { group: 'Exports', label: 'Data exported', fields: { projects: 'n', tests: 'n', environments: 'n', datasets: 'n', format: 's' },
    say: (e) => {
      const d = e.details, parts = [['project', d.projects], ['test', d.tests], ['environment', d.environments], ['dataset', d.datasets]].filter(([, n]) => n > 0).map(([w, n]) => `${n} ${w}${n === 1 ? '' : 's'}`);
      return e.target?.name ? `Exported the steps of the test "${e.target.name}"` : `Exported ${parts.join(', ') || 'data'}`;
    } },
  'code.imported': { group: 'Projects and tests', label: 'Tests brought from code', fields: { added: 'n', updated: 'n', kept: 'n' }, say: (e) => `Brought tests from code into ${named(e, 'a project')}: ${e.details.added ?? 0} added, ${e.details.updated ?? 0} updated` },
  'code.values_entered': { group: 'Projects and tests', label: 'Values of tests from code entered', fields: { names: 'names' }, say: (e) => `Entered the values of ${list(e.details.names) || 'tests from code'} in ${named(e, 'a project')}` },
  'data.imported': { group: 'Projects and tests', label: 'Data imported', fields: { projects: 'n', tests: 'n', environments: 'n', datasets: 'n' },
    say: (e) => {
      const d = e.details, parts = [['project', d.projects], ['test', d.tests], ['environment', d.environments], ['dataset', d.datasets]].filter(([, n]) => n > 0).map(([w, n]) => `${n} ${w}${n === 1 ? '' : 's'}`);
      return `Imported ${parts.join(', ') || 'a file'} from an export file`;
    } },
  'audit_log.exported': { group: 'Exports', label: 'Audit log exported', fields: { rows: 'n' }, say: (e) => `Exported the audit log (${e.details.rows ?? 0} ${e.details.rows === 1 ? 'entry' : 'entries'})` },
};

export const ACTION_NAMES = Object.keys(ACTIONS);
// A field holds a fact about the change, never the thing that changed.
export const FORBIDDEN_FIELD = /(value|token|password|passwd|apikey|accesskey|credential|url)$|^(secret|key)$/i;

const MAX_TEXT = 200;
const text = (v, max = MAX_TEXT) => {
  if (v == null) return null;
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

// Only the declared fields of the action, each cut to its type. Unknown action: nothing.
export function cleanDetails(action, details) {
  const fields = ACTIONS[action]?.fields;
  const out = {};
  if (!fields || !details || typeof details !== 'object') return out;
  for (const [name, type] of Object.entries(fields)) {
    const v = details[name];
    if (v === undefined || v === null) continue;
    if (type === 's') { const s = typeof v === 'string' || typeof v === 'number' ? text(v) : null; if (s != null) out[name] = s; }
    else if (type === 'n') { const n = Number(v); if (Number.isFinite(n)) out[name] = n; }
    else if (type === 'b') { if (typeof v === 'boolean') out[name] = v; }
    else if (Array.isArray(type)) { if (type.includes(v)) out[name] = v; }
    else if (type === 'names') { if (Array.isArray(v)) out[name] = v.filter(x => typeof x === 'string').map(x => text(x, 100)).filter(Boolean).slice(0, 50); }
  }
  return out;
}

export function cleanTarget(target) {
  if (!target || typeof target !== 'object') return { type: null, id: null, name: null };
  return { type: text(target.type, 40), id: text(target.id, 80), name: text(target.name, 300) };
}

// Who did it, from the request's credential. `lookups` holds what only the database knows
// (the key's name, the app's name, the person's address); see auditService.actorFor.
export function actorOf(auth, lookups = {}) {
  if (!auth) return { type: 'system', userId: null, email: null, label: 'Replayable', kind: null };
  if (auth.type === 'user') return { type: 'user', userId: auth.userId || null, email: text(lookups.email || auth.email, 320), label: null, kind: null };
  if (auth.type === 'apikey' && auth.kind === 'mcp') return { type: 'app', userId: auth.forUserId || null, email: text(lookups.email, 320), label: text(lookups.appName) || 'A connected app', kind: null };
  if (auth.type === 'apikey') return { type: 'api_key', userId: null, email: null, label: text(lookups.keyName) || 'An API key', kind: text(auth.kind, 20) };
  if (auth.type === 'legacy') return { type: 'api_key', userId: null, email: null, label: 'Legacy server key', kind: 'legacy' };
  return { type: 'system', userId: null, email: null, label: 'Replayable', kind: null };
}

export function actorName(actor) {
  if (!actor) return 'Replayable';
  if (actor.type === 'user') return actor.email || 'A person';
  if (actor.type === 'app') return `${actor.label || 'A connected app'}${actor.email ? ` (for ${actor.email})` : ''}`;
  if (actor.type === 'api_key') return `API key "${actor.label || 'unnamed'}"`;
  if (actor.type === 'anonymous') return 'Somebody not signed in';
  return actor.label || 'Replayable';
}

// One sentence for an event, in plain words. Never throws: an event of an action this
// version does not know reads as its name.
export function describe(event) {
  const known = ACTIONS[event?.action];
  if (!known) return String(event?.action || 'Unknown event');
  try { return known.say({ ...event, details: event.details || {}, target: event.target || {} }).replace(/\s+/g, ' ').trim(); }
  catch { return known.label; }
}

// A row of the table as the API returns it.
export function toEvent(row) {
  const event = {
    id: String(row.id), at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    actor: { type: row.actor_type, userId: row.actor_user_id || null, email: row.actor_email || null, label: row.actor_label || null, kind: row.actor_kind || null },
    action: row.action, actionLabel: ACTIONS[row.action]?.label || row.action, group: ACTIONS[row.action]?.group || 'Other',
    target: { type: row.target_type || null, id: row.target_id || null, name: row.target_name || null },
    details: row.details || {}, ip: row.ip || null,
  };
  event.who = actorName(event.actor);
  event.summary = describe(event);
  return event;
}

// The actions for the page's filter, grouped.
export function actionCatalog() {
  const groups = new Map();
  for (const [name, a] of Object.entries(ACTIONS)) {
    if (!groups.has(a.group)) groups.set(a.group, []);
    groups.get(a.group).push({ name, label: a.label });
  }
  return [...groups.entries()].map(([group, actions]) => ({ group, prefix: actions[0].name.split('.')[0], actions }));
}

// ---- the list's filters -----------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)~(\d{1,18})$/;
const bad = (message) => Object.assign(new Error(message), { status: 400, code: 'BAD_FILTER' });

function instant(value, name, { endOfDay = false } = {}) {
  const s = String(value).trim();
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const d = new Date(dayOnly ? `${s}T00:00:00.000Z` : s);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s) || Number.isNaN(d.getTime())) throw bad(`${name} must be a date or a date and time (2026-11-14 or 2026-11-14T09:30:00Z)`);
  if (dayOnly && endOfDay) d.setUTCDate(d.getUTCDate() + 1);
  return { at: d.toISOString(), exclusive: dayOnly && endOfDay };
}

// Pure: the filters of a request → { where: [sql with $n], params } after `org_id = $1`.
// `before` is the cursor a page answers with (`next`), or a plain date and time.
export function buildFilter({ before, actor, action, from, to } = {}, firstParam = 2) {
  const where = [], params = [];
  const p = (v) => { params.push(v); return `$${firstParam + params.length - 1}`; };
  if (before != null && before !== '') {
    const m = CURSOR.exec(String(before));
    if (m) where.push(`(created_at, id) < (${p(m[1])}::timestamptz, ${p(m[2])}::bigint)`);
    else where.push(`created_at < ${p(instant(before, 'before').at)}::timestamptz`);
  }
  if (actor != null && String(actor).trim() !== '') {
    const a = String(actor).trim().slice(0, 200);
    if (UUID.test(a)) where.push(`actor_user_id = ${p(a)}::uuid`);
    else { const like = p(`%${a.replace(/[\\%_]/g, '\\$&')}%`); where.push(`(actor_email ILIKE ${like} OR actor_label ILIKE ${like})`); }
  }
  if (action != null && String(action).trim() !== '') {
    const a = String(action).trim();
    if (!/^[a-z_]{1,40}(\.[a-z_]{1,40})?$/.test(a)) throw bad('action must be the name of an action (member.invited) or of a group (member)');
    if (a.includes('.')) where.push(`action = ${p(a)}`);
    else where.push(`action LIKE ${p(`${a}.%`)}`);
  }
  if (from != null && from !== '') where.push(`created_at >= ${p(instant(from, 'from').at)}::timestamptz`);
  if (to != null && to !== '') { const t = instant(to, 'to', { endOfDay: true }); where.push(`created_at ${t.exclusive ? '<' : '<='} ${p(t.at)}::timestamptz`); }
  return { where, params };
}

// ---- CSV ---------------------------------------------------------------------------------

export const CSV_COLUMNS = ['When (UTC)', 'Who', 'Kind of sign-in', 'Action', 'What happened', 'On', 'Name', 'Id', 'Details', 'IP address'];
const ACTOR_KIND = { user: 'Person', api_key: 'API key', app: 'Connected app', system: 'Replayable', anonymous: 'Not signed in' };

// A cell a spreadsheet would run as a formula is made text; quotes are doubled.
export function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(event) {
  const details = event.details && Object.keys(event.details).length ? JSON.stringify(event.details) : '';
  return [event.at, event.who, ACTOR_KIND[event.actor?.type] || event.actor?.type || '', event.action, event.summary,
    event.target?.type || '', event.target?.name || '', event.target?.id || '', details, event.ip || ''].map(csvCell).join(',');
}

// ---- how long rows are kept --------------------------------------------------------------

// As long as results are kept (KEEP_RESULTS_DAYS), and never less than a year. null = kept.
export const AUDIT_MIN_KEEP_DAYS = 365;
export function auditKeepDays(caps) {
  const results = caps?.keep?.results ?? null;
  return results == null ? null : Math.max(Number(results) || 0, AUDIT_MIN_KEEP_DAYS);
}
