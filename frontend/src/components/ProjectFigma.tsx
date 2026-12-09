import { useState } from 'react';
import { toast } from 'sonner';
import { Figma } from 'lucide-react';
import type { Project, ProjectFigmaStatus } from '../types';
import { saveProjectFigma, removeProjectFigmaToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Button, Input } from '../ui';
import { DateTime } from '../ui/format';
import { useConfirm } from '../ui/confirm';

const EMPTY: ProjectFigmaStatus = { configured: false, fileKey: null, tokenSaved: false, tokenLast4: null, tokenSavedAt: null };

// The project's Figma connection: the design file its design checks compare against and
// the personal access token the server reads it with. An owner or admin sets it here (this
// is where the recorder sends people); everyone else sees whether it is set up. The token
// is checked with Figma before it is saved, stored encrypted and never shown again: this
// line (saved, last four characters, when) is how you know it is there.
export function ProjectFigma({ project }: { project: Project }) {
  const { canManage } = useAuth();
  const confirm = useConfirm();
  const [status, setStatus] = useState<ProjectFigmaStatus>(project.figma || { ...EMPTY, fileKey: project.figma_file_key, tokenSaved: !!project.has_figma_token });
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function start() { setFile(status.fileKey ? `https://www.figma.com/design/${status.fileKey}` : ''); setToken(''); setError(''); setOpen(true); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const body: { file?: string; token?: string } = {};
    const currentFile = status.fileKey ? `https://www.figma.com/design/${status.fileKey}` : '';
    if (file.trim() !== currentFile) body.file = file.trim();
    if (token.trim()) body.token = token.trim();
    if (body.file === undefined && !body.token) { setOpen(false); return; }
    setBusy(true);
    try {
      const r = await saveProjectFigma(project.id, body);
      setStatus(r.project.figma || EMPTY);
      setOpen(false); setToken('');
      toast.success(r.fileName ? `Figma connected: ${r.fileName}` : 'Figma settings saved');
    } catch (err: any) {
      setError(err.message || 'Could not save the Figma settings');
    } finally { setBusy(false); }
  }

  async function removeToken() {
    if (!(await confirm({ title: 'Remove the Figma token?', message: 'Design checks in this project stop working until a new token is saved. The token is deleted from Replayable; it stays valid at Figma until you revoke it there.', confirmLabel: 'Remove token', danger: true }))) return;
    setBusy(true);
    try {
      const r = await removeProjectFigmaToken(project.id);
      setStatus(r.project.figma || EMPTY);
      setOpen(false);
      toast.success('Figma token removed');
    } catch (err: any) { toast.error(err.message || 'Could not remove the token'); } finally { setBusy(false); }
  }

  const summary = status.configured
    ? <>Figma connected · token ending <span className="font-mono">{status.tokenLast4 || '····'}</span>{status.tokenSavedAt && <> · saved <DateTime value={status.tokenSavedAt} /></>}</>
    : status.tokenSaved ? 'Figma token saved, no file yet'
    : status.fileKey ? 'Figma file set, no token yet'
    : 'Figma not connected';

  return (
    <div className="mt-3" data-testid="project-figma">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <Figma className="w-3.5 h-3.5 shrink-0" aria-hidden />
        <span>{summary}</span>
        {canManage
          ? !open && <button type="button" onClick={start} className="text-brand-700 hover:underline font-medium">{status.configured ? 'Change' : 'Set up Figma'}</button>
          : !status.configured && <span className="text-subtle">An owner or admin can connect it for design checks.</span>}
      </div>
      {open && (
        <form onSubmit={save} className="mt-2 space-y-2 rounded-lg border border-line bg-raised p-3">
          <label className="block text-xs font-medium text-muted">Figma file link
            <Input value={file} onChange={e => setFile(e.target.value)} placeholder="https://www.figma.com/design/…" className="mt-1 w-full text-sm" aria-label="Figma file link" />
          </label>
          <label className="block text-xs font-medium text-muted">Personal access token
            <Input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder={status.tokenSaved ? `Saved, ending ${status.tokenLast4 || '····'}. Type a new one to replace it` : 'figd_…'} className="mt-1 w-full text-sm font-mono" aria-label="Figma personal access token" />
          </label>
          <p className="text-xs text-subtle">In Figma: Settings → Security → Personal access tokens, with read access to file content. The token is checked by opening the file, then stored encrypted and never shown again.</p>
          {error && <p className="text-xs text-danger-fg" role="alert">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={busy}>{busy ? 'Checking with Figma…' : 'Save'}</Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            {status.tokenSaved && <Button type="button" size="sm" variant="ghost" onClick={removeToken} disabled={busy}>Remove token</Button>}
          </div>
        </form>
      )}
    </div>
  );
}
