// /jira/connected : where Atlassian sends a person back. It stands inside the signed-in dashboard,
// because only the person who started may finish; the server decides that. What came with the
// address was taken out of it before anything else ran (lib/jiraReturn.ts).
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button, Callout, Card, Page, PageHeader, usePageTitle } from '../ui';
import { jiraChoose, jiraFinish, jiraState, refreshJira, type JiraSite } from '../lib/jira';
import { takeJiraReturn } from '../lib/jiraReturn';

type View = { kind: 'working' } | { kind: 'done'; site: string } | { kind: 'choose'; sites: JiraSite[] } | { kind: 'error'; text: string };
const failed = (e: any): View => ({ kind: 'error', text: e?.message || 'It did not work. Start again under Settings.' });
const view = (r: { connected?: boolean; site?: { name: string }; choose?: JiraSite[] }): View => (r.choose ? { kind: 'choose', sites: r.choose } : { kind: 'done', site: r.site?.name || 'Jira' });
// Opened again, or reloaded: what is so now.
const asItIs = (): Promise<View> => jiraState().then((s): View => (s.you?.connected ? { kind: 'done', site: s.site?.name || 'Jira' } : { kind: 'error', text: 'Start under Settings, Jira.' }), failed);

export function JiraConnected() {
  usePageTitle('Connect Jira');
  const [v, setV] = useState<View>({ kind: 'working' });
  const [busy, setBusy] = useState(false);
  // Asked once for this page, also when React runs the effect twice (in development).
  const once = useRef<{ state: string; answer: Promise<View> } | null>(null);
  useEffect(() => {
    if (!once.current) {
      const b = takeJiraReturn();
      once.current = { state: b?.state || '', answer: b ? jiraFinish({ state: b.state, ...(b.code ? { code: b.code } : {}), ...(b.error ? { error: 'denied' } : {}) }).then(view, failed) : asItIs() };
    }
    let live = true;
    once.current.answer.then(x => { if (live) setV(x); if (x.kind === 'done') refreshJira(); });
    return () => { live = false; };
  }, []);
  const pick = async (id: string) => {
    setBusy(true);
    const x = await jiraChoose(once.current?.state || '', id).then(view, failed);
    setV(x); setBusy(false); if (x.kind === 'done') refreshJira();
  };
  const settings = <Link to="/settings#jira" className="text-brand-700 hover:underline text-sm">Open Settings</Link>;
  return (
    <Page>
      <PageHeader title="Connect Jira" />
      <div className="max-w-xl space-y-4" data-testid="jira-connected" aria-live="polite">
        {v.kind === 'working' && <p className="text-sm text-muted">Connecting…</p>}
        {v.kind === 'done' && <><Callout tone="success" title={`You are connected to ${v.site}`}><p>When you link a test you can now look for its story, test case and bugs by name. If you came from the desktop app, you can close this tab.</p></Callout>{settings}</>}
        {v.kind === 'error' && <><Callout tone="danger" title="Jira is not connected"><p>{v.text}</p></Callout>{settings}</>}
        {v.kind === 'choose' && (
          <Card className="p-4 space-y-3">
            <p className="text-sm text-ink">Which Jira site does this workspace use? Everybody in it will connect to this one.</p>
            <ul className="space-y-2">{v.sites.map(s => <li key={s.id}><Button variant="secondary" disabled={busy} onClick={() => pick(s.id)}>{s.name} <span className="text-xs text-muted">{s.url.replace(/^https:\/\//, '')}</span></Button></li>)}</ul>
          </Card>
        )}
      </div>
    </Page>
  );
}
