import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../ui/confirm';
import { DateTime } from '../ui/format';

// Assistant apps (Claude, ChatGPT, Cursor …) a person connected through the standard
// sign-in for the MCP server. A person sees their own; an owner or admin sees everybody's.
interface ConnectedApp { id: string; app: string; appUri: string | null; sendsTo: string; email: string; mine: boolean; createdAt: string; lastUsedAt: string | null }

export function ConnectedAppsSection() {
  const { org, type, canManage } = useAuth();
  const confirm = useConfirm();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const address = `${window.location.origin}/api/mcp`;

  async function load() {
    try { setApps((await apiFetch<{ apps: ConnectedApp[] }>('/oauth/grants')).apps); } catch { setApps([]); }
  }
  useEffect(() => { if (type === 'user') load(); }, [org?.id, type]);
  if (type !== 'user') return null;

  async function remove(a: ConnectedApp) {
    if (!(await confirm({ title: `Remove ${a.app}?`, message: 'It stops working at once. It can be connected again from the app.', confirmLabel: 'Remove', danger: true }))) return;
    try { await apiFetch(`/oauth/grants/${a.id}/revoke`, { method: 'POST' }); toast.success(`${a.app} removed`); await load(); }
    catch (e: any) { toast.error(e.message); }
  }

  return (
    <section className="bg-card border border-line rounded-lg p-4 space-y-3" id="connected-apps">
      <div>
        <h2 className="font-medium text-ink">Connected apps</h2>
        <p className="text-sm text-muted mt-0.5" data-testid="apps-who">Only if you want an AI assistant such as Claude, ChatGPT or Cursor to run your tests and read the results for you. Each person connects their own; nobody needs it to use Replayable.</p>
        <p className="text-xs text-muted mt-1">
          In the assistant, add a connector (technical name: MCP server) with this address, and approve it when your browser opens. The assistant can start runs and read; it cannot create or change tests.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <code className="text-xs bg-raised border border-line rounded px-2 py-1.5 break-all flex-1">{address}</code>
          <button onClick={() => navigator.clipboard.writeText(address).then(() => toast.success('Address copied'))} className="px-3 py-1.5 rounded text-sm font-medium border border-line-strong text-ink hover:bg-raised">Copy</button>
        </div>
        <p className="text-sm text-muted mt-2">Using Claude? Replayable is in Claude's connector directory: <a href="https://claude.ai/directory/replayable" target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">Add Replayable to Claude</a> and sign in when asked.</p>
      </div>
      {apps && apps.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-subtle"><th className="py-1 pr-3 font-medium">App</th>{canManage && <th className="py-1 pr-3 font-medium">Connected by</th>}<th className="py-1 pr-3 font-medium">Connected</th><th className="py-1 pr-3 font-medium">Last used</th><th /></tr></thead>
            <tbody>
              {apps.map(a => (
                <tr key={a.id} className="border-t border-line">
                  <td className="py-2 pr-3"><div className="text-ink">{a.app}</div><div className="text-xs text-subtle break-all">returns to {a.sendsTo}</div></td>
                  {canManage && <td className="py-2 pr-3 text-muted">{a.mine ? 'You' : a.email}</td>}
                  <td className="py-2 pr-3 text-muted"><DateTime value={a.createdAt} /></td>
                  <td className="py-2 pr-3 text-muted">{a.lastUsedAt ? <DateTime value={a.lastUsedAt} /> : 'Not yet'}</td>
                  <td className="py-2 text-right"><button onClick={() => remove(a)} className="text-sm text-danger-fg hover:underline">Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : apps ? <p className="text-sm text-subtle">No app is connected.</p> : null}
    </section>
  );
}
