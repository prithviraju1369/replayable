// Settings → Jira. Each person connects their own account and sees through it what they may see
// in Jira, nothing more. Hidden where the server has no Jira app.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { Badge, Button, Callout } from '../ui';
import { useConfirm } from '../ui/confirm';
import { DateTime } from '../ui/format';
import { jiraDisconnect, jiraRemoveSite, jiraStart, refreshJira, useJira } from '../lib/jira';
import { JiraLinesPart } from './JiraLinesPart';

export function JiraSettingsSection() {
  const { type } = useAuth();
  const confirm = useConfirm();
  const jira = useJira();
  const [busy, setBusy] = useState(false);
  // In the desktop app Atlassian opens in the browser: this page stays, and looks whether it is done.
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!away || jira?.you?.connected) { if (away && jira?.you?.connected) setAway(false); return; }
    const t = window.setInterval(() => refreshJira(), 4000), end = window.setTimeout(() => setAway(false), 15 * 60_000);
    return () => { window.clearInterval(t); window.clearTimeout(end); };
  }, [away, jira?.you?.connected]);
  if (type !== 'user' || !jira?.available || !jira.you) return null;
  const { you, site } = jira;
  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await work(); if (done) toast.success(done); await refreshJira(); } catch (e: any) { toast.error(e.message || 'That did not work'); } finally { setBusy(false); }
  };
  const connect = () => act(async () => { const url = await jiraStart(); setAway(true); window.location.assign(url); });
  const disconnect = async () => { if (await confirm({ title: 'Disconnect your Jira account?', message: 'Keys stay on your tests; their names are not shown any more. To take the permission back at Atlassian too, open your Atlassian account, Connected apps.', confirmLabel: 'Disconnect' })) await act(jiraDisconnect, 'Your Jira account is disconnected'); };
  const removeSite = async () => { if (await confirm({ title: `Remove ${site?.name}?`, message: 'Everybody in this workspace is disconnected from Jira. Keys stay on the tests, and lines already on stories stay as they are. Another site can be connected afterwards.', confirmLabel: 'Remove', danger: true })) await act(jiraRemoveSite, 'The Jira site was removed'); };
  return (
    <section className="bg-card border border-line rounded-lg p-4 space-y-3" id="jira" data-testid="jira-settings">
      <div>
        <h2 className="font-medium text-ink flex items-center gap-2">Jira {you.connected && <Badge tone="success">Connected</Badge>}</h2>
        <p className="text-sm text-muted mt-0.5">Pick stories, test cases and bugs by their names when you link a test, and see their names and status. Replayable reads Jira as you: it shows you what you may see there, and shows it to nobody else.</p>
      </div>
      {you.ended && <Callout tone="warning" title="Your Jira connection has ended"><p>That happens when the password at Atlassian changes, the permission is taken back, or Jira was not used for 90 days. Connect again to go on.</p></Callout>}
      {!site && !jira.canChooseSite && <p className="text-sm text-muted">An owner or admin of this workspace connects Jira first; then you can connect your own account.</p>}
      {site && <p className="text-sm text-muted">This workspace uses <span className="text-ink">{site.name}</span> ({site.url.replace(/^https:\/\//, '')}).{you.connected && you.since && <> You connected <DateTime value={you.since} />.</>}</p>}
      {away && !you.connected && <p className="text-sm text-muted" role="status">Agree at Atlassian in the page that opened. It comes back here by itself.</p>}
      <div className="flex flex-wrap gap-2">
        {!you.connected && (site || jira.canChooseSite) && <Button disabled={busy} onClick={connect}>{you.ended ? 'Connect again' : 'Connect Jira'}</Button>}
        {you.connected && <Button variant="secondary" disabled={busy} onClick={disconnect}>Disconnect</Button>}
        {site && jira.canChooseSite && <Button variant="secondary" disabled={busy} onClick={removeSite}>Remove the site</Button>}
      </div>
      {site && <JiraLinesPart admin={jira.canChooseSite} connected={you.connected} />}
    </section>
  );
}
