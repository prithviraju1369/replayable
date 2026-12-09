// Settings → Jira → Results in Jira: one line on each story and test case in Jira, kept up to date. Owners and
// admins choose the spaces and turn it on, as themselves; everybody else sees whether it is on.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Callout } from '../ui';
import { useConfirm } from '../ui/confirm';
import { DateTime } from '../ui/format';
import { jiraLines, jiraLinesOff, jiraLinesOn, jiraSpaces, type JiraLines, type JiraSpace } from '../lib/jira';

export function JiraLinesPart({ admin, connected }: { admin: boolean; connected: boolean }) {
  const confirm = useConfirm();
  const [lines, setLines] = useState<JiraLines | null>(null);
  const [spaces, setSpaces] = useState<JiraSpace[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; jiraLines().then(l => { if (live) setLines(l); }, () => {}); return () => { live = false; }; }, []);
  if (!lines) return null;
  const work = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e: any) { toast.error(e.message || 'That did not work'); } finally { setBusy(false); } };
  const choose = () => work(async () => { const list = await jiraSpaces(); setSpaces(list); setPicked(new Set(list.filter(s => s.chosen && s.name !== null).map(s => s.key))); });
  const save = () => work(async () => { setLines(await jiraLinesOn([...picked])); setSpaces(null); toast.success('The lines are on. The first ones are written within two minutes.'); });
  // Lines that stopped cannot be changed any more: nobody's connection may write them.
  const off = async () => {
    const message = lines.stopped && lines.stopped.code !== 'JIRA_LIMIT'
      ? 'The lines stopped earlier, so Replayable cannot change them in Jira any more: those already there stay as they are. Nothing more is written.'
      : 'Each line already in Jira is changed once to say that results are no longer sent here. After that nothing is written.';
    if (!(await confirm({ title: 'Turn off the lines in Jira?', message, confirmLabel: 'Turn off' }))) return;
    await work(async () => { const l = await jiraLinesOff(); setLines(l); toast.success(l.leftAsTheyAre ? 'The lines are turned off. Those already in Jira stay as they are.' : 'The lines are turned off'); });
  };
  const toggle = (k: string) => setPicked(p => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div className="border-t border-line pt-3 space-y-2" data-testid="jira-lines">
      <h3 className="text-sm font-medium text-ink flex items-center gap-2">Results in Jira {lines.on && !lines.stopped && <Badge tone="success">On</Badge>}{lines.stopped && <Badge tone="warning">Stopped</Badge>}</h3>
      <p className="text-sm text-muted">One line on each story in Jira, kept up to date: how many of its test cases passed, and whether it is ready. And one on each test case that is a Jira issue: in which browsers and environments it passed or failed. Lines never hold the names or steps of your tests, or your data. A story's line opens it on the Traceability page, a test case's opens its test.</p>
      {lines.stopped && <Callout tone="warning" title="The lines stopped"><p>{lines.stopped.words}</p></Callout>}
      {lines.on && (
        <p className="text-sm text-muted">
          In {lines.spaces.join(', ')}{lines.by && <>, written as {lines.by.you ? 'you' : lines.by.name}</>}.
          {lines.checkedAt && <> Last looked at <DateTime value={lines.checkedAt} />.</>}
          {lines.writtenOn && <> {[lines.writtenOn.stories ? `${lines.writtenOn.stories} ${lines.writtenOn.stories === 1 ? 'story' : 'stories'}` : '', lines.writtenOn.testCases ? `${lines.writtenOn.testCases} ${lines.writtenOn.testCases === 1 ? 'test case' : 'test cases'}` : ''].filter(Boolean).join(' and ') || 'Nothing yet'} {(lines.writtenOn.stories + lines.writtenOn.testCases) === 1 ? 'has' : 'have'} a line with results.</>}
        </p>
      )}
      {lines.closing && <p className="text-sm text-muted" role="status">Turning off: each line is changed to say that results are no longer sent here.</p>}
      {!!lines.notWritten?.length && (
        <div className="text-sm">
          <p className="text-ink">Jira did not take the last line on {lines.notWritten.length === 1 ? 'this issue' : 'these issues'}:</p>
          <ul className="list-disc pl-5 text-muted">{lines.notWritten.map(x => <li key={`${x.kind} ${x.key}`}><span className="font-mono text-ink">{x.key}</span>{x.kind === 'case' ? ' (test case)' : ''}: {x.why}</li>)}</ul>
        </div>
      )}
      {admin && !spaces && (
        <div className="flex flex-wrap gap-2 items-center">
          {connected && <Button variant={lines.on ? 'secondary' : 'primary'} disabled={busy} onClick={choose}>{lines.on ? 'Change spaces' : 'Choose spaces'}</Button>}
          {lines.on && <Button variant="secondary" disabled={busy} onClick={off}>Turn off</Button>}
          {!connected && !lines.on && <p className="text-sm text-muted">Connect your Jira account first: the lines are written as you.</p>}
        </div>
      )}
      {admin && spaces && (
        <fieldset className="space-y-2" data-testid="jira-spaces">
          <legend className="text-sm text-ink">Write lines in these spaces</legend>
          {!spaces.length && <p className="text-sm text-muted">No test is linked to a Jira story or test case yet. Link one on a test's page first.</p>}
          {spaces.map(s => (
            <label key={s.key} className={`flex items-center gap-2 text-sm ${s.name === null ? 'text-muted' : 'text-ink'}`}>
              <input type="checkbox" checked={picked.has(s.key)} disabled={s.name === null} onChange={() => toggle(s.key)} />
              <span className="font-mono">{s.key}</span>
              <span>{s.name ?? 'Jira does not show this space to you'}</span>
              <span className="text-muted">· {[s.stories ? `${s.stories} ${s.stories === 1 ? 'story' : 'stories'}` : '', s.testCases ? `${s.testCases} ${s.testCases === 1 ? 'test case' : 'test cases'}` : ''].filter(Boolean).join(', ') || 'nothing'} linked</span>
            </label>
          ))}
          <p className="text-xs text-muted">The lines are written as you, so Jira's history names you. If you leave the workspace or lose your Jira connection, they stop. A Jira user made for this keeps them going.</p>
          <div className="flex gap-2">
            <Button disabled={busy || !picked.size} onClick={save}>{lines.on ? 'Save' : 'Turn on'}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setSpaces(null)}>Cancel</Button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
