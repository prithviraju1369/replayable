// A Jira bug when a scheduled run of a test fails, made as the person whose schedule it is (backend
// services/jiraAutoBugService.js askForSchedule). Kept on the server for this person and test, so it
// holds for each of their schedules of that test, on every computer of theirs.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Select } from '../ui';
import { jiraBugSpaces, jiraBugTypes, jiraScheduleAskEnd, jiraScheduleAskSet, useJira, type JiraScheduleAsk } from '../lib/jira';

const lastChoice = (): { space?: string; typeId?: string; picture?: boolean } => { try { return JSON.parse(localStorage.getItem('replayable.batchBugs') || '{}') || {}; } catch { return {}; } };

export function ScheduleJiraBugs({ sessionId, ask, onChange }: { sessionId: string; ask: JiraScheduleAsk | null; onChange: (a: JiraScheduleAsk | null) => void }) {
  const j = useJira();
  const [open, setOpen] = useState(false);
  const [spaces, setSpaces] = useState<{ key: string; name: string }[] | null>(null);
  const [space, setSpace] = useState('');
  const [types, setTypes] = useState<{ id: string; name: string }[] | null>(null);
  const [typeId, setTypeId] = useState('');
  const [picture, setPicture] = useState(() => lastChoice().picture !== false);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open || spaces) return;
    jiraBugSpaces().then(list => { setSpaces(list); const last = lastChoice().space; setSpace(last && list.some(x => x.key === last) ? last : list.length === 1 ? list[0].key : ''); }, (e: any) => setProblem(e.message || 'Jira could not be asked'));
  }, [open, spaces]);
  useEffect(() => {
    if (!space) return;
    let live = true; setTypes(null); setTypeId('');
    jiraBugTypes(space).then(t => {
      if (!live) return;
      const last = lastChoice();
      setTypes(t.types); setTypeId(last.space === space && last.typeId && t.types.some(x => x.id === last.typeId) ? last.typeId : t.bug || '');
    }, (e: any) => { if (live) setProblem(e.message || 'Jira could not be asked'); });
    return () => { live = false; };
  }, [space]);

  if (!j?.available || !j.site) return null;
  const connected = !!j.you?.connected;

  async function save(body: { space: string; typeId: string; picture: boolean }) {
    setSaving(true); setProblem('');
    try {
      const a = await jiraScheduleAskSet(sessionId, body);
      try { localStorage.setItem('replayable.batchBugs', JSON.stringify(body)); } catch { /* not kept */ }
      onChange(a); setOpen(false); toast.success('A Jira bug will be made when a scheduled run of this test fails');
    } catch (e: any) { setProblem(e.message || 'Could not save'); }
    finally { setSaving(false); }
  }
  async function end() {
    setSaving(true);
    try { await jiraScheduleAskEnd(sessionId); onChange(null); setOpen(false); }
    catch (e: any) { toast.error(e.message || 'Could not change'); }
    finally { setSaving(false); }
  }

  if (ask) {
    return (
      <div className="text-xs mt-1" data-testid="schedule-jira-bugs">
        {ask.stopped ? (
          <span className="text-warning-fg">Jira bugs stopped: {ask.stopped.words} </span>
        ) : (
          <span className="text-muted">Jira bug when it fails: {ask.space} · {ask.kind}{ask.picture ? ', with the screenshot' : ''}. None while the earlier bug of the same failure is open; at most 5 a day. </span>
        )}
        {ask.stopped && ask.space && ask.typeId && <button className="text-brand-600 hover:underline mr-2" disabled={saving} onClick={() => save({ space: ask.space!, typeId: ask.typeId!, picture: ask.picture })}>Turn on again</button>}
        <button className="text-brand-600 hover:underline" disabled={saving} onClick={end}>Stop</button>
        {problem && <div className="text-danger-fg mt-0.5">{problem}</div>}
      </div>
    );
  }
  const off = !connected;
  return (
    <div className="text-xs mt-1" data-testid="schedule-jira-bugs">
      <label className={`inline-flex items-center gap-1.5 ${off ? 'opacity-60' : 'cursor-pointer'}`}>
        <input type="checkbox" disabled={off} checked={open} onChange={e => { setOpen(e.target.checked); setProblem(''); }} /> Create a Jira bug when it fails
      </label>
      {!connected && <span className="text-muted"> · Connect your Jira account in Settings first: the bugs are made as you.</span>}
      {open && (
        <div className="mt-1.5 space-y-1.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <Select aria-label="Jira space for the bugs" value={space} disabled={!spaces} onChange={e => setSpace(e.target.value)} className="flex-1 text-sm">
              <option value="" disabled>{spaces ? 'Choose a space' : 'Asking Jira…'}</option>
              {spaces?.map(x => <option key={x.key} value={x.key}>{x.key} · {x.name}</option>)}
            </Select>
            <Select aria-label="Kind of issue for the bugs" value={typeId} disabled={!types} onChange={e => setTypeId(e.target.value)} className="flex-1 text-sm">
              {!types ? <option value="">{space ? 'Asking Jira…' : 'Choose a space first'}</option> : <option value="" disabled>Choose a kind</option>}
              {types?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </div>
          <label className="flex items-start gap-1.5 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={picture} onChange={e => setPicture(e.target.checked)} />
            <span className="text-ink">Add the screenshot of the step that failed<span className="block text-muted">It shows the page as the test saw it. Only when Replayable keeps it online: a computer set to keep its screenshots sends none.</span></span>
          </label>
          <p className="text-muted">Made as you when a run your schedule starts fails, for each of your schedules of this test. Not for a run the site refused or that checked nothing, none while the earlier bug of the same failure is open in Jira, at most 5 a day. What was typed into the site is left out.</p>
          <div className="flex gap-2">
            <Button onClick={() => save({ space, typeId, picture })} disabled={saving || !space || !typeId}>{saving ? 'Saving…' : 'Save'}</Button>
            <Button variant="secondary" onClick={() => { setOpen(false); setProblem(''); }}>Cancel</Button>
          </div>
          {problem && <p className="text-danger-fg">{problem}</p>}
        </div>
      )}
    </div>
  );
}
