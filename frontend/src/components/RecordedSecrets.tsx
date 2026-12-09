import { useState } from 'react';
import { toast } from 'sonner';
import { KeyRound } from 'lucide-react';
import { apiFetch } from '../lib/api';

// Passwords and other secrets typed while recording are not kept in the steps: a step
// holds {{NAME}} and the value is stored encrypted with the session. This lists the names
// and lets someone who can edit the session enter a new value (the test account's password
// changed). The current value is never shown; the API does not return it. A run in a
// person's own browser does receive it, to type it: only the person who recorded the test,
// an owner or an admin may start such a run (backend lib/browserRunSecrets.js).
export function RecordedSecrets({ sessionId, names, toEnter = [], readOnly = false, onChanged }: { sessionId: string; names: string[]; /** named by an imported test, with no value here yet */ toEnter?: string[]; readOnly?: boolean; onChanged?: (names: string[]) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const all = [...(names || []), ...toEnter];
  if (all.length === 0) return null;

  async function save(name: string) {
    if (!value) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ secret_names: string[] }>(`/sessions/${sessionId}/secrets/${encodeURIComponent(name)}`, { method: 'PUT', body: JSON.stringify({ value }) });
      toast.success(`${name} updated`);
      setEditing(null); setValue('');
      onChanged?.(r.secret_names);
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex items-start gap-2 text-sm">
      <KeyRound className="w-4 h-4 mt-0.5 text-muted shrink-0" />
      <div className="space-y-1.5 min-w-0">
        <div className="text-muted" data-testid="recorded-secrets-words">
          What you typed into a password field while recording is kept here, hidden. A run types it for you. {readOnly ? 'Someone who can change this test can replace a value.' : '“Replace value” changes it.'}
        </div>
        {/* The rest is for the few who need it: said behind a fold (review 2026-12-07). */}
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none text-brand-700 hover:underline w-fit">More about this</summary>
          {/* Plain words first; the written form of the name only as its technical name (review 2026-12-07, N5). */}
          <div className="mt-1.5 space-y-1" data-testid="recorded-secrets-more">
            <p>The value is locked away and nobody can read it again, not even you: it can only be replaced.</p>
            <p>To sign in as someone else with the same test, save another value under the same name in “Environments” or in a row of “Datasets” (both under “Test setup” in the left menu). A run then types that one instead.</p>
            <p>When a test runs in a person’s own browser, that browser gets the value so it can type it. Only the person who recorded the test, an owner or an admin can start such a run.</p>
            <p className="text-subtle">Technical name: a step holds only the name, written <code className="text-xs">{`{{${all[0]}}}`}</code>. The value is stored encrypted, and no key or connected app can read it.</p>
          </div>
        </details>
        <ul className="space-y-1">
          {all.map(name => (
            <li key={name} className="flex items-center gap-2 flex-wrap">
              <code className="text-xs bg-raised border border-line rounded px-1.5 py-0.5">{name}</code>
              {toEnter.includes(name) && editing !== name && <span className="text-xs text-warning-fg">Not set: this test was imported without it</span>}
              {editing === name ? (
                <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); save(name); }}>
                  <input type="password" autoComplete="off" autoFocus value={value} onChange={e => setValue(e.target.value)} placeholder="New value" className="border border-line-strong rounded px-2 py-1 text-sm w-48" />
                  <button type="submit" disabled={busy || !value} className="px-2 py-1 rounded text-xs font-medium bg-brand-600 text-white hover:bg-brand-hover disabled:opacity-50">Save</button>
                  <button type="button" className="text-xs text-muted hover:text-ink" onClick={() => { setEditing(null); setValue(''); }}>Cancel</button>
                </form>
              ) : (
                !readOnly && <button className="text-xs text-brand-700 hover:underline" onClick={() => { setEditing(name); setValue(''); }}>{toEnter.includes(name) ? 'Enter value' : 'Replace value'}</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
