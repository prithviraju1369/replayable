import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import {
  fetchMembers, setMemberRole, removeMember, fetchInvitations, createInvitation, revokeInvitation,
  fetchApiKeys, createApiKey, revokeApiKey, renameOrg, createOrg, fetchAuthConfig, roleLabel, ROLE_LABEL,
  updateProfile, changePassword, requestAccountDeletion, fetchAccountDeletionRequest, withdrawAccountDeletion, storeSession,
} from '../lib/auth';
import { desktop } from '../lib/desktop';
import { apiFetch } from '../lib/api';
import type { Member, Invitation, ApiKey } from '../types';
import { UsageSection, fetchWorkspaceUsage, type WorkspaceUsage } from '../components/UsageSection';
import { AgentSettingsSection } from '../components/AgentSettingsSection';
import { BrowserStackSettingsSection } from '../components/BrowserStackSettingsSection';
import { ConnectedAppsSection } from '../components/ConnectedAppsSection';
import { JiraSettingsSection } from '../components/JiraSettingsSection';
import { ZephyrSettingsSection } from '../components/ZephyrSettingsSection';
import { SsoSettingsSection } from '../components/SsoSettingsSection';
import { NotificationsSection } from '../components/NotificationsSection';
import { DateTime, formatNumber, formatDay } from '../ui/format';
import { usePageTitle, Page, Select } from '../ui';
import { useConfirm } from '../ui/confirm';
import { toastError } from '../lib/planToast';

const input = 'border border-line-strong rounded px-3 py-1.5 text-sm';
const btn = 'px-3 py-1.5 rounded text-sm font-medium';
const primary = `${btn} bg-brand-600 text-white hover:bg-brand-hover disabled:opacity-50`;
const subtle = `${btn} border border-line-strong text-ink hover:bg-raised disabled:opacity-50`;

// What a key is for, in plain words first; the technical start of such a key (the API says org / ci / worker)
// is the small print beside it.
const KEY_KINDS: [string, string, string, string][] = [
  ['org', 'Full access key', 'for your own scripts, and for the Chrome recorder when it is connected with a key instead of your sign-in.', 'qa_org_…'],
  ['ci', 'Pipeline key (starts tests from your build system)', 'starts runs and batches when your code changes, and reads the results.', 'qa_ci_…'],
  ['worker', 'Computer key (runs tests on a computer)', 'connects a computer of yours that runs tests from the command line. The desktop app makes its own.', 'qa_worker_…'],
];
const keyKindLabel = (kind: string) => KEY_KINDS.find(k => k[0] === kind)?.[1] || kind;
const PASSWORD_MIN = 8;   // the server's rule, said before it refuses

// The sections of this long page, in the order they appear. Only those on the page for
// this person (their role) are listed.
const SECTIONS: [string, string][] = [
  ['profile', 'Your profile'], ['usage', 'Usage'], ['workspace', 'Workspace'], ['members', 'Members'], ['api-keys', 'API keys'], ['notifications', 'Notifications'],
  ['ai', 'Ask Replayable'], ['browserstack', 'BrowserStack'], ['jira', 'Jira'], ['zephyr', 'Zephyr'], ['connected-apps', 'Connected apps'],
  ['sso', 'Single sign-on'], ['audit-log', 'Audit log'], ['new-workspace', 'New workspace'], ['delete-account', 'Delete my account'],
];
// What a person loses by lowering their own role: said before it is done, only they cannot undo it.
const OWN_ROLE_LOSS: Record<string, string> = {
  admin: 'You will no longer be able to make or change owners, or set up single sign-on. Only an owner can give this back to you.',
  member: 'You will no longer be able to manage people, API keys, billing or workspace settings. Only an owner or admin can give this back to you.',
  viewer: 'You will only be able to look: no recording, changing or running tests, and no managing people, keys or billing. Only an owner or admin can give this back to you.',
};
const looksLikeEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s.trim());

// What the last action of a form said, shown under that form (a toast alone is far from
// the form on a long page, and gone in a few seconds).
type Note = { ok: boolean; text: string } | null;
function FormNote({ note, testId }: { note: Note; testId?: string }) {
  if (!note) return null;
  return <p role="status" data-testid={testId} className={`text-xs [overflow-wrap:anywhere] ${note.ok ? 'text-success-fg' : 'text-danger-fg'}`}>{note.text}</p>;
}
// Why a greyed button cannot be pressed yet, next to it.
const Why = ({ children }: { children: ReactNode }) => <span className="text-xs text-subtle self-center">{children}</span>;

export function Settings() {
  usePageTitle('Settings');
  const confirm = useConfirm();
  const location = useLocation();
  const { org, role, user, canManage, type, refresh, switchOrg } = useAuth();
  const [inviteOnly, setInviteOnly] = useState(false);
  useEffect(() => { fetchAuthConfig().then(c => { setInviteOnly(c.access === 'invite'); }).catch(() => {}); }, []);
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [usage, setUsage] = useState<WorkspaceUsage | null>(null);
  const [orgName, setOrgName] = useState(org?.name || '');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [lastInvite, setLastInvite] = useState<{ email: string; url: string; delivery?: string } | null>(null);
  const [keyName, setKeyName] = useState('');
  const [keyKind, setKeyKind] = useState('org');
  const [lastToken, setLastToken] = useState('');
  const [newOrgName, setNewOrgName] = useState('');
  const [madeOrg, setMadeOrg] = useState<{ id: string; name: string } | null>(null);
  // Your profile: the name as typed, and the three boxes of "Change password".
  const [myName, setMyName] = useState(user?.name || '');
  useEffect(() => { setMyName(user?.name || ''); }, [user?.name]);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwNow, setPwNow] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwAgain, setPwAgain] = useState('');
  // Delete my account: a request to support, never a deletion here.
  const [deleteReason, setDeleteReason] = useState('');
  // The open request, as the server keeps it: shown in place of the form, also after a reload (null: none; undefined: not read yet).
  const [deleteAsked, setDeleteAsked] = useState<{ requestedAt: string | null } | null | undefined>(undefined);
  useEffect(() => { if (type !== 'user') return; fetchAccountDeletionRequest().then(r => setDeleteAsked(r ? { requestedAt: r.requestedAt } : null)).catch(() => setDeleteAsked(null)); }, [type, user?.id]);
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const [busy, setBusy] = useState('');
  const [present, setPresent] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);

  const say = (form: string, ok: boolean, text: string, err?: unknown) => {
    setNotes(n => ({ ...n, [form]: { ok, text } }));
    if (ok) toast.success(text); else toastError(err, text, undefined, text);
  };
  const clear = (form: string) => setNotes(n => ({ ...n, [form]: null }));

  async function load() {
    try {
      const m = await fetchMembers(); setMembers(m.members);
      if (canManage) {
        const [i, k] = await Promise.all([fetchInvitations(), fetchApiKeys()]);
        setInvitations(i.invitations); setKeys(k.keys);
      }
      fetchWorkspaceUsage().then(setUsage).catch(() => setUsage(null));
    } catch (e: any) { toast.error(e.message); }
  }
  useEffect(() => { load(); }, [canManage]);
  useEffect(() => { setOrgName(org?.name || ''); }, [org?.name]);

  // The sections that are on the page now (several load a moment later, some never show).
  useEffect(() => {
    const el = box.current; if (!el) return;
    const look = () => setPresent(prev => { const next = SECTIONS.map(s => s[0]).filter(id => !!document.getElementById(id)); return next.join() === prev.join() ? prev : next; });
    look();
    const seen = new MutationObserver(look);
    seen.observe(el, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, []);
  // A link such as /settings#notifications lands on its section once that section is there.
  const landed = useRef('');
  useEffect(() => {
    const id = location.hash.slice(1);
    if (!id || landed.current === id || !present.includes(id)) return;
    landed.current = id;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [location.hash, present]);
  const goTo = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    window.history.replaceState(null, '', `#${id}`);
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  // One action of one form: its message appears under the form and as a toast.
  const act = (form: string, fn: () => Promise<unknown>, ok?: string) => async () => {
    setBusy(form); clear(form);
    try { const said = await fn(); const text = typeof said === 'string' ? said : ok; if (text) say(form, true, text); await load(); }
    catch (e: any) { say(form, false, e.message || 'That did not work', e); }
    finally { setBusy(''); }
  };

  async function rename() {
    const name = orgName.trim();
    if (!name) { setNotes(n => ({ ...n, workspace: { ok: false, text: 'A workspace needs a name. Type one, then press Rename.' } })); return; }
    if (name === (org?.name || '')) { setNotes(n => ({ ...n, workspace: { ok: true, text: 'That is already the name. Nothing was changed.' } })); setOrgName(name); return; }
    await act('workspace', async () => { const r = await renameOrg(name); await refresh(); return `Renamed to ${r.org.name}`; })();
  }

  // A new invitation, or the same one sent again: the server keeps one open invitation per
  // address, so a second one replaces the first and the first link stops working.
  async function invite(email: string, inviteAs: string, again = false) {
    await act('invite', async () => {
      const r = await createInvitation(email.trim(), inviteAs);
      const to = r.invitation.email;
      setLastInvite(r.emailed ? null : { email: to, url: r.acceptUrl || `${window.location.origin}/invite/${r.token}`, delivery: r.delivery });
      if (!again) setInviteEmail('');
      if (r.emailed) return again ? `A new invitation was emailed to ${to}. The earlier link no longer works.` : r.replaced ? `An invitation for ${to} was already open; a new one was emailed and replaces it.` : `Invitation emailed to ${to}.`;
      return again ? `A new link for ${to} is below. The earlier link no longer works.` : r.replaced ? `An invitation for ${to} was already open; this new link replaces it.` : `Invitation created for ${to}. Copy the link below and send it to them.`;
    })();
  }

  const emailTyped = inviteEmail.trim();

  async function changeRole(m: Member, next: string) {
    const done = `${m.email} is now ${roleLabel(next).toLowerCase()}`;
    if (m.id !== user?.id) { await act('members', () => setMemberRole(m.id, next), done)(); return; }
    if (!(await confirm({ title: `Change your own role to ${roleLabel(next).toLowerCase()}?`, message: OWN_ROLE_LOSS[next], confirmLabel: 'Change my role', danger: true }))) return;
    setBusy('members'); clear('members');
    try {
      await setMemberRole(m.id, next);
      // The page learns the new role first. No longer a manager: the effect on `canManage` reloads
      // what may still be read, so nothing is asked for with rights that are gone.
      await refresh();
      if (next === 'owner' || next === 'admin') await load();
      say('members', true, done);
    } catch (e: any) { say('members', false, e.message || 'That did not work', e); }
    finally { setBusy(''); }
  }

  async function saveName() {
    const name = myName.trim();
    if (!name) { setNotes(n => ({ ...n, profile: { ok: false, text: 'Type your name first.' } })); return; }
    if (name === (user?.name || '')) { setNotes(n => ({ ...n, profile: { ok: true, text: 'That is already your name. Nothing was changed.' } })); return; }
    await act('profile', async () => { await updateProfile(name); await refresh(); return 'Your name is saved'; })();
  }
  // Why "Change password" is grey, or '' when it can be pressed.
  const pwWhy = !pwNow ? 'Type your current password first.' : pwNew.length < PASSWORD_MIN ? `The new password needs at least ${PASSWORD_MIN} characters.` : pwNew === pwNow ? 'The new password is the same as the current one.' : !pwAgain ? 'Type the new password a second time.' : pwAgain !== pwNew ? 'The two new passwords are not the same.' : '';
  async function savePassword() {
    if (pwWhy) return;
    await act('password', async () => {
      const session = await changePassword(pwNow, pwNew);
      storeSession(session);
      setPwNow(''); setPwNew(''); setPwAgain(''); setPwOpen(false);
      // Inside the desktop app the session also lives in the app: a reload hands it the new one.
      if (desktop()) setTimeout(() => window.location.reload(), 1200); else await refresh();
      return 'Your password is changed. You stay signed in here; other devices, the recorder and connected apps are signed out.';
    })();
  }
  async function askDeletion() {
    if (!(await confirm({ title: 'Ask for your account to be deleted?', message: 'This sends a request to the people who run this server. Nothing is deleted now: they delete the account by hand and confirm by email. Until then you can keep using it, and you can withdraw the request on this page.', confirmLabel: 'Ask for deletion', danger: true }))) return;
    await act('deleteAccount', async () => { const r = await requestAccountDeletion(deleteReason.trim()); setDeleteAsked({ requestedAt: r.requestedAt || new Date().toISOString() }); setDeleteReason(''); return undefined; })();
  }
  async function withdrawDeletion() {
    await act('deleteAccount', async () => { await withdrawAccountDeletion(); setDeleteAsked(null); return 'Your request is withdrawn. The people who run this server have been told, and your account stays as it is.'; })();
  }
  const owners = members.filter(m => m.role === 'owner');
  const onlyOwner = role === 'owner' && owners.length === 1 && owners[0].id === user?.id;
  const signsInWith = user?.has_password !== false ? 'Your email address and a password' : "Your company's sign-in (single sign-on)";

  return (
    <Page width="narrow">
      <div ref={box} className="space-y-8">
        <div>
          <h1 className="text-xl font-semibold text-ink">Settings</h1>
          <p className="text-sm text-muted [overflow-wrap:anywhere]">
            Workspace <span className="font-medium">{org?.name}</span> · you are <span className="font-medium">{type === 'user' ? roleLabel(role) : type === 'apikey' ? 'signed in with an API key' : 'signed in with an API key (full access)'}</span>
          </p>
          {present.length > 1 && (
            <nav aria-label="Sections of Settings" data-testid="settings-menu" className="mt-3 flex flex-wrap gap-x-1 gap-y-1.5 text-sm">
              <span className="text-muted mr-1 self-center">On this page:</span>
              {SECTIONS.filter(s => present.includes(s[0])).map(([id, label]) => (
                <a key={id} href={`#${id}`} onClick={goTo(id)} className="rounded-full border border-line px-2.5 py-0.5 text-ink hover:bg-raised">{label}</a>
              ))}
            </nav>
          )}
        </div>

        {type === 'user' && (
          <section className="space-y-3" id="profile" data-testid="settings-profile">
            <h2 className="font-medium text-ink">Your profile</h2>
            <p className="text-xs text-muted">About you, not the workspace: only you can change it.</p>
            <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); saveName(); }}>
              <label className="block flex-1 min-w-[14rem]">
                <span className="block text-xs font-medium text-muted mb-1">Your name</span>
                <input className={`${input} w-full ${notes.profile && !notes.profile.ok ? 'border-danger-border' : ''}`} value={myName} maxLength={120} autoComplete="name" onChange={e => { setMyName(e.target.value); clear('profile'); }} />
              </label>
              <button type="submit" className={subtle} disabled={busy === 'profile'}>Save name</button>
            </form>
            <FormNote note={notes.profile || null} testId="profile-note" />
            <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted">Your email</dt><dd className="text-ink break-all" data-testid="profile-email">{user?.email}</dd>
              <dt className="text-muted">How you sign in</dt><dd className="text-ink" data-testid="profile-sign-in">{signsInWith}</dd>
            </dl>
            <p className="text-xs text-subtle">The email address is the account itself and cannot be changed here.</p>

            <div className="space-y-2 pt-1" id="account">
              <h3 className="text-sm font-medium text-ink">Password</h3>
              {user?.has_password !== false ? (
                <div data-testid="settings-password" className="space-y-2">
                  {!pwOpen ? (
                    <button type="button" className={subtle} onClick={() => { setPwOpen(true); clear('password'); }}>Change password</button>
                  ) : (
                    <form className="space-y-2 max-w-sm" onSubmit={e => { e.preventDefault(); savePassword(); }} data-testid="password-form">
                      <label className="block"><span className="block text-xs font-medium text-muted mb-1">Current password</span>
                        <input className={`${input} w-full`} type="password" autoComplete="current-password" value={pwNow} onChange={e => { setPwNow(e.target.value); clear('password'); }} /></label>
                      <label className="block"><span className="block text-xs font-medium text-muted mb-1">New password (at least {PASSWORD_MIN} characters)</span>
                        <input className={`${input} w-full`} type="password" autoComplete="new-password" value={pwNew} onChange={e => { setPwNew(e.target.value); clear('password'); }} /></label>
                      <label className="block"><span className="block text-xs font-medium text-muted mb-1">New password, once more</span>
                        <input className={`${input} w-full`} type="password" autoComplete="new-password" value={pwAgain} onChange={e => { setPwAgain(e.target.value); clear('password'); }} /></label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="submit" className={primary} disabled={!!pwWhy || busy === 'password'}>Change password</button>
                        <button type="button" className={subtle} onClick={() => { setPwOpen(false); setPwNow(''); setPwNew(''); setPwAgain(''); clear('password'); }}>Cancel</button>
                        {pwWhy && <Why>{pwWhy}</Why>}
                      </div>
                      <p className="text-xs text-subtle">You stay signed in here. Other devices, the recorder and connected apps are signed out and sign in again.</p>
                    </form>
                  )}
                  <FormNote note={notes.password || null} testId="password-note" />
                  <p className="text-xs text-muted">Forgot the current one? <a className="text-brand-600 hover:underline font-medium" href="/forgot-password" target="_blank" rel="noreferrer">Choose a new password by email</a>: type this email address there, and we email you a link.</p>
                </div>
              ) : (
                <p className="text-sm text-muted" data-testid="settings-password">{"You sign in through your company's sign-in, so your password lives there. Your IT person can help."}</p>
              )}
            </div>
          </section>
        )}

        <UsageSection usage={usage} />

        {canManage && (
          <section className="space-y-2" id="workspace">
            <h2 className="font-medium text-ink">Workspace</h2>
            <p className="text-xs text-muted">The name of this workspace, as your team sees it in the menu and in invitations.</p>
            <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); rename(); }}>
              <input className={`${input} ${notes.workspace && !notes.workspace.ok ? 'border-danger-border' : ''}`} aria-label="Workspace name" aria-invalid={!!notes.workspace && !notes.workspace.ok} value={orgName} maxLength={120} onChange={e => { setOrgName(e.target.value); clear('workspace'); }} />
              <button type="submit" className={subtle} disabled={busy === 'workspace'}>Rename</button>
            </form>
            <FormNote note={notes.workspace || null} testId="workspace-note" />
          </section>
        )}

        <section className="space-y-2" id="members">
          <h2 className="font-medium text-ink">Members</h2>
          <p className="text-xs text-muted">
            The people in this workspace. An owner or admin also manages people and keys. A member (editor) can record, change and run tests. A viewer can look at everything and changes nothing.
          </p>
          {usage && (
            <p className="text-xs text-ink" data-testid="settings-seats">
              Editors: {formatNumber(usage.counts.seats)} <span className="text-muted">(owners, admins and members, with open invitations). Viewers: {formatNumber(usage.counts.viewers ?? 0)}.</span>
            </p>
          )}
          <div className="overflow-x-auto">
          <table className="w-full text-sm border border-line rounded">
            <thead className="bg-raised text-muted text-xs"><tr><th className="text-left px-3 py-2 font-medium">Email</th><th className="hidden sm:table-cell text-left px-3 py-2 font-medium">Name</th><th className="text-left px-3 py-2 font-medium">Role</th><th /></tr></thead>
            <tbody>
              {members.map(m => (
                <tr key={m.id} className="border-t">
                  <td className="px-3 py-2 break-all">{m.email}{m.id === user?.id && <span className="text-subtle"> (you)</span>}{inviteOnly && m.access && m.access !== 'approved' && <span className="block text-xs text-warning-fg">{m.access === 'pending' ? 'Waiting for approval by Replayable' : 'No access to Replayable'}</span>}</td>
                  <td className="hidden sm:table-cell px-3 py-2 text-muted [overflow-wrap:anywhere]">{m.name || '—'}</td>
                  <td className="px-3 py-2">
                    {canManage && (role === 'owner' || m.role !== 'owner') ? (
                      <Select className="w-52 max-w-full" aria-label={`Role of ${m.email}`} value={m.role} onChange={e => changeRole(m, e.target.value)}>
                        {(role === 'owner' || m.role === 'owner') && <option value="owner">{ROLE_LABEL.owner}</option>}<option value="admin">{ROLE_LABEL.admin}</option><option value="member">{ROLE_LABEL.member}</option><option value="viewer">{ROLE_LABEL.viewer}</option>
                      </Select>
                    ) : roleLabel(m.role)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {canManage && m.id !== user?.id && (role === 'owner' || m.role !== 'owner') && (
                      <button className="text-danger-fg text-xs hover:underline" aria-label={`Remove ${m.email}`} onClick={async () => {
                        if (!(await confirm({ title: `Remove ${m.email}?`, message: 'They lose access to this workspace at once. Tests and runs they made stay.', confirmLabel: 'Remove member', danger: true }))) return;
                        await act('members', () => removeMember(m.id), `${m.email} was removed from this workspace`)();
                      }}>Remove</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <FormNote note={notes.members || null} testId="members-note" />

          {canManage && (
            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-medium text-ink">Invite someone</h3>
              <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (looksLikeEmail(emailTyped)) invite(emailTyped, inviteRole); }}>
                <input className={`${input} flex-1 min-w-[14rem]`} type="email" placeholder="teammate@company.com" aria-label="Email address to invite" value={inviteEmail} onChange={e => { setInviteEmail(e.target.value); clear('invite'); }} />
                <Select className="w-52" aria-label="Role for the invitation" value={inviteRole} onChange={e => setInviteRole(e.target.value)}><option value="member">{ROLE_LABEL.member}</option><option value="admin">{ROLE_LABEL.admin}</option><option value="viewer">{ROLE_LABEL.viewer}</option></Select>
                <button type="submit" className={primary} disabled={!looksLikeEmail(emailTyped) || busy === 'invite'}>Invite</button>
                {!emailTyped ? <Why>Type their email address first.</Why> : !looksLikeEmail(emailTyped) ? <Why>This is not a whole email address yet.</Why> : null}
              </form>
              {inviteOnly && <p className="text-xs text-muted">Replayable is invite only for now: somebody who is new to it also waits for our approval before they can start.</p>}
              <FormNote note={notes.invite || null} testId="invite-note" />
              {lastInvite && (
                <div className="text-xs bg-warning-bg border border-warning-border rounded px-3 py-2 space-y-1" data-testid="invite-link">
                  <div className="font-medium text-ink">Copy the link now; it is shown only once.</div>
                  <div>Send it to {lastInvite.email} yourself{lastInvite.delivery === 'logged' ? ' (email delivery is not set up yet)' : lastInvite.delivery === 'failed' ? ': the email to them could not be sent' : ''}. It works for 7 days.</div>
                  <div className="break-all"><code>{lastInvite.url}</code>
                    <button type="button" className="ml-2 text-brand-700 hover:underline font-medium" onClick={() => navigator.clipboard.writeText(lastInvite.url).then(() => say('invite', true, 'Link copied'), () => say('invite', false, 'The link could not be copied. Select it and copy it by hand.'))}>Copy link</button>
                  </div>
                </div>
              )}
              {invitations.length > 0 && (
                <div className="space-y-1">
                  <h3 className="text-sm font-medium text-ink pt-1">Open invitations</h3>
                  <p className="text-xs text-muted">The link of an invitation cannot be shown again. "Send again" makes a new one for the same person; the earlier link then stops working.</p>
                  <ul className="text-sm text-muted space-y-1" data-testid="open-invitations">
                    {invitations.map(i => (
                      <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="break-all">{i.email} · {roleLabel(i.role)} · works until <DateTime value={i.expires_at} relative={false} /></span>
                        <button className="text-brand-700 text-xs hover:underline disabled:opacity-50" disabled={busy === 'invite'} aria-label={`Send the invitation for ${i.email} again`} onClick={() => invite(i.email, i.role, true)}>Send again</button>
                        <button className="text-danger-fg text-xs hover:underline" aria-label={`Withdraw the invitation for ${i.email}`} onClick={async () => { await act('invite', () => revokeInvitation(i.id), `The invitation for ${i.email} was withdrawn`)(); if (lastInvite?.email === i.email) setLastInvite(null); }}>Withdraw</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {canManage && (
          <section className="space-y-2" id="api-keys">
            <h2 className="font-medium text-ink">API keys</h2>
            <p className="text-sm text-muted" data-testid="keys-who">Only if a program, not a person, must reach this workspace: a build system that starts tests, or a computer that runs them from the command line. Most teams need none: the recorder and the desktop app sign in without one. A developer or your IT person makes one.</p>
            <p className="text-xs text-muted">A key lets a program sign in to this workspace without a password. Choose what the key is for:</p>
            <ul className="text-xs text-muted list-disc pl-5 space-y-0.5" data-testid="key-kinds">
              {KEY_KINDS.map(([id, label, what, starts]) => <li key={id}><strong className="text-ink font-medium">{label}</strong>: {what} <span className="text-subtle">Starts with <code className="font-mono">{starts}</code></span></li>)}
            </ul>
            <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (keyName.trim()) act('key', async () => { const r = await createApiKey(keyName.trim(), keyKind); setLastToken(r.token); setKeyName(''); return `Key "${r.key.name}" created. Copy it below.`; })(); }}>
              <input className={`${input} flex-1 min-w-[14rem]`} placeholder="Key name, for example Office laptop" aria-label="Key name" maxLength={120} value={keyName} onChange={e => { setKeyName(e.target.value); clear('key'); }} />
              <Select className="w-80 max-w-full" aria-label="What the key is for" value={keyKind} onChange={e => setKeyKind(e.target.value)}>{KEY_KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Select>
              <button type="submit" className={primary} disabled={!keyName.trim() || busy === 'key'}>Create key</button>
              {!keyName.trim() && <Why>Type a name for the key first.</Why>}
            </form>
            <FormNote note={notes.key || null} testId="key-note" />
            {lastToken && (
              <div className="text-xs bg-warning-bg border border-warning-border rounded px-3 py-2 break-all">
                <span className="font-medium text-ink">Copy the key now; it is shown only once:</span> <code>{lastToken}</code>
                <button type="button" className="ml-2 text-brand-700 hover:underline font-medium" onClick={() => navigator.clipboard.writeText(lastToken).then(() => say('key', true, 'Key copied'), () => say('key', false, 'The key could not be copied. Select it and copy it by hand.'))}>Copy key</button>
              </div>
            )}
            <div className="overflow-x-auto">
            <table className="w-full text-sm border border-line rounded">
              <thead className="bg-raised text-muted text-xs"><tr><th className="text-left px-3 py-2 font-medium">Name</th><th className="text-left px-3 py-2 font-medium">Used for</th><th className="hidden sm:table-cell text-left px-3 py-2 font-medium">Starts with</th><th className="text-left px-3 py-2 font-medium">Last used</th><th /></tr></thead>
              <tbody>
                {keys.map(k => (
                  <tr key={k.id} className={`border-t ${k.revoked_at ? 'text-subtle' : ''}`}>
                    <td className="px-3 py-2 [overflow-wrap:anywhere]">{k.name}</td>
                    <td className="px-3 py-2">{keyKindLabel(k.kind)}</td>
                    <td className="hidden sm:table-cell px-3 py-2 font-mono text-xs">{k.prefix}…</td>
                    <td className="px-3 py-2 text-xs">{k.revoked_at ? 'Revoked' : k.last_used_at ? <DateTime value={k.last_used_at} /> : 'Never'}</td>
                    <td className="px-3 py-2 text-right">{!k.revoked_at && <button className="text-danger-fg text-xs hover:underline" aria-label={`Revoke key ${k.name}`} onClick={async () => {
                      if (!(await confirm({ title: `Revoke "${k.name}"?`, message: 'Anything that signs in with this key stops working at once. This cannot be undone.', confirmLabel: 'Revoke key', danger: true }))) return;
                      await act('key', () => revokeApiKey(k.id), `Key "${k.name}" was revoked: it no longer works`)();
                    }}>Revoke</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        )}

        <NotificationsSection />

        <AgentSettingsSection />

        <BrowserStackSettingsSection />

        <JiraSettingsSection />

        <ZephyrSettingsSection />

        <ConnectedAppsSection />

        <SsoSettingsSection />
        {canManage && type === 'user' && (
          <section className="space-y-2" id="audit-log">
            <h2 className="font-medium text-ink">Audit log</h2>
            <p className="text-xs text-muted">
              Who did what in this workspace: sign-ins, people and roles, API keys, connected apps, settings, and deleted or exported data. For owners and admins.
            </p>
            <Link to="/settings/audit-log" className={`${subtle} inline-block`}>Open the audit log</Link>
          </section>
        )}

        {type === 'user' && (
          <section className="space-y-2" id="new-workspace">
            <h2 className="font-medium text-ink">New workspace</h2>
            <p className="text-xs text-muted">A separate space with its own projects, tests and members. For example one for each client or company.</p>
            <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (newOrgName.trim()) act('newWorkspace', async () => { const r = await createOrg(newOrgName.trim()); setNewOrgName(''); setMadeOrg({ id: r.org.id, name: r.org.name }); await refresh(); return `Workspace "${r.org.name}" created.`; })(); }}>
              <input className={`${input} flex-1 min-w-[14rem]`} placeholder="Name of the new workspace" aria-label="Name of the new workspace" maxLength={120} value={newOrgName} onChange={e => { setNewOrgName(e.target.value); clear('newWorkspace'); }} />
              <button type="submit" className={subtle} disabled={!newOrgName.trim() || busy === 'newWorkspace'}>Create workspace</button>
              {!newOrgName.trim() && <Why>Type a name for the new workspace first.</Why>}
            </form>
            <FormNote note={notes.newWorkspace || null} testId="new-workspace-note" />
            {madeOrg && <p className="text-xs text-muted [overflow-wrap:anywhere]">You are still in {org?.name}. <button type="button" className="text-brand-700 hover:underline font-medium" onClick={() => switchOrg(madeOrg.id).catch((e: any) => say('newWorkspace', false, e.message))}>Switch to {madeOrg.name}</button>, or pick it in the workspace list in the menu at any time.</p>}
          </section>
        )}

        {type === 'user' && (
          <section className="space-y-2" id="delete-account" data-testid="delete-account">
            <h2 className="font-medium text-ink">Delete my account</h2>
            {deleteAsked === undefined ? null : deleteAsked ? (
              <div className="space-y-2" data-testid="delete-asked">
                <p className="text-sm text-ink" role="status">Deletion requested on {formatDay(deleteAsked.requestedAt)}. Nothing is deleted yet.</p>
                <p className="text-sm text-muted">The people who run this server delete the account by hand and confirm by email to {user?.email}. Until then you can keep using it, and you can take the request back here.</p>
                <button type="button" className={subtle} disabled={busy === 'deleteAccount'} onClick={withdrawDeletion} data-testid="delete-withdraw">Withdraw the request</button>
                <FormNote note={notes.deleteAccount || null} testId="delete-account-note" />
              </div>
            ) : (
              <>
                <p className="text-sm text-muted">You ask, and the people who run this server delete the account by hand: nothing is deleted the moment you press the button. What will be removed:</p>
                <ul className="text-sm text-muted list-disc pl-5 space-y-0.5 [overflow-wrap:anywhere]">
                  <li>Your account: your name, your email address and your sign-in.</li>
                  <li>{onlyOwner ? <>The workspace <span className="text-ink">{org?.name}</span>, because you are its only owner, with its tests, runs and screenshots.</> : <>A workspace only when you are its only owner, with its tests, runs and screenshots. {org?.name ? <><span className="text-ink">{org.name}</span> stays for the others in it.</> : null}</>}</li>
                </ul>
                <p className="text-xs text-muted">To keep your tests, download them first under <Link to="/export-import" className="underline hover:text-ink">Export and import</Link>.</p>
                <label className="block max-w-xl">
                  <span className="block text-xs font-medium text-muted mb-1">Why are you leaving? (optional)</span>
                  <textarea className={`${input} w-full`} rows={3} maxLength={2000} value={deleteReason} onChange={e => setDeleteReason(e.target.value)} />
                </label>
                <button type="button" className={`${btn} border border-danger-border text-danger-fg hover:bg-danger-bg disabled:opacity-50`} disabled={busy === 'deleteAccount'} onClick={askDeletion}>Ask for deletion</button>
                <FormNote note={notes.deleteAccount || null} testId="delete-account-note" />
              </>
            )}
          </section>
        )}
      </div>
    </Page>
  );
}
