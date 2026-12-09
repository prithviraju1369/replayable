// A failed run in words: the person reads and edits it first. Connected to Jira, they create the bug
// there as themselves (related to the test's story and test case, a link back to the run, noted on the
// test); otherwise, or for another tool, they copy it and note the key their tool gave the bug.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, ExternalLink } from 'lucide-react';
import { Button, Callout, Field, Input, Select, Textarea, useDialog } from '../ui';
import { jiraBugSpaces, jiraBugTypes, jiraCreateBug, spaceOfKey, useJira, type JiraBugMade } from '../lib/jira';
import { fetchLinks, noteBug } from '../lib/api';
import { bugText, type BugInput, type TestLinks } from '../lib/traceability';

export function ReportBugDialog({ sessionId, runId, input, onClose }: { sessionId: string; runId: string; input: Omit<BugInput, 'testCase' | 'stories'>; onClose: () => void }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  const [links, setLinks] = useState<TestLinks | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  // Jira, for a person connected to it: the space and kind of issue, one id for this form.
  const connected = !!useJira()?.you?.connected;
  const [formId] = useState(() => crypto.randomUUID());
  const [spaces, setSpaces] = useState<{ key: string; name: string }[] | null>(null);
  const [space, setSpace] = useState('');
  const [types, setTypes] = useState<{ id: string; name: string }[] | null>(null);
  const [typeId, setTypeId] = useState('');
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<JiraBugMade | null>(null);
  const [jiraProblem, setJiraProblem] = useState('');
  // Jira is asked only once the person chooses to create it there.
  const [wantJira, setWantJira] = useState(false);
  const [withPicture, setWithPicture] = useState(true);
  useEffect(() => {
    if (!connected || !links || !wantJira) return;
    let live = true;
    jiraBugSpaces().then(list => {
      if (!live) return;
      setSpaces(list);
      // The space of the test's own story or test case, when Jira lets this person create there;
      // otherwise the person chooses: never one that only happens to come first.
      const own = [...links.stories, links.testCase ?? ''].map(spaceOfKey).find(k => k && list.some(s => s.key === k));
      setSpace(own || (list.length === 1 ? list[0].key : ''));
    }, (e: any) => { if (live) setJiraProblem(e.message || 'Jira could not be asked'); });
    return () => { live = false; };
  }, [connected, links, wantJira]);
  useEffect(() => {
    if (!space) return;
    let live = true;
    setTypes(null); setTypeId('');
    jiraBugTypes(space).then(t => { if (live) { setTypes(t.types); setTypeId(t.bug || t.types[0]?.id || ''); } }, (e: any) => { if (live) setJiraProblem(e.message || 'Jira could not be asked'); });
    return () => { live = false; };
  }, [space]);
  const make = async () => {
    if (!space || !typeId || !title.trim()) return;
    setMaking(true);
    try {
      const r = await jiraCreateBug({ formId, sessionId, runId, space, typeId, title, text, picture: withPicture });
      setMade(r);
      toast.success(`${r.key} is in Jira${r.noted === false ? '' : ' and noted on this test'}`);
    } catch (err: any) { toast.error(err.message || 'Jira did not create it'); } finally { setMaking(false); }
  };
  useEffect(() => {
    let live = true;
    const fill = (l: TestLinks | null) => { if (!live) return; setLinks(l); const b = bugText({ ...input, testCase: l?.testCase ?? null, stories: l?.stories ?? [] }); setTitle(b.title); setText(b.text); };
    fetchLinks(sessionId).then(fill).catch(() => fill(null));
    return () => { live = false; };
    // Written once, when it opens: what the person edits stays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, runId]);
  const open = links?.bugs.filter(b => b.status === 'open') ?? [];
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${title}\n\n${text}`); toast.success('Copied. Paste it into a new bug in your tool.'); } catch { toast.error('Your browser did not allow copying. Select the text and copy it by hand.'); }
  };
  const save = async () => {
    if (!key.trim()) return;
    setSaving(true);
    try { await noteBug(sessionId, key.trim(), runId); toast.success(`${key.trim().toUpperCase()} is saved on the test, with this run`); onClose(); } catch (err: any) { toast.error(err.message || 'It could not be saved'); } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4">
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Report a bug" tabIndex={-1} className="bg-card rounded-xl shadow-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-6 space-y-4">
        <h2 className="text-lg font-semibold text-ink">Report a bug</h2>
        {open.length > 0 && <Callout tone="info" title={`This test already names ${open.length === 1 ? 'a bug' : 'bugs'}: ${open.map(b => b.key).join(', ')}`}><p>If this is the same failure, you may not need a new one.</p></Callout>}
        <Field label="Title"><Input value={title} onChange={e => setTitle(e.target.value)} className="w-full" /></Field>
        <Field label="Text" hint="Read it before you share it: what the site showed and what the test typed are in it. Passwords and other saved secrets are left out."><Textarea value={text} onChange={e => setText(e.target.value)} rows={14} className="w-full font-mono text-xs" /></Field>
        {connected && (
          <div className="border-t border-line pt-4 space-y-3" data-testid="jira-bug">
            <h3 className="text-sm font-medium text-ink">Create it in Jira</h3>
            {made ? (
              <Callout tone="success" title={`${made.key} is in Jira`}>
                <p>{made.found && 'An earlier try had made it already: this is that bug. '}{made.textNotSent && 'This kind of issue has no description, so the text is not in it: copy it in. '}{made.noted === false ? 'It could not be saved on this test: save its ID below.' : 'It is noted on this test, with this run.'}
                  {made.related.length > 0 && <> Related to {made.related.join(', ')}.</>}
                  {made.notRelated.length > 0 && <> Not related to {made.notRelated.join(', ')}: Jira did not allow it.</>}
                  {made.linkedRun === false && <> The link to this run could not be added.</>}
                  {made.picture === 'attached' && <> The screenshot of the failed step is on it.</>}
                  {made.picture === 'none' && <> There was no screenshot to add: this run's screenshots are not kept online.</>}
                  {(made.picture === 'refused' || made.picture === 'failed') && <> Jira did not take the screenshot: add it from the run if you need it.</>}</p>
                {made.url && <p className="mt-1"><a href={made.url} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-1">Open {made.key} in Jira <ExternalLink className="w-3 h-3" aria-hidden /></a></p>}
              </Callout>
            ) : jiraProblem ? <p className="text-sm text-muted">{jiraProblem}</p> : !wantJira ? (
              <Button variant="secondary" onClick={() => setWantJira(true)}>Choose the space and kind…</Button>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Select aria-label="Jira space" value={space} disabled={!spaces} onChange={e => setSpace(e.target.value)} className="flex-1 text-sm">
                    {!spaces ? <option value="">Asking Jira…</option> : <option value="" disabled>Choose a space</option>}
                    {spaces?.map(s => <option key={s.key} value={s.key}>{s.key} · {s.name}</option>)}
                  </Select>
                  <Select aria-label="Kind of issue" value={typeId} disabled={!types} onChange={e => setTypeId(e.target.value)} className="flex-1 text-sm">
                    {!types && <option value="">Asking Jira…</option>}
                    {types?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                </div>
                <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
                  <input type="checkbox" className="mt-0.5" checked={withPicture} onChange={e => setWithPicture(e.target.checked)} />
                  <span>Add the screenshot of the step that failed<span className="block text-xs text-muted">It shows the page as the test saw it, with whatever was on it. Only when Replayable keeps it online: a computer set to keep its screenshots sends none.</span></span>
                </label>
                <p className="text-xs text-muted">Created as you, with the title and text above. It is related to the test's story and linked test case and links back to this run. Its status is Jira's: run the test again whenever you want to check it.</p>
                <Button onClick={make} disabled={making || !space || !typeId || !title.trim()}>{making ? 'Creating…' : 'Create in Jira'}</Button>
              </>
            )}
          </div>
        )}
        <div className={connected ? 'border-t border-line pt-4 space-y-2' : ''}>
          {connected && <h3 className="text-sm font-medium text-ink">Or put it in another tool</h3>}
          <Button variant={connected ? 'secondary' : 'primary'} onClick={copy} disabled={!text}><Copy className="w-4 h-4" aria-hidden /> Copy title and text</Button>
        </div>
        <div className="border-t border-line pt-4">
          <Field label="The bug’s ID in your tracker, for example PROJ-456" hint="Saved on the test, with this run, so the next person sees that the failure is reported.">
            <div className="flex gap-2"><Input value={key} maxLength={60} onChange={e => setKey(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); }} placeholder="PROJ-456" aria-label="The bug’s ID in your tracker" className="w-44 font-mono" /><Button variant="secondary" onClick={save} disabled={!key.trim() || saving}>{saving ? 'Saving…' : 'Save the ID with this run'}</Button></div>
          </Field>
        </div>
        <div className="flex justify-end"><Button variant="secondary" onClick={onClose}>Close</Button></div>
      </div>
    </div>
  );
}
