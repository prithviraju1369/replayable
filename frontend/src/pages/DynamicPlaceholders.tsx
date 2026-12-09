import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { Plus, Pencil, Trash2, Copy, Wand2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { useConfirm } from '../ui/confirm';
import { useAuth } from '../context/AuthContext';
import { usePageTitle, PageHeader, Button, IconButton, Input, Select, Textarea, Card, Callout, EmptyState, Badge } from '../ui';
import { listPlaceholders, createPlaceholder, updatePlaceholder, deletePlaceholder, previewPlaceholder, forgetPlaceholders } from '../lib/placeholderData';
import type { PlaceholderList } from '../lib/placeholderData';
import {
  kindGroups, numberLanguagesOf, currenciesOf, BRANDS, OUTCOMES, TEXT_STYLES, IBAN_COUNTRIES, ONE_OF_MOST, UNITS, THEN, PATTERN_KEY, languagesOf, countriesOf, isPersonKind, OWN, NAME_MAX, ENDINGS_LINE, bracedName, typedName, describePlaceholder, emptyForm, formFrom, formProblems, firstProblem, configFrom,
} from '../lib/placeholderWords';
import type { Placeholder, PlaceholderForm, PlaceholderKind } from '../lib/placeholderWords';

const failed = (err: any, fallback: string) => toast.error(err?.message || fallback);
const VIEWER_WHY = 'You can look at this workspace, not change it. Ask an owner or admin to make you a member.';

async function copyName(name: string) {
  try { await navigator.clipboard.writeText(bracedName(name)); toast.success(`${bracedName(name)} copied`); }
  catch { toast.error('Could not copy. Select the name and copy it by hand.'); }
}

function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return <label className="block text-xs font-medium text-muted mb-1" htmlFor={htmlFor}>{children}</label>;
}
const Problem = ({ children, id }: { children?: string; id: string }) => (children ? <p id={id} className="text-xs text-danger-fg mt-1">{children}</p> : null);

// ── The form ─────────────────────────────────────────────────────────────────

function PlaceholderFormCard({ editing, data, onSaved, onCancel }: { editing: Placeholder | null; data: PlaceholderList; onSaved: () => void; onCancel: () => void }) {
  const first = data.datePresets[0]?.format;
  const [form, setForm] = useState<PlaceholderForm>(() => (editing ? formFrom(editing, data.datePresets) : emptyForm(first)));
  const [serverProblem, setServerProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<{ text: string; bad: boolean } | null>(null);
  const set = (change: Partial<PlaceholderForm>) => setForm(f => ({ ...f, ...change }));
  const problems = formProblems(form);
  const blocked = firstProblem(form);
  // The preview follows the form: asked 400 ms after the last key, an older answer is never shown after a newer question.
  const asked = useRef(0);
  const settings = JSON.stringify({ k: form.kind, c: blocked && Object.keys(problems).some(k => k !== 'name') ? null : configFrom(form) });
  useEffect(() => {
    const { c, k } = JSON.parse(settings);
    const mine = ++asked.current;
    if (!c) { setPreview(null); return; }
    const t = window.setTimeout(() => {
      previewPlaceholder(k as PlaceholderKind, c)
        .then(r => { if (mine === asked.current) setPreview({ text: r.example, bad: false }); })
        .catch(e => { if (mine === asked.current) setPreview({ text: e?.message || 'This cannot be previewed yet.', bad: true }); });
    }, 400);
    return () => window.clearTimeout(t);
  }, [settings]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (blocked) return;
    setSaving(true); setServerProblem(null);
    const body = { name: form.name.trim(), kind: form.kind, config: configFrom(form), description: form.description.trim() };
    try {
      if (editing) await updatePlaceholder(editing.id, body); else await createPlaceholder(body);
      forgetPlaceholders();
      toast.success(`${bracedName(body.name)} ${editing ? 'saved' : 'added'}`);
      onSaved();
    } catch (err: any) {
      if (err?.code === 'NAME_TAKEN' || err?.code === 'INVALID') setServerProblem(err.message);
      else failed(err, 'Could not save the placeholder');
    } finally { setSaving(false); }
  }

  const presetValue = form.ownPattern ? OWN : form.format;
  return (
    <form onSubmit={submit} className="bg-raised border border-line rounded-md px-4 sm:px-5 py-4 mb-4 space-y-4" aria-label={editing ? 'Edit placeholder' : 'New placeholder'} data-testid="placeholder-form">
      <div className="text-sm font-semibold text-ink">{editing ? `Edit ${bracedName(editing.name)}` : 'New placeholder'}</div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="ph-name">Name</Label>
          <Input id="ph-name" autoFocus value={form.name} maxLength={NAME_MAX + 10} onChange={e => { set({ name: typedName(e.target.value) }); setServerProblem(null); }}
            placeholder="CHECK_IN" className="font-mono" autoComplete="off" invalid={!!(form.name && problems.name) || !!serverProblem} aria-describedby="ph-name-note" />
          <p className="text-xs text-muted mt-1">Type it in a test as <span className="font-mono text-ink" data-testid="braced-name">{bracedName(form.name)}</span></p>
          <div id="ph-name-note">
            {form.name && <Problem id="ph-name-problem">{problems.name}</Problem>}
            <Problem id="ph-name-server">{serverProblem || undefined}</Problem>
          </div>
        </div>
        <div>
          <Label htmlFor="ph-kind">What it is</Label>
          <Select id="ph-kind" className="w-full" value={form.kind} onChange={e => set({ kind: e.target.value as PlaceholderKind })}>
            {kindGroups(data).map(g => (
              <optgroup key={g.label} label={g.label}>{g.kinds.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</optgroup>
            ))}
          </Select>
        </div>
      </div>

      {form.kind === 'date' && (
        <div className="space-y-4">
          <div>
            <div className="text-xs font-medium text-muted mb-1">From the run</div>
            <div className="flex flex-wrap items-start gap-2">
              <div className="w-28">
                <Input id="ph-amount" aria-label="Amount" inputMode="numeric" value={form.amount} onChange={e => set({ amount: e.target.value })} invalid={!!problems.amount} />
              </div>
              <Select aria-label="Unit" value={form.unit} onChange={e => set({ unit: e.target.value as PlaceholderForm['unit'] })}>
                {UNITS.map(u => <option key={u.value} value={u.value}>{u.option || u.many}</option>)}
              </Select>
            </div>
            <p className="text-xs text-muted mt-1">0 is the day of the run. Use a minus for the past, for example -7.</p>
            <Problem id="ph-amount-problem">{problems.amount}</Problem>
          </div>

          <div>
            <Label htmlFor="ph-then">Then move it to</Label>
            <Select id="ph-then" className="w-full sm:w-96" value={form.then} onChange={e => set({ then: e.target.value as PlaceholderForm['then'] })}>
              {THEN.map(t => <option key={t.value || 'none'} value={t.value}>{t.label}</option>)}
            </Select>
          </div>

          <div>
            <Label htmlFor="ph-format">Written like</Label>
            <Select id="ph-format" className="w-full sm:w-96" value={presetValue} onChange={e => e.target.value === OWN ? set({ ownPattern: true }) : set({ ownPattern: false, format: e.target.value })}>
              {data.datePresets.map(p => <option key={p.format} value={p.format}>{p.label}: {p.example}</option>)}
              <option value={OWN}>My own pattern</option>
            </Select>
            {form.ownPattern && (
              <div className="mt-2">
                <Input id="ph-pattern" aria-label="Your pattern" value={form.pattern} onChange={e => set({ pattern: e.target.value })} placeholder="DD/MM/YYYY" className="font-mono w-full sm:w-72" invalid={!!problems.pattern} autoComplete="off" />
                <Problem id="ph-pattern-problem">{problems.pattern}</Problem>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs w-fit max-w-full" data-testid="pattern-key">
                  {PATTERN_KEY.map(k => (<div key={k.part} className="contents"><dt className="font-mono text-ink">{k.part}</dt><dd className="text-muted">{k.example}</dd></div>))}
                </dl>
              </div>
            )}
          </div>

          <div>
            <Label htmlFor="ph-language">Month and day names in</Label>
            <Select id="ph-language" className="w-full sm:w-72" value={form.language} onChange={e => set({ language: e.target.value })}>
              {languagesOf(data).map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
            </Select>
          </div>

          <div>
            <Label htmlFor="ph-zone">Time zone (optional)</Label>
            <Input id="ph-zone" value={form.timezone} onChange={e => set({ timezone: e.target.value })} placeholder="The browser's time zone of the run" className="w-full sm:w-72" invalid={!!problems.timezone} autoComplete="off" />
            <p className="text-xs text-muted mt-1">Leave empty for the browser's time zone of the run. Or write one, for example Europe/London.</p>
            <Problem id="ph-zone-problem">{problems.timezone}</Problem>
          </div>
        </div>
      )}

      {isPersonKind(form.kind) && (
        <div>
          <Label htmlFor="ph-country">Country</Label>
          <Select id="ph-country" className="w-full sm:w-72" value={form.country} onChange={e => set({ country: e.target.value })}>
            {countriesOf(data).map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
          </Select>
          <p className="text-xs text-muted mt-1">The made-up value looks like one from this country. It is different in every run.</p>
        </div>
      )}

      {form.kind === 'amount' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="w-32"><Label htmlFor="ph-num-from">From</Label><Input id="ph-num-from" inputMode="decimal" value={form.numFrom} onChange={e => set({ numFrom: e.target.value })} invalid={!!problems.numFrom} /><Problem id="ph-num-from-problem">{problems.numFrom}</Problem></div>
            <div className="w-32"><Label htmlFor="ph-num-to">To</Label><Input id="ph-num-to" inputMode="decimal" value={form.numTo} onChange={e => set({ numTo: e.target.value })} invalid={!!problems.numTo} /><Problem id="ph-num-to-problem">{problems.numTo}</Problem></div>
            <div className="w-32"><Label htmlFor="ph-decimals">Decimals (0 to 4)</Label><Input id="ph-decimals" inputMode="numeric" value={form.decimals} onChange={e => set({ decimals: e.target.value })} invalid={!!problems.decimals} /><Problem id="ph-decimals-problem">{problems.decimals}</Problem></div>
          </div>
          <div className="flex flex-wrap gap-3">
            <div>
              <Label htmlFor="ph-currency">Currency</Label>
              <Select id="ph-currency" value={form.currency} onChange={e => set({ currency: e.target.value })}>
                <option value="">None, a plain number</option>
                {currenciesOf(data).map(c => <option key={c.code} value={c.code}>{c.code}: {c.label}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor="ph-num-lang">Written as in</Label>
              <Select id="ph-num-lang" value={form.numLanguage} onChange={e => set({ numLanguage: e.target.value })}>
                {numberLanguagesOf(data).map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
              </Select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={form.thousands} onChange={e => set({ thousands: e.target.checked })} className="rounded border-line-strong text-brand-600 focus:ring-brand-300" /> Thousand separators</label>
        </div>
      )}

      {form.kind === 'text' && (
        <div className="space-y-4">
          <div>
            <div className="text-xs font-medium text-muted mb-1">How long</div>
            <div className="flex flex-wrap items-start gap-2">
              <div className="w-28"><Input id="ph-text-length" aria-label="How many" inputMode="numeric" value={form.textLength} onChange={e => set({ textLength: e.target.value })} invalid={!!problems.textLength} /></div>
              <Select aria-label="Words or characters" value={form.textUnit} onChange={e => set({ textUnit: e.target.value as PlaceholderForm['textUnit'] })}>
                <option value="words">words</option>
                <option value="characters">characters</option>
              </Select>
            </div>
            <p className="text-xs text-muted mt-1">{form.textUnit === 'characters' ? 'Exactly that many characters, spaces included. Handy for testing the limit of a field.' : 'Made-up words, about that many.'}</p>
            <Problem id="ph-text-length-problem">{problems.textLength}</Problem>
          </div>
          <div>
            <Label htmlFor="ph-text-style">Made of</Label>
            <Select id="ph-text-style" className="w-full sm:w-96" value={form.textStyle} onChange={e => set({ textStyle: e.target.value })}>
              {TEXT_STYLES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </div>
        </div>
      )}

      {form.kind === 'password' && (
        <div className="space-y-3">
          <div className="w-40">
            <Label htmlFor="ph-pw-length">How long (8 to 64)</Label>
            <Input id="ph-pw-length" inputMode="numeric" value={form.pwLength} onChange={e => set({ pwLength: e.target.value })} invalid={!!problems.pwLength} />
            <Problem id="ph-pw-length-problem">{problems.pwLength}</Problem>
          </div>
          <fieldset>
            <legend className="text-xs font-medium text-muted mb-1">Use at least one of each ticked kind</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
              {([['pwUpper', 'Capital letters'], ['pwLower', 'Small letters'], ['pwDigits', 'Digits'], ['pwSymbols', 'Symbols']] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={form[key]} onChange={e => set({ [key]: e.target.checked } as Partial<PlaceholderForm>)} className="rounded border-line-strong text-brand-600 focus:ring-brand-300" /> {label}</label>
              ))}
            </div>
            <Problem id="ph-pw-kinds-problem">{problems.pwKinds}</Problem>
          </fieldset>
          <p className="text-xs text-muted">Shown hidden in run results.</p>
        </div>
      )}

      {form.kind === 'one_of' && (
        <div>
          <Label htmlFor="ph-one-of">The values, one on each line (1 to {ONE_OF_MOST})</Label>
          <Textarea id="ph-one-of" rows={5} value={form.oneOf} onChange={e => set({ oneOf: e.target.value })} placeholder={'red\ngreen\nblue'} className="sm:w-96" />
          <p className="text-xs text-muted mt-1">Each run picks one of them at random.</p>
          <Problem id="ph-one-of-problem">{problems.oneOf}</Problem>
        </div>
      )}

      {form.kind === 'template' && (
        <div>
          <Label htmlFor="ph-template">The text</Label>
          <Textarea id="ph-template" rows={2} value={form.template} onChange={e => set({ template: e.target.value })} placeholder="for example QA-{{UNIQUE_TEXT}}-{{TODAY}}" className="font-mono" />
          <Problem id="ph-template-problem">{problems.template}</Problem>
          <div className="text-xs text-muted mt-2 mb-1">Put a value in at the cursor:</div>
          <div className="flex flex-wrap gap-1.5" data-testid="template-names">
            {[...data.placeholders.map(x => x.name), ...data.builtIn.map(b => b.name)].filter((n, i, all) => all.indexOf(n) === i && n !== form.name).slice(0, 14).map(n => (
              <Button key={n} variant="secondary" size="sm" className="font-mono" onClick={() => {
                const el = document.getElementById('ph-template') as HTMLTextAreaElement | null;
                const at = el?.selectionStart ?? form.template.length, to = el?.selectionEnd ?? at, ins = bracedName(n);
                set({ template: form.template.slice(0, at) + ins + form.template.slice(to) });
                window.requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + ins.length, at + ins.length); });
              }}>{bracedName(n)}</Button>
            ))}
          </div>
        </div>
      )}

      {form.kind === 'counter' && (
        <div className="flex flex-wrap gap-3">
          <div className="w-32"><Label htmlFor="ph-start">Start at</Label><Input id="ph-start" inputMode="numeric" value={form.start} onChange={e => set({ start: e.target.value })} invalid={!!problems.start} /><Problem id="ph-start-problem">{problems.start}</Problem></div>
          <div className="w-32"><Label htmlFor="ph-step">Goes up by</Label><Input id="ph-step" inputMode="numeric" value={form.step} onChange={e => set({ step: e.target.value })} invalid={!!problems.step} /><Problem id="ph-step-problem">{problems.step}</Problem></div>
          <div className="w-40"><Label htmlFor="ph-pad">Leading zeros (0 to 12)</Label><Input id="ph-pad" inputMode="numeric" value={form.pad} onChange={e => set({ pad: e.target.value })} invalid={!!problems.pad} /><Problem id="ph-pad-problem">{problems.pad}</Problem></div>
          <p className="basis-full text-xs text-muted">With 4 leading zeros the numbers are written 0042. Each run uses the next number.</p>
        </div>
      )}

      {form.kind === 'test_card' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-3">
            <div><Label htmlFor="ph-brand">Card</Label><Select id="ph-brand" value={form.brand} onChange={e => set({ brand: e.target.value })}>{BRANDS.map(b => <option key={b.code} value={b.code}>{b.label}</option>)}</Select></div>
            <div><Label htmlFor="ph-outcome">What happens</Label><Select id="ph-outcome" value={form.outcome} onChange={e => set({ outcome: e.target.value })}>{OUTCOMES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></div>
          </div>
          <Problem id="ph-outcome-problem">{problems.outcome}</Problem>
          <p className="text-xs text-muted">The published test numbers of payment providers' test modes (Stripe's). They work only on a site's test mode, never for real payments.</p>
        </div>
      )}

      {form.kind === 'iban' && (
        <div>
          <Label htmlFor="ph-iban">Country</Label>
          <Select id="ph-iban" className="w-full sm:w-72" value={form.ibanCountry} onChange={e => set({ ibanCountry: e.target.value })}>{IBAN_COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}</Select>
          <p className="text-xs text-muted mt-1">Correctly formed, for forms that check the format. It is not a real account.</p>
        </div>
      )}

      {form.kind === 'random_number' && (
        <div className="flex flex-wrap gap-3">
          <div className="w-32"><Label htmlFor="ph-min">From</Label><Input id="ph-min" inputMode="numeric" value={form.min} onChange={e => set({ min: e.target.value })} invalid={!!problems.min} /><Problem id="ph-min-problem">{problems.min}</Problem></div>
          <div className="w-32"><Label htmlFor="ph-max">To</Label><Input id="ph-max" inputMode="numeric" value={form.max} onChange={e => set({ max: e.target.value })} invalid={!!problems.max} /></div>
          <div className="basis-full"><Problem id="ph-max-problem">{problems.max}</Problem></div>
        </div>
      )}

      {(form.kind === 'random_letters' || form.kind === 'unique_text') && (
        <div className="w-40">
          <Label htmlFor="ph-length">How many {form.kind === 'random_letters' ? 'letters' : 'letters and digits'}</Label>
          <Input id="ph-length" inputMode="numeric" value={form.length} onChange={e => set({ length: e.target.value })} invalid={!!problems.length} />
          <Problem id="ph-length-problem">{problems.length}</Problem>
        </div>
      )}

      {form.kind === 'unique_email' && (
        <div>
          <Label htmlFor="ph-base">Your address (optional)</Label>
          <Input id="ph-base" type="email" value={form.base} onChange={e => set({ base: e.target.value })} placeholder="qa@yourcompany.com" className="w-full sm:w-96" invalid={!!problems.base} autoComplete="off" />
          <p className="text-xs text-muted mt-1">qa@yourcompany.com becomes qa+k3x9@yourcompany.com, so the mail still reaches you. Empty: an address at example.com.</p>
          <Problem id="ph-base-problem">{problems.base}</Problem>
        </div>
      )}

      {form.kind === 'timestamp' && (
        <div>
          <Label htmlFor="ph-stamp">Counted in</Label>
          <Select id="ph-stamp" value={form.stampUnit} onChange={e => set({ stampUnit: e.target.value as PlaceholderForm['stampUnit'] })}>
            <option value="seconds">Seconds</option>
            <option value="milliseconds">Milliseconds</option>
          </Select>
        </div>
      )}

      <div className="rounded-md border border-line bg-card px-3 py-2 text-sm" data-testid="placeholder-preview" aria-live="polite">
        {preview && !preview.bad
          ? <>{form.kind === 'counter' ? 'Next run uses' : 'A run today would use'}: <span className="font-mono font-medium text-ink">{preview.text}</span></>
          : preview?.bad ? <span className="text-danger-fg">{preview.text}</span>
          : <span className="text-muted">{blocked && Object.keys(problems).some(k => k !== 'name') ? 'Finish the line above to see an example.' : 'An example appears here.'}</span>}
      </div>

      <div>
        <Label htmlFor="ph-desc">Description (optional)</Label>
        <Textarea id="ph-desc" rows={2} value={form.description} onChange={e => set({ description: e.target.value })} placeholder="What a test uses it for, for example the check-in day of a booking" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={saving || !!blocked}>{saving ? 'Saving…' : editing ? 'Save' : 'Add placeholder'}</Button>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        {blocked && <span className="text-xs text-muted" data-testid="save-reason">{blocked}</span>}
      </div>
    </form>
  );
}

// ── The page ─────────────────────────────────────────────────────────────────

export function DynamicPlaceholders() {
  usePageTitle('Dynamic placeholders');
  const { viewOnly } = useAuth();
  const confirm = useConfirm();
  const [data, setData] = useState<PlaceholderList | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [form, setForm] = useState<{ editing: Placeholder | null } | null>(null);
  const names = useMemo(() => new Set((data?.placeholders || []).map(p => p.name)), [data]);

  async function load() {
    try { const d = await listPlaceholders(); setData({ placeholders: d.placeholders || [], builtIn: d.builtIn || [], datePresets: d.datePresets || [], languages: d.languages, countries: d.countries, currencies: d.currencies, kinds: d.kinds }); setLoadError(false); }
    catch (err) { setLoadError(true); failed(err, 'Could not load the placeholders'); }
  }
  useEffect(() => { load(); }, []);

  async function remove(p: Placeholder) {
    if (!(await confirm({
      title: `Delete ${bracedName(p.name)}?`,
      message: `A test that has ${bracedName(p.name)} in a step or a check will stop running correctly: the run cannot work out a value for it. Change those tests first if you are not sure which they are.`,
      confirmLabel: 'Delete placeholder', danger: true,
    }))) return;
    try {
      const r = await deletePlaceholder(p.id);
      forgetPlaceholders();
      const used = Number(r?.usedBy) || 0;
      if (used > 0) toast.warning(`${bracedName(p.name)} deleted. ${used} ${used === 1 ? 'test still uses' : 'tests still use'} it and will not run correctly until you change ${used === 1 ? 'it' : 'them'}.`, { duration: 10000 });
      else toast.success(`${bracedName(p.name)} deleted`);
      await load();
    } catch (err) { failed(err, 'Could not delete the placeholder'); }
  }

  const newButton = (
    <Button disabled={viewOnly || !data} title={viewOnly ? VIEWER_WHY : undefined} onClick={() => setForm({ editing: null })}><Plus className="w-4 h-4" /> New placeholder</Button>
  );

  return (
    <div>
      <PageHeader
        title="Dynamic placeholders"
        meta={<>Values a run works out for itself, such as today's date written the way your site writes it. Define one here, then type its name in braces in any test: <span className="font-mono">{'{{CHECK_IN}}'}</span>.</>}
        actions={newButton}
      />

      {viewOnly && (
        <Callout tone="info" className="mb-4" title={<span className="inline-flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Read only</span>}>{VIEWER_WHY}</Callout>
      )}

      {!data && !loadError && <div className="text-subtle text-sm">Loading placeholders…</div>}
      {loadError && !data && <Callout tone="warning" title="The placeholders did not load"><Button variant="secondary" onClick={load}>Try again</Button></Callout>}

      {data && (
        <div className="space-y-8">
          <section aria-labelledby="own-h">
            <h2 id="own-h" className="text-sm font-semibold text-ink mb-2">Your placeholders</h2>
            {form && !viewOnly && <PlaceholderFormCard key={form.editing?.id || 'new'} editing={form.editing} data={data} onCancel={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
            {data.placeholders.length === 0 ? (
              !form && <Card><EmptyState icon={<Wand2 />} title="No placeholders of your own yet"
                hint={viewOnly ? 'An owner or editor can add one here.' : 'For example CHECK_IN: today + 1 day, written like Mon, Dec 8. Then type {{CHECK_IN}} in any step.'} action={viewOnly ? undefined : newButton} /></Card>
            ) : (
              <ul className="divide-y divide-line rounded-md border border-line bg-card" data-testid="placeholder-list">
                {data.placeholders.map(p => (
                  <li key={p.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-medium text-ink break-all">{bracedName(p.name)}</span>
                        <IconButton label={`Copy ${bracedName(p.name)}`} size="sm" onClick={() => copyName(p.name)}><Copy /></IconButton>
                      </div>
                      <p className="text-sm text-ink mt-0.5">{describePlaceholder(p, data.datePresets, data)}</p>
                      {p.example && <p className="text-xs text-muted mt-0.5">{p.kind === 'counter' ? 'Next run uses' : 'A run today would use'}: <span className="font-mono text-ink">{p.example}</span></p>}
                      {p.description && <p className="text-xs text-muted mt-0.5 break-words">{p.description}</p>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="secondary" size="sm" disabled={viewOnly} title={viewOnly ? VIEWER_WHY : undefined} onClick={() => setForm({ editing: p })}><Pencil className="w-3.5 h-3.5" /> Edit</Button>
                      <Button variant="secondary" size="sm" disabled={viewOnly} title={viewOnly ? VIEWER_WHY : undefined} onClick={() => remove(p)}><Trash2 className="w-3.5 h-3.5" /> Delete</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="ready-h">
            <h2 id="ready-h" className="text-sm font-semibold text-ink">Ready-made placeholders</h2>
            <p className="text-xs text-muted mt-0.5 mb-2">Every workspace has these. Nothing to set up: type the name in braces.</p>
            <div className="rounded-md border border-line bg-card divide-y divide-line" data-testid="built-in-list">
              {data.builtIn.map(b => (
                <div key={b.name} className="px-4 py-2.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-medium text-ink break-all">{bracedName(b.name)}</span>
                      {names.has(b.name) && <Badge tone="warning" title="A placeholder of yours has this name too">also yours</Badge>}
                    </div>
                    <p className="text-sm text-ink">{b.label}, for example <span className="font-mono">{b.example}</span></p>
                    {b.hint && <p className="text-xs text-muted mt-0.5">{b.hint}</p>}
                  </div>
                  <IconButton label={`Copy ${bracedName(b.name)}`} size="sm" onClick={() => copyName(b.name)}><Copy /></IconButton>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted mt-2" data-testid="endings-line">{ENDINGS_LINE}</p>
          </section>

          <section aria-labelledby="values-h">
            <h2 id="values-h" className="text-sm font-semibold text-ink">Your own values</h2>
            <p className="text-sm text-muted mt-0.5" data-testid="own-values-line">
              For a value that is fixed, such as a user name, use <Link to="/environments" className="underline text-ink">Environments</Link> (one value for each environment) or <Link to="/datasets" className="underline text-ink">Datasets</Link> (one value for each row). A value of the same name there wins over a placeholder.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
