import { useState, useEffect } from 'react';
import { CloudAddressNote } from '../components/CloudAddressNote';
import type { FormEvent, ReactNode } from 'react';
import { Globe, Plus, Trash2, Pencil, Check, X, Copy, Lock, ChevronDown, ChevronRight } from 'lucide-react';
import { createEnvironment, deleteEnvironment } from '../lib/api';
import { browserSettingProblem,
  listEnvironments, listEnvVariables, saveEnvVariable, patchEnvVariable, removeEnvVariable,
  renameEnvironment, duplicateEnvironment, environmentUsage,
  keyProblem, typedKey, guessSecret, isTransportKey, ADVANCED_KEYS, cleanWebAddress, WEB_ADDRESS_EXAMPLE,
} from '../lib/envData';
import type { EnvVariable } from '../lib/envData';
import type { Environment } from '../types';
import { useConfirm } from '../ui/confirm';
import { toast } from 'sonner';
import { usePageTitle, PageHeader, Button, IconButton, Input, Select, Card, Callout, EmptyState, Badge } from '../ui';
import { formatDateTime } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { VIEW_ONLY_WHY } from '../lib/viewOnly';

const HEADER_PREFIX = 'HEADER_';
const headerNameFromKey = (key: string) => key.slice(HEADER_PREFIX.length).replace(/_/g, '-');
const keyFromHeaderName = (name: string) => HEADER_PREFIX + name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const isAdvancedKey = (key: string) => (ADVANCED_KEYS as readonly string[]).includes(key);
const byKey = (a: EnvVariable, b: EnvVariable) => a.key.localeCompare(b.key);
const failed = (err: any, fallback: string) => toast.error(err?.message || fallback);

// "Changed by Ada on 14 Nov 2026, 10:32", shown on hover.
function changedBy(v: EnvVariable): string | undefined {
  if (!v.updated_at) return undefined;
  return `Changed${v.updated_by_name ? ` by ${v.updated_by_name}` : ''} on ${formatDateTime(v.updated_at)}`;
}

// A name field that says what is wrong and offers the fix ("my-key" → MY_KEY).
function KeyHint({ value, onFix }: { value: string; onFix: (fixed: string) => void }) {
  const problem = value.trim() ? keyProblem(value) : null;
  if (!problem) return null;
  return (
    <p className="text-xs text-danger-fg mt-1">
      {problem.message}.{' '}
      {problem.suggestion && <button type="button" className="underline font-medium" onClick={() => onFix(problem.suggestion!)}>Use {problem.suggestion}</button>}
    </p>
  );
}

// ── Variable row ──────────────────────────────────────────────────────────────

function VarRow({ envId, variable, canManage, onDeleted, onReplaced }: {
  envId: string;
  variable: EnvVariable;
  canManage: boolean;
  onDeleted: (key: string) => void;
  onReplaced: (oldKey: string, v: EnvVariable) => void;
}) {
  const confirm = useConfirm();
  const [editing, setEditing] = useState<'value' | 'key' | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  function startValue() { setDraft(variable.is_secret ? '' : (variable.value ?? '')); setEditing('value'); }
  function startKey() { setDraft(variable.key); setEditing('key'); }
  function cancel() { setEditing(null); setDraft(''); }

  async function saveValue() {
    // A secret's field starts empty (its value is never shown): nothing typed = nothing changed.
    const next = variable.is_secret ? draft : draft.trim();
    if (variable.is_secret && next === '') { cancel(); return; }
    if (!variable.is_secret && next === (variable.value ?? '')) { cancel(); return; }
    setSaving(true);
    try {
      const { variable: updated } = await saveEnvVariable(envId, variable.key, next);
      onReplaced(variable.key, updated);
      toast.success(`${variable.key} saved`);
      cancel();
    } catch (e) { failed(e, 'Could not save the value'); }
    finally { setSaving(false); }
  }

  async function saveKey() {
    const next = draft.trim();
    if (next === variable.key) { cancel(); return; }
    if (keyProblem(next)) return;
    setSaving(true);
    try {
      const { variable: updated } = await patchEnvVariable(envId, variable.key, { key: next });
      onReplaced(variable.key, updated);
      toast.success(`Renamed to ${updated.key}. Steps that say {{${variable.key}}} must be changed to {{${updated.key}}}.`, { duration: 8000 });
      cancel();
    } catch (e) { failed(e, 'Could not rename the value'); }
    finally { setSaving(false); }
  }

  async function makeSecret() {
    if (!(await confirm({
      title: `Make ${variable.key} a secret?`,
      message: 'Its value is stored encrypted and never shown again in the dashboard or the API. A test that uses it can still type it: on a computer that runs tests, and in the own browser of an owner or admin who starts a run there. This cannot be undone: a secret can be replaced or deleted, not made readable.',
      confirmLabel: 'Make secret',
    }))) return;
    try {
      const { variable: updated } = await patchEnvVariable(envId, variable.key, { isSecret: true });
      onReplaced(variable.key, updated);
    } catch (e) { failed(e, 'Could not make the value secret'); }
  }

  async function handleDelete() {
    if (!(await confirm({ title: `Delete "${variable.key}"?`, message: `Steps that use {{${variable.key}}} will have no value on this environment.`, confirmLabel: 'Delete value', danger: true }))) return;
    try {
      await removeEnvVariable(envId, variable.key);
      onDeleted(variable.key);
    } catch (e) { failed(e, 'Could not delete the value'); }
  }

  return (
    <tr className="group hover:bg-raised border-b border-line last:border-0" title={changedBy(variable)}>
      <td className="px-4 py-2.5 w-56 align-top">
        {editing === 'key' ? (
          <form onSubmit={e => { e.preventDefault(); saveKey(); }}>
            <div className="flex items-center gap-1">
              <Input autoFocus value={draft} onChange={e => setDraft(typedKey(e.target.value))} onKeyDown={e => e.key === 'Escape' && cancel()} className="font-mono !h-8" aria-label="Name" invalid={!!keyProblem(draft)} />
              <IconButton label="Save name" size="sm" type="submit" disabled={saving || !!keyProblem(draft)}><Check /></IconButton>
              <IconButton label="Cancel" size="sm" onClick={cancel}><X /></IconButton>
            </div>
            <KeyHint value={draft} onFix={setDraft} />
          </form>
        ) : (
          <div className="flex items-center gap-1">
            <span className="font-mono text-sm font-medium text-ink break-all">{variable.key}</span>
            {canManage && <IconButton label={`Rename ${variable.key}`} size="sm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={startKey}><Pencil /></IconButton>}
          </div>
        )}
      </td>
      <td className="px-4 py-2.5 align-top">
        {editing === 'value' ? (
          <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); saveValue(); }}>
            <Input autoFocus value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => e.key === 'Escape' && cancel()}
              type={variable.is_secret ? 'password' : 'text'} autoComplete="off" placeholder={variable.is_secret ? 'New value (the current one is never shown)' : ''}
              className="font-mono !h-8" aria-label={`Value of ${variable.key}`} />
            <IconButton label="Save value" size="sm" type="submit" disabled={saving}><Check /></IconButton>
            <IconButton label="Cancel" size="sm" onClick={cancel}><X /></IconButton>
          </form>
        ) : (
          <div className="flex items-center gap-1 min-h-7">
            <span className="font-mono text-sm text-ink truncate max-w-md" title={variable.is_secret ? 'Stored encrypted' : (variable.value ?? '')}>
              {variable.is_secret ? (variable.secret_set === false ? <span className="text-warning-fg">Not set</span> : <span className="text-subtle">••••••••</span>) : (variable.value || <span className="text-subtle italic">empty</span>)}
            </span>
            {canManage && <IconButton label={variable.is_secret ? 'Replace value' : 'Edit value'} size="sm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={startValue}><Pencil /></IconButton>}
          </div>
        )}
      </td>
      <td className="px-4 py-2.5 w-28 align-top">
        <label className="inline-flex items-center gap-1.5 text-xs text-muted" title={variable.is_secret ? 'A secret cannot be made readable again. Replace its value or delete it.' : canManage ? 'Tick to store this value encrypted and never show it again' : undefined}>
          <input type="checkbox" checked={variable.is_secret} disabled={variable.is_secret || !canManage} onChange={makeSecret} />
          Secret
        </label>
      </td>
      <td className="px-2 py-2.5 w-10 text-right align-top">
        {canManage && <IconButton label={`Delete ${variable.key}`} size="sm" tone="danger" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={handleDelete}><Trash2 /></IconButton>}
      </td>
    </tr>
  );
}

// ── Add a value ───────────────────────────────────────────────────────────────

function AddVariableForm({ envId, existing, onAdded }: { envId: string; existing: string[]; onAdded: (v: EnvVariable) => void }) {
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  // The checkbox follows the guess from the name until the person touches it.
  const [secretChoice, setSecretChoice] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const name = key.trim();
  const secret = secretChoice ?? guessSecret(name);
  const problem = name ? keyProblem(key) : null;
  const isAddress = name === 'BASE_URL';
  const reserved = isTransportKey(name) || isAdvancedKey(name) || isAddress;
  const already = !!name && existing.includes(name);
  // Why "Add" cannot be pressed yet, said beside it.
  const reason = !name ? 'Type a name first.' : problem || reserved ? 'Correct the name first.' : null;

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!name || problem || reserved) return;
    setSaving(true);
    try {
      const { variable, existed } = await saveEnvVariable(envId, name, secret ? value : value.trim(), secret);
      onAdded(variable);
      if (existed) toast.success(`${variable.key} already exists here. Its value was changed.`, { duration: 8000 });
      else toast.success(`${variable.key} added`);
      setKey(''); setValue(''); setSecretChoice(null);
    } catch (err) { failed(err, 'Could not add the value'); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={handleAdd} className="bg-raised border border-dashed border-line-strong rounded-md p-4 mt-3">
      <div className="text-xs font-semibold text-muted mb-1">Add a value</div>
      <p className="text-xs text-muted mb-3">
        A step can use a value by its name, for example <span className="font-mono">{'{{USERNAME}}'}</span>. A secret is stored encrypted and its value is never shown again.
      </p>
      <div className="flex flex-wrap gap-3 items-start">
        <div className="w-52 shrink-0">
          <label className="block text-xs text-muted mb-1" htmlFor="new-var-key">Name</label>
          <Input id="new-var-key" value={key} onChange={e => setKey(typedKey(e.target.value))} placeholder="USERNAME" className="font-mono" invalid={!!problem || reserved} autoComplete="off" />
          <KeyHint value={key} onFix={setKey} />
          {!problem && isAddress && <p className="text-xs text-danger-fg mt-1">The website address has its own field, above.</p>}
          {!problem && reserved && !isAddress && <p className="text-xs text-danger-fg mt-1">{isTransportKey(name) && name !== 'PROXY_URL' ? 'Request headers have their own box under Advanced, below.' : 'This setting has its own field under Advanced, below.'}</p>}
          {!problem && !reserved && already && <p className="text-xs text-warning-fg mt-1">{name} already exists here. Adding it again changes its value.</p>}
        </div>
        <div className="flex-1 min-w-48">
          <label className="block text-xs text-muted mb-1" htmlFor="new-var-value">Value</label>
          <Input id="new-var-value" value={value} onChange={e => setValue(e.target.value)} placeholder={secret ? 'Secret value' : 'For example ada@example.com'} type={secret ? 'password' : 'text'} autoComplete="off" className="font-mono" />
        </div>
        <label className="inline-flex items-center gap-1.5 text-sm text-ink mt-7 shrink-0">
          <input type="checkbox" checked={secret} onChange={e => setSecretChoice(e.target.checked)} /> Secret
        </label>
        <div className="mt-6 shrink-0 flex items-center gap-2">
          <Button type="submit" disabled={saving || !!reason}>{saving ? 'Saving…' : already ? 'Change value' : 'Add'}</Button>
          {reason && <span className="text-xs text-muted" data-testid="add-reason">{reason}</span>}
        </div>
      </div>
    </form>
  );
}

// ── Website address ───────────────────────────────────────────────────────────
// The one value every environment starts with, shown as a field of its own. Stored as the
// variable BASE_URL, so every way of running reads it as before.
function WebsiteAddressField({ envId, current, canManage, onSaved, onCleared }: { envId: string; current: EnvVariable | undefined; canManage: boolean; onSaved: (v: EnvVariable) => void; onCleared: (key: string) => void }) {
  const confirm = useConfirm();
  const stored = current?.value ?? '';
  const [draft, setDraft] = useState(stored);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  useEffect(() => { setDraft(current?.value ?? ''); setTried(false); }, [current?.value, current?.updated_at]);
  const typed = draft.trim();
  const address = typed ? cleanWebAddress(typed) : null;
  const changed = typed !== stored;
  // Said as soon as what is typed cannot become an address ("my shop"), and on Save.
  const wrong = !!typed && !address && (tried || /\s/.test(typed));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!changed) return;
    if (!typed) { await clear(); return; }
    if (!address) { setTried(true); return; }
    setSaving(true);
    try {
      // An address someone stored as a secret stays one (a secret is never made readable again).
      const { variable } = await saveEnvVariable(envId, 'BASE_URL', address, current?.is_secret ? undefined : false);
      onSaved(variable);
      toast.success('Website address saved');
    } catch (err) { failed(err, 'Could not save the website address'); }
    finally { setSaving(false); }
  }
  async function clear() {
    if (!current) { setDraft(''); return; }
    if (!(await confirm({ title: 'Remove the website address?', message: 'Runs on this environment then open the pages where the test was recorded.', confirmLabel: 'Remove', danger: true }))) return;
    try { await removeEnvVariable(envId, 'BASE_URL'); onCleared('BASE_URL'); setDraft(''); }
    catch (err) { failed(err, 'Could not remove the website address'); }
  }

  return (
    <form onSubmit={save} className="rounded-md border border-line bg-card px-4 py-3 mb-4" title={current ? changedBy(current) : undefined} data-testid="website-address">
      <label className="block text-sm font-semibold text-ink" htmlFor="env-website-address">Website address</label>
      <p className="text-xs text-muted mt-0.5 mb-2">
        {current ? 'Where this copy of your site is.' : canManage ? 'Add the website address of this environment.' : 'This environment has no website address yet.'} A run on this environment opens your test's pages here instead of where they were recorded. Pages on other sites, such as a payment page, stay as recorded.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input id="env-website-address" value={draft} onChange={e => setDraft(e.target.value)} disabled={!canManage} autoComplete="off" inputMode="url"
          placeholder="https://staging.example.com" className="flex-1 min-w-56" invalid={wrong} aria-describedby="env-website-address-hint" />
        {canManage && <Button type="submit" disabled={saving || !changed || wrong}>{saving ? 'Saving…' : 'Save'}</Button>}
        {canManage && current && <Button variant="ghost" onClick={clear}>Remove</Button>}
      </div>
      {wrong && <p className="text-xs text-danger-fg mt-1" role="alert">{WEB_ADDRESS_EXAMPLE}</p>}
      {!wrong && current?.is_secret && <p className="text-xs text-muted mt-1">Stored as a secret, so it is not shown. Type an address to replace it.</p>}
      <p id="env-website-address-hint" className="text-xs text-subtle mt-1.5" title="Technical detail">Stored under the name <span className="font-mono">BASE_URL</span>. A step can also use it as <span className="font-mono">{'{{BASE_URL}}'}</span>.</p>
    </form>
  );
}

// ── Request headers (a part of Advanced) ──────────────────────────────────────
// Sent with every request of a run on this environment (for example a bot-protection
// bypass agreed with the site's security team). Stored as HEADER_* variables so the runner,
// batches, the CLI and the desktop app all pick them up; values are always encrypted.
function RequestHeadersCard({ envId, headers, canManage, onChanged }: { envId: string; headers: EnvVariable[]; canManage: boolean; onChanged: (next: EnvVariable[]) => void }) {
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    const key = keyFromHeaderName(name);
    if (key === HEADER_PREFIX) { toast.error('A header needs a name'); return; }
    if (!value) { toast.error('A header needs a value'); return; }
    setSaving(true);
    try {
      const { variable } = await saveEnvVariable(envId, key, value, true);
      onChanged([...headers.filter(h => h.key !== variable.key), variable].sort(byKey));
      setName(''); setValue('');
    } catch (err) { failed(err, 'Could not save the header'); }
    finally { setSaving(false); }
  }

  async function remove(h: EnvVariable) {
    const shown = headerNameFromKey(h.key);
    if (!(await confirm({ title: `Remove the header "${shown}"?`, message: 'Runs on this environment stop sending it. If it is what lets your tests past the site\'s protection against automated browsers, the site may start refusing those runs.', confirmLabel: 'Remove header', danger: true }))) return;
    try {
      await removeEnvVariable(envId, h.key);
      onChanged(headers.filter(x => x.key !== h.key));
    } catch (err) { failed(err, 'Could not remove the header'); }
  }

  return (
    <div className="py-3 border-b border-line" data-testid="request-headers">
      <div>
        <div className="text-sm font-medium text-ink">Request headers</div>
        <p className="text-xs text-muted mt-0.5">
          Only if a site refuses automated browsers; most sites need none. The person who runs the site can give you a name and a secret value that let your tests in (a bypass header).
          A run on this environment sends it with everything it asks the tested site for (its own domain and subdomains), never to other sites its pages load.
          Values are stored encrypted, never shown again, and never put into a step.
        </p>
        <CloudAddressNote />
      </div>
      {headers.length > 0 && (
        <table className="w-full text-sm mt-2">
          <tbody>
            {headers.map(h => (
              <tr key={h.key} className="border-b border-line last:border-0" title={changedBy(h)}>
                <td className="pr-4 py-2 font-mono text-xs text-ink w-64">{headerNameFromKey(h.key)}</td>
                <td className="px-4 py-2 text-subtle" title="Stored encrypted">{h.is_secret && h.secret_set === false ? <span className="text-warning-fg">Not set</span> : '••••••••'}</td>
                <td className="px-2 py-2 w-10 text-right">
                  {canManage && <IconButton label={`Remove header ${headerNameFromKey(h.key)}`} size="sm" tone="danger" onClick={() => remove(h)}><Trash2 /></IconButton>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {headers.length === 0 && !canManage && <p className="py-2 text-xs text-subtle">No request headers.</p>}
      {canManage && (
        <form onSubmit={add} className="mt-2">
          <div className="flex flex-wrap gap-3 items-end">
            <div className="w-56 shrink-0">
              <label className="block text-xs text-muted mb-1" htmlFor="hdr-name">Header name</label>
              <Input id="hdr-name" value={name} onChange={e => setName(e.target.value)} placeholder="X-QA-Bypass" className="font-mono" autoComplete="off" />
            </div>
            <div className="flex-1 min-w-48">
              <label className="block text-xs text-muted mb-1" htmlFor="hdr-value">Value</label>
              <Input id="hdr-value" value={value} onChange={e => setValue(e.target.value)} placeholder="Secret value" type="password" autoComplete="off" className="font-mono" />
            </div>
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add header'}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

// ── Advanced: proxy, browser language, timezone ───────────────────────────────
// Real fields for three settings that are stored as ordinary variables (PROXY_URL,
// BROWSER_LOCALE, BROWSER_TIMEZONE), so every way of running picks them up.
// Where the run's browser says it is: a place chosen from a list (or its coordinates, for
// anywhere else), saved as "latitude, longitude" in BROWSER_LOCATION.
const PLACES: [string, string][] = [
  ['Amsterdam', '52.3676, 4.9041'], ['Bengaluru', '12.9716, 77.5946'], ['Berlin', '52.5200, 13.4050'], ['Chicago', '41.8781, -87.6298'], ['Delhi', '28.6139, 77.2090'],
  ['Dubai', '25.2048, 55.2708'], ['Hyderabad', '17.3850, 78.4867'], ['Johannesburg', '-26.2041, 28.0473'], ['London', '51.5074, -0.1278'], ['Madrid', '40.4168, -3.7038'],
  ['Mexico City', '19.4326, -99.1332'], ['Mumbai', '19.0760, 72.8777'], ['New York', '40.7128, -74.0060'], ['Paris', '48.8566, 2.3522'], ['San Francisco', '37.7749, -122.4194'],
  ['São Paulo', '-23.5505, -46.6333'], ['Singapore', '1.3521, 103.8198'], ['Sydney', '-33.8688, 151.2093'], ['Tokyo', '35.6762, 139.6503'], ['Toronto', '43.6532, -79.3832'],
];
const sameSpot = (a: string, b: string) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
function LocationField({ envId, current, canManage, onSaved, onCleared }: { envId: string; current: EnvVariable | undefined; canManage: boolean; onSaved: (v: EnvVariable) => void; onCleared: (key: string) => void }) {
  const value = current?.value ?? '';
  const known = PLACES.find(([, at]) => sameSpot(at, value));
  const [other, setOther] = useState(!!value && !known);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setDraft(current?.value ?? ''); setOther(!!current?.value && !PLACES.some(([, at]) => sameSpot(at, current.value ?? ''))); }, [current?.value, current?.updated_at]);
  const valid = /^-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/.test(draft.trim());
  async function save(next: string) {
    setSaving(true);
    try {
      if (next === '') { if (current) { await removeEnvVariable(envId, 'BROWSER_LOCATION'); onCleared('BROWSER_LOCATION'); } }
      else { const { variable } = await saveEnvVariable(envId, 'BROWSER_LOCATION', next, false); onSaved(variable); toast.success('Location saved'); }
    } catch (err) { failed(err, 'Could not save the location'); }
    finally { setSaving(false); }
  }
  return (
    <div className="py-3 border-b border-line last:border-0" title={current ? changedBy(current) : undefined}>
      <label className="block text-sm font-medium text-ink" htmlFor="adv-BROWSER_LOCATION">Location</label>
      <p className="text-xs text-muted mt-0.5 mb-2">Where the run's browser says it is. The site may then read it without a question. Without one a run has no location. A run in your own browser keeps that browser's own.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select id="adv-BROWSER_LOCATION" value={other ? 'other' : known ? known[1] : ''} disabled={!canManage || saving} aria-label="Where the run's browser says it is" className="!w-auto"
          onChange={e => { const v = e.target.value; if (v === 'other') { setOther(true); return; } setOther(false); setDraft(v); void save(v); }}>
          <option value="">No location</option>
          {PLACES.map(([name, at]) => <option key={name} value={at}>{name}</option>)}
          <option value="other">Another place…</option>
        </Select>
        {other && (
          <>
            <Input value={draft} onChange={e => setDraft(e.target.value)} disabled={!canManage} placeholder="latitude, longitude: 12.9716, 77.5946" aria-label="Latitude and longitude" className="font-mono flex-1 min-w-56" />
            {canManage && <Button variant="secondary" disabled={saving || !valid || sameSpot(draft, value)} onClick={() => void save(draft.trim())}>{saving ? 'Saving…' : 'Save'}</Button>}
          </>
        )}
        {current ? <Badge tone="success">Set</Badge> : <Badge>Default</Badge>}
      </div>
    </div>
  );
}

// The mailbox "Wait for an email" steps read: asked for as a provider, an address and a
// password, and saved as the secret MAILBOX (imaps://address:password@server) with
// UNIQUE_EMAIL_BASE beside it, so nobody has to write that address by hand.
const MAIL_SERVERS: [string, string, string][] = [
  ['gmail', 'Gmail or Google Workspace', 'imap.gmail.com'], ['yahoo', 'Yahoo Mail', 'imap.mail.yahoo.com'], ['icloud', 'iCloud Mail', 'imap.mail.me.com'],
  ['fastmail', 'Fastmail', 'imap.fastmail.com'], ['zoho', 'Zoho Mail', 'imap.zoho.com'], ['other', 'Another mail server…', ''],
];
function MailboxField({ envId, current, base, canManage, onSaved, onCleared }: { envId: string; current: EnvVariable | undefined; base: EnvVariable | undefined; canManage: boolean; onSaved: (v: EnvVariable) => void; onCleared: (key: string) => void }) {
  const confirm = useConfirm();
  const [provider, setProvider] = useState('gmail');
  const [server, setServer] = useState('');
  const [address, setAddress] = useState(base?.value ?? '');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setAddress(base?.value ?? ''); }, [base?.value]);
  const host = provider === 'other' ? server.trim() : (MAIL_SERVERS.find(m => m[0] === provider) || MAIL_SERVERS[0])[2];
  const ready = /^[^@\s:]+@[^@\s]+\.[^@\s]+$/.test(address.trim()) && password !== '' && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(host);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    try {
      // Both parts written so that no mark in them (an @, a :, a ?, a %) is read as the
      // address's own: the engine decodes them (runner emailCheck.js readMailbox).
      const secret = `imaps://${encodeURIComponent(address.trim())}:${encodeURIComponent(password)}@${host}`;
      const { variable } = await saveEnvVariable(envId, 'MAILBOX', secret, true);
      onSaved(variable);
      const b = await saveEnvVariable(envId, 'UNIQUE_EMAIL_BASE', address.trim(), false);
      onSaved(b.variable);
      setPassword('');
      toast.success('Mailbox saved');
    } catch (err) { failed(err, 'Could not save the mailbox'); }
    finally { setSaving(false); }
  }
  async function clear() {
    if (!current) return;
    if (!(await confirm({ title: 'Remove the mailbox?', message: 'Email steps of runs on this environment will have no mailbox to read.', confirmLabel: 'Remove', danger: true }))) return;
    try { await removeEnvVariable(envId, 'MAILBOX'); onCleared('MAILBOX'); }
    catch (err) { failed(err, 'Could not remove the mailbox'); }
  }
  return (
    <form onSubmit={save} className="py-3 border-b border-line last:border-0" title={current ? changedBy(current) : undefined} data-testid="mailbox-field">
      <div className="block text-sm font-medium text-ink">Mailbox for email steps</div>
      <p className="text-xs text-muted mt-0.5 mb-2">The mailbox a "Wait for an email" step reads: one of yours, made for tests. It is only read. Each run signs up with an address of its own on it (you+k3x9@gmail.com), so give the form the test fills <span className="font-mono">{'{{UNIQUE_EMAIL}}'}</span>. For Gmail, Yahoo and iCloud the password is an app password made in the account's security settings, not the account's own. Microsoft 365 and Outlook.com mailboxes cannot be read this way.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={provider} onChange={e => setProvider(e.target.value)} disabled={!canManage} aria-label="Where the mailbox is" className="!w-auto">
          {MAIL_SERVERS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </Select>
        {provider === 'other' && <Input value={server} onChange={e => setServer(e.target.value)} disabled={!canManage} placeholder="imap.example.com" aria-label="The mail server" className="font-mono !w-48" />}
        <Input value={address} onChange={e => setAddress(e.target.value)} disabled={!canManage} type="email" autoComplete="off" placeholder="you@gmail.com" aria-label="The mailbox's address" className="!w-56" />
        <Input value={password} onChange={e => setPassword(e.target.value)} disabled={!canManage} type="password" autoComplete="new-password" placeholder={current ? 'Set. Type a password to replace it' : 'App password'} aria-label="The mailbox's password" className="!w-52" />
        {canManage && <Button type="submit" variant="secondary" disabled={saving || !ready}>{saving ? 'Saving…' : 'Save'}</Button>}
        {canManage && current && <Button variant="ghost" onClick={clear}>Remove</Button>}
        {current ? <Badge tone="success">Set</Badge> : <Badge>Not set</Badge>}
      </div>
    </form>
  );
}

// What the site gets without the browser's question: ticked, not typed. Saved as the
// words BROWSER_ALLOW holds ("notifications, clipboard").
const ALLOWABLE: [string, string][] = [['location', 'Location'], ['notifications', 'Notifications'], ['clipboard', 'Clipboard'], ['camera', 'Camera (a test picture)'], ['microphone', 'Microphone (a test tone)']];
function AllowField({ envId, current, canManage, onSaved, onCleared }: { envId: string; current: EnvVariable | undefined; canManage: boolean; onSaved: (v: EnvVariable) => void; onCleared: (key: string) => void }) {
  const wordsOf = (value: string | null | undefined) => String(value ?? '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  // A box shows its tick at once; what is saved follows, and a save that fails puts it back.
  const [on, setOn] = useState<Set<string>>(new Set(wordsOf(current?.value)));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setOn(new Set(wordsOf(current?.value))); }, [current?.value, current?.updated_at]);
  async function toggle(word: string) {
    const before = on;
    const next = new Set(on);
    if (next.has(word)) next.delete(word); else next.add(word);
    setOn(next);
    const value = ALLOWABLE.map(([w]) => w).filter(w => next.has(w)).join(', ');
    setSaving(true);
    try {
      if (value === '') { if (current) { await removeEnvVariable(envId, 'BROWSER_ALLOW'); onCleared('BROWSER_ALLOW'); } }
      else { const { variable } = await saveEnvVariable(envId, 'BROWSER_ALLOW', value, false); onSaved(variable); }
    } catch (err) { setOn(before); failed(err, 'Could not save what the site may use'); }
    finally { setSaving(false); }
  }
  return (
    <div className="py-3 border-b border-line last:border-0" title={current ? changedBy(current) : undefined}>
      <div className="block text-sm font-medium text-ink">The site may use</div>
      <p className="text-xs text-muted mt-0.5 mb-2">What the site gets without the browser's question. Unticked, a run allows none of them. Firefox and Safari runs cannot be given all of them. A run in your own browser keeps that browser's own answers.</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5" role="group" aria-label="What the site may use">
        {ALLOWABLE.map(([word, label]) => (
          <label key={word} className="flex items-center gap-1.5 text-sm text-ink">
            <input type="checkbox" checked={on.has(word)} disabled={!canManage || saving} onChange={() => void toggle(word)} />
            {label}
          </label>
        ))}
        {current ? <Badge tone="success">Set</Badge> : <Badge>Default</Badge>}
      </div>
    </div>
  );
}

function AdvancedField({ envId, variableKey, label, help, placeholder, secret, current, canManage, onSaved, onCleared }: {
  envId: string; variableKey: string; label: string; help: ReactNode; placeholder: string; secret: boolean;
  current: EnvVariable | undefined; canManage: boolean; onSaved: (v: EnvVariable) => void; onCleared: (key: string) => void;
}) {
  const confirm = useConfirm();
  const [draft, setDraft] = useState(secret ? '' : (current?.value ?? ''));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setDraft(secret ? '' : (current?.value ?? '')); }, [current?.value, current?.updated_at, secret]);
  const isSet = !!current;
  const changed = secret ? draft.trim() !== '' : draft.trim() !== (current?.value ?? '');

  async function save(e: FormEvent) {
    e.preventDefault();
    const value = draft.trim();
    if (!changed) return;
    if (value === '') { await clear(); return; }
    const problem = browserSettingProblem(variableKey, value);
    if (problem) { toast.error(problem); return; }
    setSaving(true);
    try {
      const { variable } = await saveEnvVariable(envId, variableKey, value, secret);
      onSaved(variable);
      toast.success(`${label} saved`);
    } catch (err) { failed(err, `Could not save the ${label.toLowerCase()}`); }
    finally { setSaving(false); }
  }
  async function clear() {
    if (!isSet) return;
    if (!(await confirm({ title: `Clear the ${label.toLowerCase()}?`, message: 'Runs on this environment go back to the default.', confirmLabel: 'Clear', danger: true }))) return;
    try { await removeEnvVariable(envId, variableKey); onCleared(variableKey); setDraft(''); }
    catch (err) { failed(err, `Could not clear the ${label.toLowerCase()}`); }
  }

  return (
    <form onSubmit={save} className="py-3 border-b border-line last:border-0" title={current ? changedBy(current) : undefined}>
      <label className="block text-sm font-medium text-ink" htmlFor={`adv-${variableKey}`}>{label}</label>
      <p className="text-xs text-muted mt-0.5 mb-2">{help}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input id={`adv-${variableKey}`} value={draft} onChange={e => setDraft(e.target.value)} disabled={!canManage} autoComplete="off"
          type={secret ? 'password' : 'text'} placeholder={secret && isSet ? 'Set. Type a new address to replace it' : placeholder} className="font-mono flex-1 min-w-56" />
        {canManage && <Button type="submit" variant="secondary" disabled={saving || !changed}>{saving ? 'Saving…' : 'Save'}</Button>}
        {canManage && isSet && <Button variant="ghost" onClick={clear}>Clear</Button>}
        {isSet ? <Badge tone="success">Set</Badge> : <Badge>Default</Badge>}
      </div>
    </form>
  );
}

// `everything`: all of the environment's variables. The mailbox form reads two ordinary
// ones (MAILBOX, UNIQUE_EMAIL_BASE), which also show in the list of variables above.
function AdvancedCard({ envId, variables, everything = variables, headers, onHeadersChanged, canManage, onSaved, onCleared }: { envId: string; variables: EnvVariable[]; everything?: EnvVariable[]; headers: EnvVariable[]; onHeadersChanged: (next: EnvVariable[]) => void; canManage: boolean; onSaved: (v: EnvVariable) => void; onCleared: (key: string) => void }) {
  const setCount = variables.length + headers.length;
  const anySet = setCount > 0;
  const [open, setOpen] = useState(anySet);
  useEffect(() => { if (anySet) setOpen(true); }, [anySet]);
  const find = (key: string) => variables.find(v => v.key === key);
  return (
    <div className="mt-6 rounded-md border border-line bg-card">
      <button type="button" className="w-full flex items-center gap-2 px-4 py-3 text-left" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {open ? <ChevronDown className="w-4 h-4 text-muted" /> : <ChevronRight className="w-4 h-4 text-muted" />}
        <span className="text-sm font-semibold text-ink">Advanced</span>
        <span className="text-xs text-muted">For sites that block automated browsers, or that are only reachable through your company's network. Ask the person who runs the site.{anySet ? ` · ${setCount} set` : ''}</span>
      </button>
      {open && (
        <div className="px-4 pb-1 border-t border-line">
          <RequestHeadersCard envId={envId} headers={headers} canManage={canManage} onChanged={onHeadersChanged} />
          <AdvancedField envId={envId} variableKey="PROXY_URL" label="Proxy" secret canManage={canManage} current={find('PROXY_URL')} onSaved={onSaved} onCleared={onCleared}
            placeholder="http://user:password@proxy.example.com:8080"
            help="For a site that is only reachable through your company's network, or from another country: the run's browser goes through this proxy. Stored encrypted because it can hold a password." />
          <AdvancedField envId={envId} variableKey="BROWSER_LOCALE" label="Browser language" secret={false} canManage={canManage} current={find('BROWSER_LOCALE')} onSaved={onSaved} onCleared={onCleared}
            placeholder="en-US"
            help="The language the run's browser asks sites for, such as de-DE or fr-FR. Default: en-US." />
          <AdvancedField envId={envId} variableKey="BROWSER_TIMEZONE" label="Timezone" secret={false} canManage={canManage} current={find('BROWSER_TIMEZONE')} onSaved={onSaved} onCleared={onCleared}
            placeholder="America/New_York"
            help="The timezone the run's browser reports, such as Europe/Berlin. Match it to the proxy's region. Default: America/New_York." />
          <LocationField envId={envId} canManage={canManage} current={find('BROWSER_LOCATION')} onSaved={onSaved} onCleared={onCleared} />
          <AllowField envId={envId} canManage={canManage} current={find('BROWSER_ALLOW')} onSaved={onSaved} onCleared={onCleared} />
          <MailboxField envId={envId} canManage={canManage} current={everything.find(v => v.key === 'MAILBOX')} base={everything.find(v => v.key === 'UNIQUE_EMAIL_BASE')} onSaved={onSaved} onCleared={onCleared} />
        </div>
      )}
    </div>
  );
}

// ── Environment detail ────────────────────────────────────────────────────────

function EnvDetail({ env, canManage, onEnvDeleted, onEnvRenamed, onEnvDuplicated }: {
  env: Environment; canManage: boolean;
  onEnvDeleted: (id: string) => void; onEnvRenamed: (env: Environment) => void; onEnvDuplicated: (env: Environment) => void;
}) {
  const confirm = useConfirm();
  const [all, setAll] = useState<EnvVariable[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [nameMode, setNameMode] = useState<'rename' | 'duplicate' | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [nameSaving, setNameSaving] = useState(false);

  const headers = all.filter(v => v.key.startsWith(HEADER_PREFIX));
  const advanced = all.filter(v => isAdvancedKey(v.key));
  const address = all.find(v => v.key === 'BASE_URL');
  const variables = all.filter(v => !v.key.startsWith(HEADER_PREFIX) && !isAdvancedKey(v.key) && v.key !== 'BASE_URL');
  const put = (v: EnvVariable, oldKey = v.key) => setAll(prev => [...prev.filter(x => x.key !== oldKey && x.key !== v.key), v].sort(byKey));
  const drop = (key: string) => setAll(prev => prev.filter(x => x.key !== key));

  useEffect(() => {
    setLoading(true);
    listEnvVariables(env.id)
      .then(d => setAll(d.variables))
      .catch(err => failed(err, 'Could not load the values'))
      .finally(() => setLoading(false));
  }, [env.id]);

  async function submitName(e: FormEvent) {
    e.preventDefault();
    const name = nameDraft.trim();
    if (!name || !nameMode) return;
    if (nameMode === 'rename' && name === env.name) { setNameMode(null); return; }
    setNameSaving(true);
    try {
      if (nameMode === 'rename') {
        const { environment } = await renameEnvironment(env.id, name);
        onEnvRenamed(environment);
        toast.success(`Renamed to ${environment.name}. Batches and CI commands that name "${env.name}" must use the new name.`, { duration: 8000 });
      } else {
        const { environment } = await duplicateEnvironment(env.id, name);
        onEnvDuplicated(environment);
        toast.success(`${environment.name} created with the same website address and values`);
      }
      setNameMode(null);
    } catch (err) { failed(err, nameMode === 'rename' ? 'Could not rename the environment' : 'Could not duplicate the environment'); }
    finally { setNameSaving(false); }
  }

  async function handleDeleteEnv() {
    // What depends on it goes into the question, so nobody deletes a default by surprise.
    let usage: { defaultTests: number; batches: number; runs: number; plans?: string[] } = { defaultTests: 0, batches: 0, runs: 0 };
    let counted = true;
    try { usage = (await environmentUsage(env.id)).usage; } catch { counted = false; }
    const lines = [
      `Its website address, values and advanced settings (${all.length} in all) will be deleted.`,
      !counted ? 'Could not count the tests and batches that use it.'
        : usage.defaultTests > 0
          ? `${usage.defaultTests} ${usage.defaultTests === 1 ? 'test uses' : 'tests use'} it as the default environment and will have none.`
          : 'No test uses it as its default environment.',
      ...(counted ? [usage.batches > 0
        ? `${usage.batches} ${usage.batches === 1 ? 'batch' : 'batches'} ran against it; their results stay, and a new batch or CI command naming "${env.name}" will fail.`
        : 'No batch has run against it.'] : []),
      ...(usage.plans?.length ? [`The batch ${usage.plans.length === 1 ? 'plan' : 'plans'} ${usage.plans.slice(0, 3).map(p => `“${p}”`).join(', ')}${usage.plans.length > 3 ? ` and ${usage.plans.length - 3} more` : ''} ${usage.plans.length === 1 ? 'runs' : 'run'} in it, and will not start until another environment is chosen.`] : []),
    ];
    if (!(await confirm({
      title: `Delete "${env.name}"?`,
      message: <ul className="list-disc ml-4 space-y-1">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>,
      confirmLabel: 'Delete environment', danger: true,
    }))) return;
    try {
      await deleteEnvironment(env.id);
      onEnvDeleted(env.id);
    } catch (err) { failed(err, 'Could not delete the environment'); }
  }

  return (
    <div className="flex-1 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          {nameMode ? (
            <form onSubmit={submitName} className="flex flex-wrap items-center gap-2">
              <Input autoFocus value={nameDraft} onChange={e => setNameDraft(e.target.value)} onKeyDown={e => e.key === 'Escape' && setNameMode(null)}
                aria-label={nameMode === 'rename' ? 'Environment name' : 'Name of the copy'} className="w-64" />
              <Button type="submit" disabled={nameSaving || !nameDraft.trim()}>{nameSaving ? 'Saving…' : nameMode === 'rename' ? 'Rename' : 'Create copy'}</Button>
              <Button variant="ghost" onClick={() => setNameMode(null)}>Cancel</Button>
            </form>
          ) : (
            <h3 className="text-lg font-semibold text-ink flex items-center gap-2">
              <Globe className="w-5 h-5 text-brand-500 shrink-0" /> <span className="truncate">{env.name}</span>
            </h3>
          )}
          <p className="text-xs text-subtle mt-0.5">{address ? 'Website address set' : 'No website address yet'} · {variables.length} {variables.length === 1 ? 'value' : 'values'}</p>
        </div>
        {canManage && !nameMode && (
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setShowAdd(v => !v)}><Plus className="w-4 h-4" /> Add a value</Button>
            <Button variant="secondary" onClick={() => { setNameDraft(env.name); setNameMode('rename'); }}><Pencil className="w-4 h-4" /> Rename</Button>
            <Button variant="secondary" onClick={() => { setNameDraft(`${env.name} copy`); setNameMode('duplicate'); }}><Copy className="w-4 h-4" /> Duplicate environment</Button>
            <IconButton label="Delete environment" tone="danger" onClick={handleDeleteEnv}><Trash2 /></IconButton>
          </div>
        )}
      </div>

      {!loading && <WebsiteAddressField envId={env.id} current={address} canManage={canManage} onSaved={v => put(v)} onCleared={drop} />}

      {!loading && (
        <div className="mt-5">
          <h4 className="text-sm font-semibold text-ink">Values your steps use</h4>
          <p className="text-xs text-muted mt-0.5">A step can use a value by its name, for example <code className="font-mono bg-raised px-1 rounded">{'{{USERNAME}}'}</code>. The same test then signs in as one person on Staging and another on Live.</p>
        </div>
      )}

      {canManage && showAdd && <AddVariableForm envId={env.id} existing={all.map(v => v.key)} onAdded={v => put(v)} />}

      {loading ? (
        <div className="text-subtle text-sm py-8 text-center">Loading…</div>
      ) : variables.length === 0 ? (
        !showAdd && <EmptyState icon={<Globe />} title="No values yet" hint={canManage ? 'Add what the test types on this copy of your site, such as a user name and a password.' : 'An owner or admin can add values here.'}
          action={canManage ? <Button variant="secondary" onClick={() => setShowAdd(true)}><Plus className="w-4 h-4" /> Add a value</Button> : undefined} />
      ) : (
        <div className="mt-3 overflow-x-auto rounded-md border border-line bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-raised border-b border-line">
                <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted w-56">Name</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted">Value</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted w-28">Secret</th>
                <th className="px-2 py-2.5 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {variables.map(v => (
                <VarRow key={v.key} envId={env.id} variable={v} canManage={canManage} onDeleted={drop} onReplaced={(oldKey, updated) => put(updated, oldKey)} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && <AdvancedCard envId={env.id} variables={advanced} everything={all} canManage={canManage} onSaved={v => put(v)} onCleared={drop}
        headers={headers} onHeadersChanged={next => setAll(prev => [...prev.filter(v => !v.key.startsWith(HEADER_PREFIX)), ...next].sort(byKey))} />}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function Environments() {
  usePageTitle('Environments');
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [canManage, setCanManage] = useState(false);
  const { viewOnly } = useAuth();
  const [loading, setLoading] = useState(true);
  // `?id=`: a link straight to one (the From code tab of a project links to its own).
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('id'));
  const [newEnvName, setNewEnvName] = useState('');
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const selected = environments.find(e => e.id === selectedId) || null;
  const sorted = (list: Environment[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));

  useEffect(() => {
    listEnvironments()
      .then(d => { setEnvironments(d.environments); setCanManage(d.canManage === true); if (d.environments.length === 1) setSelectedId(d.environments[0].id); else setSelectedId(id => (id && d.environments.some((x: { id: string }) => x.id === id) ? id : null)); })
      .catch(err => failed(err, 'Could not load the environments'))
      .finally(() => setLoading(false));
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const name = newEnvName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const { environment } = await createEnvironment(name);
      setEnvironments(prev => sorted([...prev, environment]));
      setSelectedId(environment.id);
      setNewEnvName('');
      setShowCreate(false);
    } catch (err) { failed(err, 'Could not create the environment'); }
    finally { setCreating(false); }
  }

  const newButton = canManage ? <Button onClick={() => setShowCreate(v => !v)}><Plus className="w-4 h-4" /> New environment</Button>
    : viewOnly ? <Button disabled title={VIEW_ONLY_WHY}><Plus className="w-4 h-4" /> New environment</Button> : undefined;

  return (
    <div>
      <PageHeader
        title="Environments"
        meta="An environment is one copy of your site, such as Staging or Live: its website address and the values your tests use there. Every project can use it."
        actions={newButton}
      />

      {!loading && !canManage && !viewOnly && (
        <Callout tone="info" className="mb-4" title={<span className="inline-flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Read only</span>}>
          Only an owner or admin of the workspace can change environments. You can see the website address and the values that are not secret, and run tests on any environment.
        </Callout>
      )}

      {showCreate && canManage && (
        <form onSubmit={handleCreate} className="bg-raised border border-line rounded-md px-5 py-4 mb-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-56">
            <label className="block text-xs font-medium text-muted mb-1" htmlFor="new-env-name">Environment name</label>
            <Input id="new-env-name" autoFocus value={newEnvName} onChange={e => setNewEnvName(e.target.value)} placeholder="For example Staging or Live" onKeyDown={e => e.key === 'Escape' && setShowCreate(false)} />
          </div>
          <Button type="submit" disabled={creating || !newEnvName.trim()}>{creating ? 'Creating…' : 'Create'}</Button>
          <Button variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
          {!newEnvName.trim() && <span className="text-xs text-muted pb-2.5" data-testid="create-reason">Type a name first.</span>}
        </form>
      )}

      {loading ? (
        <div className="text-subtle text-sm">Loading environments…</div>
      ) : environments.length === 0 ? (
        !showCreate && <Card><EmptyState icon={<Globe />} title="No environments yet" hint={canManage ? 'An environment is one copy of your site, such as Staging or Live: its website address and the values your tests use there.' : 'An owner or admin of the workspace can create one.'} action={newButton} /></Card>
      ) : (
        <div className="flex flex-col lg:flex-row gap-5 lg:min-h-[400px]">
          <div className="lg:w-52 shrink-0">
            <ul className="space-y-1">
              {environments.map(env => (
                <li key={env.id}>
                  <button
                    onClick={() => setSelectedId(env.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                      selectedId === env.id ? 'bg-brand-50 text-brand-700 border border-brand-200' : 'text-ink hover:bg-raised border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Globe className="w-4 h-4 opacity-60 shrink-0" />
                      <span className="truncate">{env.name}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex-1 min-w-0 bg-card rounded-md border border-line p-5">
            {selected ? (
              <EnvDetail
                key={selected.id}
                env={selected}
                canManage={canManage}
                onEnvDeleted={id => { setEnvironments(prev => prev.filter(e => e.id !== id)); setSelectedId(null); }}
                onEnvRenamed={env => setEnvironments(prev => sorted(prev.map(e => (e.id === env.id ? { ...e, ...env } : e))))}
                onEnvDuplicated={env => { setEnvironments(prev => sorted([...prev, env])); setSelectedId(env.id); }}
              />
            ) : (
              <EmptyState icon={<Globe />} title="Select an environment" hint="Its website address and the values your tests use show here." />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
