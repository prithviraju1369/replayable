// Settings → Zephyr: results of finished batches to Zephyr (backend services/zephyrService.js). An owner
// or admin gives the workspace's Zephyr key once; it is never shown again. Hidden where Zephyr is not open.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { Badge, Button, Callout, Field, Input, Select } from '../ui';
import { useConfirm } from '../ui/confirm';
import { DateTime } from '../ui/format';

interface ZephyrState { available: boolean; on: boolean; region?: string; since?: string; sentAt?: string | null; projects?: string[]; canChange?: boolean; by?: string | null; stopped?: { code: string; words: string } | null }
interface ZephyrProject { key: string; testCases: number; chosen: boolean }
const REGIONS: [string, string][] = [['us', 'United States'], ['eu', 'Europe'], ['au', 'Australia'], ['de', 'Germany']];

export function ZephyrSettingsSection() {
  const { type } = useAuth();
  const confirm = useConfirm();
  const [z, setZ] = useState<ZephyrState | null>(null);
  const [region, setRegion] = useState('us');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [projects, setProjects] = useState<ZephyrProject[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => { let live = true; apiFetch<{ zephyr: ZephyrState }>('/zephyr').then(d => { if (live) setZ(d.zephyr); }, () => {}); return () => { live = false; }; }, []);
  if (type !== 'user' || !z?.available) return null;
  const save = async () => {
    setBusy(true);
    try {
      const d = await apiFetch<{ zephyr: ZephyrState }>('/zephyr', { method: 'PUT', body: JSON.stringify({ region, token: key }) }); setZ(d.zephyr); setKey(''); setEditing(false);
      const where = REGIONS.find(r => r[0] === d.zephyr.region)?.[1];
      toast.success(`${d.zephyr.projects?.length ? 'The new token is saved: what waited is sent now.' : 'Zephyr is connected. Now choose the projects results go to.'}${where && d.zephyr.region !== region ? ` Your Zephyr data lives in ${where}.` : ''}`);
    }
    catch (e: any) { toast.error(e.message || 'Zephyr did not take it'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Disconnect Zephyr?', message: 'No more results go to Zephyr. What is there stays.', confirmLabel: 'Disconnect' }))) return;
    setBusy(true);
    try { await apiFetch('/zephyr', { method: 'DELETE' }); setZ({ ...z, on: false, region: undefined, stopped: null }); toast.success('Zephyr is disconnected'); }
    catch (e: any) { toast.error(e.message || 'That did not work'); } finally { setBusy(false); }
  };
  const connected = !!z.region;
  const chooseProjects = async () => {
    setBusy(true);
    try { const d = await apiFetch<{ projects: ZephyrProject[] }>('/zephyr/projects'); setProjects(d.projects); setPicked(new Set(d.projects.filter(p => p.chosen).map(p => p.key))); }
    catch (e: any) { toast.error(e.message || 'Zephyr could not be asked'); } finally { setBusy(false); }
  };
  const saveProjects = async () => {
    setBusy(true);
    try { const d = await apiFetch<{ zephyr: ZephyrState }>('/zephyr/projects', { method: 'PUT', body: JSON.stringify({ projects: [...picked] }) }); setZ(d.zephyr); setProjects(null); toast.success('Saved'); }
    catch (e: any) { toast.error(e.message || 'That did not work'); } finally { setBusy(false); }
  };
  const toggle = (k: string) => setPicked(p => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <section className="bg-card border border-line rounded-lg p-4 space-y-3" id="zephyr" data-testid="zephyr-settings">
      <div>
        <h2 className="font-medium text-ink flex items-center gap-2">Zephyr {z.on && <Badge tone="success">Connected</Badge>}{z.stopped && <Badge tone="warning">Stopped</Badge>}</h2>
        <p className="text-sm text-muted mt-0.5">A batch that finishes becomes a test cycle in each Zephyr project you choose here, with one execution for each test case it ran (a key such as TT-T12, linked on a test's own page): Pass, Fail, Blocked, or Not Executed for one that checked nothing. A test case that ran in several browsers, devices or data rows gets the worst of them, so it shows Pass only when every run passed. A single run (not in a batch) goes to a cycle of its day, "Replayable: single runs, date". A failed execution shows its Jira bug next to it: the one made from that run, or the open one it failed by again (when this token is for the Jira site connected here).</p>
      </div>
      {z.stopped && <Callout tone="warning" title="Nothing goes to Zephyr now"><p>{z.stopped.words}</p></Callout>}
      {connected && !z.projects?.length && !z.stopped && <Callout tone="info" title="Choose the projects"><p>Nothing is sent until an owner or admin chooses the Zephyr projects results go to.</p></Callout>}
      {connected && !editing && (
        <p className="text-sm text-muted">{!!z.projects?.length && <>To {z.projects.join(', ')}. </>}Data in {REGIONS.find(r => r[0] === z.region)?.[1] ?? z.region}{z.by && <>, key given by {z.by}</>}.{z.sentAt ? <> Last sent <DateTime value={z.sentAt} />.</> : ' Nothing sent yet.'}</p>
      )}
      {z.canChange && (!connected || editing) && (
        <div className="space-y-2">
          <Field label="Where your Zephyr data lives" hint="Not sure? Leave it: Replayable tries all four and keeps the one your token belongs to."><Select value={region} onChange={e => setRegion(e.target.value)} aria-label="Zephyr region">{REGIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Zephyr API access token" hint="In Jira: Settings, General settings, Apps, Zephyr API Access Tokens (or your profile picture, Zephyr API Access Tokens), then Create access token. Use the token of a Jira user who has Zephyr, as for a pipeline. It is kept encrypted and never shown again.">
            <Input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} className="w-full font-mono" aria-label="Zephyr key" />
          </Field>
          <div className="flex gap-2">
            <Button disabled={busy || key.trim().length < 20} onClick={save}>{busy ? 'Checking…' : connected ? 'Save' : 'Connect Zephyr'}</Button>
            {editing && <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </div>
      )}
      {z.canChange && connected && !editing && projects && (
        <fieldset className="space-y-2" data-testid="zephyr-projects">
          <legend className="text-sm text-ink">Send results to these Zephyr projects</legend>
          {!projects.length && <p className="text-sm text-muted">Zephyr shows no project with this key.</p>}
          {projects.map(p => (
            <label key={p.key} className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={picked.has(p.key)} onChange={() => toggle(p.key)} />
              <span className="font-mono">{p.key}</span><span className="text-muted">· {p.testCases} {p.testCases === 1 ? 'test case' : 'test cases'} linked here</span>
            </label>
          ))}
          <div className="flex gap-2"><Button disabled={busy} onClick={saveProjects}>Save</Button><Button variant="ghost" disabled={busy} onClick={() => setProjects(null)}>Cancel</Button></div>
        </fieldset>
      )}
      {z.canChange && connected && !editing && !projects && (
        <div className="flex gap-2">
          <Button variant={z.projects?.length ? 'secondary' : 'primary'} disabled={busy || !!z.stopped} onClick={chooseProjects}>{z.projects?.length ? 'Change projects' : 'Choose projects'}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => { setRegion(z.region || 'us'); setEditing(true); }}>Give a new token</Button>
          <Button variant="secondary" disabled={busy} onClick={remove}>Disconnect</Button>
        </div>
      )}
      {!z.canChange && !connected && <p className="text-sm text-muted">An owner or admin of this workspace connects Zephyr.</p>}
    </section>
  );
}
