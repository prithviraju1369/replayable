import { useState } from 'react';
import { toast } from 'sonner';
import { Figma } from 'lucide-react';
import type { Project, ProjectFigmaStatus } from '../types';
import { saveProjectFigma, removeProjectFigmaToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Button, Input } from '../ui';
import { DateTime } from '../ui/format';
import { useConfirm } from '../ui/confirm';

const EMPTY: ProjectFigmaStatus = { configured: false, tokenSaved: false, tokenLast4: null, tokenSavedAt: null };

export const FIGMA_HINT = 'In Figma: Settings → Security → Personal access tokens, with read access to file content. Any Figma file this token can open can be used in design checks: the link is pasted in the recorder when a check is added. The token is stored encrypted and never shown again.';

// The project's Figma token: the one thing a project keeps for design checks. Each design check names its own
// Figma file (the link is pasted in the recorder). Any member who is not a viewer saves or removes it here (this
// is where the recorder sends people). The token is checked with Figma before it is saved, stored encrypted and
// never shown again: this line (saved, last four characters, when) is how you know it is there.
export function ProjectFigma({ project }: { project: Project }) {
  const { viewOnly } = useAuth();
  const confirm = useConfirm();
  const [status, setStatus] = useState<ProjectFigmaStatus>(project.figma || { ...EMPTY, configured: !!project.has_figma_token, tokenSaved: !!project.has_figma_token });
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function start() { setLink(''); setToken(''); setError(''); setOpen(true); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!token.trim()) { setError('Paste the token first.'); return; }
    setBusy(true);
    try {
      const r = await saveProjectFigma(project.id, link.trim() ? { token: token.trim(), link: link.trim() } : { token: token.trim() });
      setStatus(r.project.figma || EMPTY);
      setOpen(false); setToken(''); setLink('');
      toast.success(r.fileName ? `Figma token saved. It opens “${r.fileName}”.` : r.unchecked ? 'Figma token saved. Figma would not confirm it without a file; the first design you open will tell.' : 'Figma token saved');
    } catch (err: any) {
      setError(err.message || 'Could not save the Figma token');
    } finally { setBusy(false); }
  }

  async function removeToken() {
    if (!(await confirm({ title: 'Remove the Figma token?', message: 'Design checks in this project cannot be read until a new token is saved. The token is deleted from Replayable; it stays valid at Figma until you revoke it there.', confirmLabel: 'Remove token', danger: true }))) return;
    setBusy(true);
    try {
      const r = await removeProjectFigmaToken(project.id);
      setStatus(r.project.figma || EMPTY);
      setOpen(false);
      toast.success('Figma token removed');
    } catch (err: any) { toast.error(err.message || 'Could not remove the token'); } finally { setBusy(false); }
  }

  const summary = status.configured
    ? <>Figma token saved · its last characters are <span className="font-mono">…{status.tokenLast4 || '····'}</span>{status.tokenSavedAt && <> · saved <DateTime value={status.tokenSavedAt} /></>}</>
    : 'No Figma token yet';

  return (
    <div className="mt-3" data-testid="project-figma">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <Figma className="w-3.5 h-3.5 shrink-0" aria-hidden />
        <span>{summary}</span>
        {!viewOnly
          ? !open && <button type="button" onClick={start} className="text-brand-700 hover:underline font-medium">{status.configured ? 'Change' : 'Add a Figma token'}</button>
          : <span className="text-subtle">A member can add a Figma token for design checks.</span>}
      </div>
      {open && !viewOnly && (
        <form onSubmit={save} className="mt-2 space-y-2 rounded-lg border border-line bg-raised p-3">
          <label className="block text-xs font-medium text-muted">Personal access token
            <Input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder={status.tokenSaved ? `Saved (…${status.tokenLast4 || '····'}). Type a new one to replace it` : 'figd_…'} className="mt-1 w-full text-sm font-mono" aria-label="Figma personal access token" />
          </label>
          <label className="block text-xs font-medium text-muted">A Figma link to try it with (optional)
            <Input value={link} onChange={e => setLink(e.target.value)} placeholder="https://www.figma.com/design/…" className="mt-1 w-full text-sm" aria-label="A Figma link to try the token with" />
            <span className="block mt-1 font-normal text-subtle">The token is checked by opening that file. Without a link, the first design you open tells whether it works.</span>
          </label>
          <p className="text-xs text-subtle">{FIGMA_HINT}</p>
          {error && <p className="text-xs text-danger-fg" role="alert">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={busy}>{busy ? 'Checking with Figma…' : 'Save token'}</Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            {status.tokenSaved && <Button type="button" size="sm" variant="ghost" onClick={removeToken} disabled={busy}>Remove token</Button>}
          </div>
        </form>
      )}
    </div>
  );
}
