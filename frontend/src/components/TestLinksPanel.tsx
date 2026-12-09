// What a test is linked to in the team's own tools: its test case, its stories, the bugs found
// with it. Each key is saved by itself (two people who each add one both keep theirs). Keys in
// the test's title are only offered.
import { Fragment, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BookOpen, Bug, ClipboardCheck, Plus, X } from 'lucide-react';
import { Button, cx } from '../ui';
import { fetchLinks, noteBug, removeBug, saveLinks } from '../lib/api';
import { offered, useJira, useJiraItems } from '../lib/jira';
import type { TestLinks } from '../lib/traceability';
import { JiraName, JiraProblem, KeyInput } from './JiraPick';

const CHIP = 'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-medium border';
const ADD = 'text-xs text-subtle hover:text-muted border border-dashed border-line rounded px-2 py-0.5 hover:border-line-strong transition-colors';

function AddKey({ label, placeholder, onAdd, disabled, connected }: { label: string; placeholder: string; onAdd: (key: string) => Promise<boolean>; disabled?: boolean; connected: boolean | null }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className={ADD} disabled={disabled} onClick={() => setOpen(true)}>+ {label}</button>;
  return <KeyInput label={label} placeholder={placeholder} connected={connected} disabled={disabled} onAdd={onAdd} onClose={() => setOpen(false)} />;
}
const Remove = ({ what, onClick }: { what: string; onClick: () => void }) => <button type="button" aria-label={`Remove ${what}`} title={`Remove ${what}`} onClick={onClick} className="hover:opacity-70 ml-0.5"><X className="w-2.5 h-2.5" aria-hidden /></button>;
// `hint`: one line that says what the row is for (the usability review of 2026-12-06, F17: "Test case" and
// "Stories" were never explained).
const Row = ({ icon, label, hint, children }: { icon: React.ReactNode; label: string; hint?: string; children: React.ReactNode }) => (
  <div>
    <div className="flex items-start gap-2 flex-wrap">
      <div className="flex items-center gap-1 text-xs text-subtle shrink-0 mt-0.5">{icon} {label}</div>
      <div className="flex items-center gap-1.5 flex-wrap min-w-0">{children}</div>
    </div>
    {hint && <p className="mt-0.5 text-[11px] leading-snug text-subtle">{hint}</p>}
  </div>
);

export function TestLinksPanel({ sessionId, readOnly = false }: { sessionId: string; readOnly?: boolean }) {
  const [links, setLinks] = useState<TestLinks | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; fetchLinks(sessionId).then(l => { if (live) setLinks(l); }).catch(() => {}); return () => { live = false; }; }, [sessionId]);
  const jira = useJira(), connected = jira ? !!jira.you?.connected : null;
  const { seen, problem } = useJiraItems(links ? [links.testCase, ...links.stories, ...links.bugs.map(b => b.key)] : [], links?.testCase ?? null);
  if (!links) return null;
  const save = async (work: () => Promise<TestLinks>) => {
    setBusy(true);
    try { setLinks(await work()); return true; } catch (err: any) { toast.error(err.message || 'It could not be saved'); return false; } finally { setBusy(false); }
  };
  const suggested = readOnly ? [] : [...(links.suggested.testCase ? [{ key: links.suggested.testCase, what: 'test case' as const }] : []), ...links.suggested.stories.map(key => ({ key, what: 'story' as const }))];
  const fromJira = readOnly ? [] : offered(seen, links.testCase, links.stories);
  const none = <span className="text-xs text-subtle">None</span>;
  return (
    <div className="space-y-3 mt-3" data-testid="test-links">
      <Row icon={<ClipboardCheck className="w-3.5 h-3.5" aria-hidden />} label="Linked test case" hint="The key of this test in Zephyr, Xray or TestRail (tools some teams keep their list of test cases in; leave empty if you use none).">
        {links.testCase
          ? <><span className={cx(CHIP, 'bg-raised text-ink border-line')}>{links.testCase}{!readOnly && <Remove what={`the linked test case ${links.testCase}`} onClick={() => save(() => saveLinks(sessionId, { testCase: null }))} />}</span><JiraName jiraKey={links.testCase} seen={seen} /></>
          : readOnly ? none : <AddKey label="linked test case" placeholder="e.g. PROJ-T12" disabled={busy} connected={connected} onAdd={key => save(() => saveLinks(sessionId, { testCase: key }))} />}
      </Row>
      <Row icon={<BookOpen className="w-3.5 h-3.5" aria-hidden />} label="Stories" hint="The stories in Jira that this test covers. The Traceability page shows which stories have a test.">
        {links.stories.map(k => <Fragment key={k}><span className={cx(CHIP, 'bg-brand-50 text-brand-700 border-brand-200')}>{k}{!readOnly && <Remove what={`the story ${k}`} onClick={() => save(() => saveLinks(sessionId, { removeStories: [k] }))} />}</span><JiraName jiraKey={k} seen={seen} /></Fragment>)}
        {readOnly ? (links.stories.length ? null : none) : <AddKey label="story" placeholder="e.g. PROJ-123" disabled={busy} connected={connected} onAdd={key => save(() => saveLinks(sessionId, { addStories: [key] }))} />}
      </Row>
      <Row icon={<Bug className="w-3.5 h-3.5" aria-hidden />} label="Bugs">
        {links.bugs.map(b => (
          // The key and its title: whether it is done is Jira's to say.
          <Fragment key={b.key}><span className={cx(CHIP, 'bg-raised text-ink border-line')}>
            {b.key}
            {!readOnly && <Remove what={`the bug ${b.key}`} onClick={() => save(() => removeBug(sessionId, b.key))} />}
          </span><JiraName jiraKey={b.key} seen={seen} noStatus /></Fragment>))}
        {readOnly ? (links.bugs.length ? null : none) : <AddKey label="bug" placeholder="e.g. PROJ-456" disabled={busy} connected={connected} onAdd={key => save(() => noteBug(sessionId, key))} />}
      </Row>
      <JiraProblem problem={problem} />
      {fromJira.length > 0 && (
        <div className="text-xs text-muted" data-testid="jira-offered">
          Jira shows these for the linked test case:
          <div className="mt-1 flex flex-wrap gap-1.5">
            {fromJira.map(l => <Button key={l.key} size="sm" variant="secondary" disabled={busy} onClick={() => save(() => saveLinks(sessionId, { addStories: [l.key] }))}><Plus className="w-3 h-3" aria-hidden /> {l.key} as a story{l.title && <span className="text-subtle">: {l.title}</span>}</Button>)}
          </div>
        </div>
      )}
      {suggested.length > 0 && (
        <div className="text-xs text-muted" data-testid="link-suggestions">
          The title names {suggested.length === 1 ? 'a key' : 'keys'} it is not linked to:
          <div className="mt-1 flex flex-wrap gap-1.5">
            {suggested.map(s => <Button key={s.key} size="sm" variant="secondary" disabled={busy} onClick={() => save(() => saveLinks(sessionId, s.what === 'story' ? { addStories: [s.key] } : { testCase: s.key }))}><Plus className="w-3 h-3" aria-hidden /> {s.key} as {s.what === 'story' ? 'a story' : 'its linked test case'}</Button>)}
          </div>
        </div>
      )}
    </div>
  );
}
