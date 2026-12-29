import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Button, Callout, Input, Select } from '../ui';
import { useConfirm } from '../ui/confirm';
import { slackAnswer, SLACK_PREFIX } from '../lib/slackWords';

// Settings → Notifications: a message in a Slack channel when a run or a batch finishes
// (backend routes/integrations.js). An owner or admin pastes the address Slack gives for a
// channel (an incoming webhook); it is stored encrypted and never shown again, only its
// beginning (`webhookHint`). Everybody else sees whether it is on.
interface Integrations { slack: { configured: boolean; webhookHint: string | null; notify: 'failures' | 'all' } }

export function NotificationsSection() {
  const { org, canManage, type } = useAuth();
  const confirm = useConfirm();
  const [s, setS] = useState<Integrations['slack'] | null>(null);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState('');
  // What the last action said, next to the form (a toast alone is far away on a long page).
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const say = (ok: boolean, text: string) => { setNote({ ok, text }); (ok ? toast.success : toast.error)(text); };

  useEffect(() => {
    let alive = true;
    setS(null); setNote(null); setAddress('');
    apiFetch<Integrations>('/orgs/current/settings/integrations').then(r => { if (alive) setS(r.slack); }).catch(() => { /* the section says nothing it does not know */ });
    return () => { alive = false; };
  }, [org?.id]);

  const typed = address.trim();
  const looksRight = typed.startsWith(SLACK_PREFIX);
  const act = (name: string, fn: () => Promise<void>) => async () => {
    setBusy(name); setNote(null);
    try { await fn(); } catch (e: any) { say(false, plain(e.message)); } finally { setBusy(''); }
  };
  // The server's short answers, as a person can act on them (lib/slackWords.ts): what Slack said, in words.
  const plain = slackAnswer;
  const patch = (body: Record<string, unknown>) => apiFetch<Integrations>('/orgs/current/settings/integrations', { method: 'PATCH', body: JSON.stringify(body) }).then(r => { setS(r.slack); return r.slack; });

  const save = act('save', async () => { await patch({ slackWebhookUrl: typed }); setAddress(''); say(true, 'Slack address saved. Press "Send a test message" to see it arrive.'); });
  const choose = (notify: 'failures' | 'all') => act('notify', async () => { await patch({ slackNotify: notify }); say(true, notify === 'all' ? 'A message is sent for every run and batch' : 'A message is sent for failed runs and batches only'); })();
  const test = act('test', async () => { await apiFetch('/orgs/current/settings/integrations/slack/test', { method: 'POST' }); say(true, 'Test message sent. Look in the Slack channel.'); });
  async function remove() {
    if (!(await confirm({ title: 'Remove the Slack address?', message: 'No more messages are sent to Slack. You can paste an address again at any time.', confirmLabel: 'Remove', danger: true }))) return;
    await act('remove', async () => { await patch({ slackWebhookUrl: null }); say(true, 'Slack address removed'); })();
  }

  const manages = canManage && type === 'user';
  return (
    <section className="space-y-2" id="notifications">
      <h2 className="font-medium text-ink">Notifications</h2>
      <p className="text-sm text-muted">Get a message in a Slack channel when a run or a batch finishes.</p>

      {!manages ? (
        s && <p className="text-sm text-ink" data-testid="notifications-state">{s.configured ? `On: messages go to Slack for ${s.notify === 'all' ? 'every run and batch' : 'failed runs and batches'}.` : 'Off: no Slack channel is set up.'} <span className="text-muted">An owner or admin of this workspace can change it.</span></p>
      ) : s ? (
        <div className="space-y-3">
          {s.configured ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-success-border bg-success-bg px-3 py-2 text-sm text-success-fg" role="status" data-testid="notifications-saved">
              <span className="font-medium">A Slack address is saved</span>
              {s.webhookHint && <span className="font-mono text-xs break-all">{s.webhookHint}</span>}
              <span className="text-xs">The full address is never shown again.</span>
            </div>
          ) : (
            <p className="text-xs text-muted">Open <a href="https://api.slack.com/apps" target="_blank" rel="noreferrer" className="underline underline-offset-2">Slack’s page Your Apps</a> and make an app there (Create New App, From scratch). Open its page Incoming Webhooks, turn it on, press Add New Webhook and choose the channel. Then copy the address (it starts with {SLACK_PREFIX}).</p>
          )}
          <div className="flex flex-wrap gap-2 items-start">
            <div className="flex-1 min-w-[16rem]">
              <Input type="text" autoComplete="off" spellCheck={false} data-testid="slack-address" aria-label="Slack address (incoming webhook)" invalid={!!typed && !looksRight}
                placeholder={s.configured ? 'Paste a new address to replace the saved one' : `Paste the address from Slack (${SLACK_PREFIX}…)`} value={address} onChange={e => { setAddress(e.target.value); setNote(null); }} />
              {!!typed && !looksRight && <p className="text-xs text-danger-fg mt-1">This does not look like a Slack address. It starts with {SLACK_PREFIX}</p>}
              {!typed && !s.configured && <p className="text-xs text-subtle mt-1">Paste the address first, then press Save.</p>}
              {/* Why "Replace address" is grey, in sight. */}
              {!typed && s.configured && <p className="text-xs text-subtle mt-1" data-testid="slack-replace-why">Paste the new address first.</p>}
              {!!typed && looksRight && <p className="text-xs text-subtle mt-1">You can read the address while you type it. Once it is saved, only its start is shown.</p>}
            </div>
            <Button disabled={!looksRight || !!busy} onClick={save}>{busy === 'save' ? 'Saving…' : s.configured ? 'Replace address' : 'Save'}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm text-muted" htmlFor="slack-notify">Send a message for</label>
            <Select id="slack-notify" className="!w-auto" value={s.notify} disabled={!!busy} onChange={e => choose(e.target.value as 'failures' | 'all')}>
              <option value="failures">Failed runs only</option>
              <option value="all">Every run</option>
            </Select>
            <span className="text-xs text-subtle">A batch gets one message for the whole batch, not one for each test.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={!s.configured || !!busy} onClick={test}>{busy === 'test' ? 'Sending…' : 'Send a test message'}</Button>
            {s.configured && <Button variant="ghost" disabled={!!busy} onClick={remove}>Remove</Button>}
            {!s.configured && <span className="text-xs text-subtle">Save an address first: then a test message can be sent.</span>}
          </div>
          {note && <div role="status"><Callout tone={note.ok ? 'success' : 'danger'}>{note.text}</Callout></div>}
          <p className="text-xs text-subtle">Technical details: the address is a Slack incoming webhook. It is stored encrypted. The message names the test, the project, how many steps passed and failed, the first failure, and links to the run.</p>
        </div>
      ) : null}
    </section>
  );
}
