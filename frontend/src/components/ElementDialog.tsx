import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ClipboardPaste, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Callout, IconButton, Input, Textarea, useDialog } from '../ui';
import { useConfirm } from '../ui/confirm';
import { decodeSteps, ClipboardError, looksLikeSteps } from '../lib/stepClipboard';
import { MOST_SELECTORS, dateIn, putVariablesBack, sitesText, stepsWord, testsWord, unreadable, usedIn, whereText, withBackup } from '../lib/pageElements';
import type { PageElement } from '../lib/pageElements';
import { changeElement, previewElement, restoreElement } from '../lib/pageElementData';
import type { ChangeScope, ElementPreview } from '../lib/pageElementData';

type Where = 'everywhere' | 'site' | 'test' | 'step' | 'tests';
interface Copied { locators: string[]; frameChain: unknown[] | null; from: { url: string; title: string } }

/** What a change did, said once, with the way back where there is one. */
export function sayChanged(r: { element: PageElement; changedSteps: number; changedTests: number; before: string | null }, after: () => void) {
  if (!r.changedSteps && !r.before) { toast('Nothing changed'); return; }
  toast.success(r.changedSteps ? `Changed in ${stepsWord(r.changedSteps)} in ${testsWord(r.changedTests)}` : 'Saved', r.before ? {
    duration: 10000,
    action: { label: 'Undo', onClick: () => { restoreElement(r.element.id, r.before!, r.element.version).then(() => { toast.success('Changed back'); after(); }, (e: any) => toast.error(e?.message || 'Could not change it back')); } },
  } : undefined);
}

/**
 * Change an element: all of its selectors, by hand or by pasting an element copied in the recorder, and
 * where the change goes. Opened from a step (`step`) or from the Page elements page.
 */
export function ElementDialog({ element, step, startWith, paste = false, onClose, onSaved }: {
  element: PageElement;
  step?: { actionId: string; sessionId: string } | null;
  /** selectors already changed on the step's page */
  startWith?: string[];
  /** open with the paste box */
  paste?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const confirm = useConfirm();
  // What was typed or pasted is not lost to a stray Esc or a click beside the window.
  const leave = async () => { if (!changed || saving || await confirm({ title: 'Leave without saving?', message: 'Your changes to the selectors are not saved.', confirmLabel: 'Leave', cancelLabel: 'Stay' })) onClose(); };
  const ref = useDialog(() => { leave(); });
  const [draft, setDraft] = useState<string[]>(startWith?.length ? startWith : element.locators);
  const [copied, setCopied] = useState<Copied | null>(null);
  const [backup, setBackup] = useState(false);
  const [cleaned, setCleaned] = useState(false);
  const [name, setName] = useState('');
  const [chosenIs, setIs] = useState<'same' | 'other' | null>(null);
  const [boxOpen, setBoxOpen] = useState(false);
  const [problem, setProblem] = useState('');
  const [seen, setSeen] = useState<ElementPreview | null>(null);
  // From a step the person says where: the change was meant for this step or for the element, and
  // "Everywhere" already chosen changed the click along with the check.
  const [chosenWhere, setWhere] = useState<Where | null>(step ? null : 'everywhere');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const started = useRef(false);

  const next = useMemo(() => [...new Set(draft.map(d => d.trim()).filter(Boolean))], [draft]);
  const back = useMemo(() => putVariablesBack(next, element.locators), [next, element.locators]);
  const frame = copied ? copied.frameChain : undefined;
  const changed = next.length > 0 && (JSON.stringify(next) !== JSON.stringify(element.locators) || (frame !== undefined && JSON.stringify(frame) !== JSON.stringify(element.frameChain ?? null)));

  // Where it is used, and the tests a variable in the new selectors has no value in.
  const key = JSON.stringify([next, frame]);
  useEffect(() => {
    let mine = true;
    const t = setTimeout(() => { previewElement(element.id, next.length ? next : element.locators, frame).then(p => { if (mine) { setSeen(p); setPicked(prev => (prev.size ? prev : new Set(p.uses.map(u => u.sessionId)))); } }).catch(e => mine && setProblem(e?.message || 'Could not read where this is used')); }, seen ? 400 : 0);
    return () => { mine = false; clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const tests = useMemo(() => {
    const by = new Map<string, { id: string; title: string; project: string; steps: { n: number; words: string }[] }>();
    for (const u of seen?.uses || []) {
      const t = by.get(u.sessionId) || { id: u.sessionId, title: u.test, project: u.project, steps: [] };
      t.steps.push({ n: u.sequence, words: u.words }); by.set(u.sessionId, t);
    }
    return [...by.values()];
  }, [seen]);
  const steps = seen?.uses.length ?? element.steps;
  const where: Where | null = steps <= 1 ? 'everywhere' : chosenWhere;
  // The websites it is used on; from a step, the one that step is on, and for a pasted element the one it came from.
  const sites = useMemo(() => (seen ? [...new Set(seen.uses.map(u => u.site))].filter(Boolean).sort() : element.sites), [seen, element.sites]);
  const [onSite, setOnSite] = useState('');
  const site = onSite || (step && seen?.uses.find(u => u.actionId === step.actionId)?.site) || (copied && sites.find(s => isOn(siteName(copied.from.url), s))) || sites[0] || '';
  const onThatSite = new Set((seen?.uses || []).filter(u => u.site === site).map(u => u.sessionId));
  const touched = (seen?.uses || []).filter(u => where === 'everywhere' || (where === 'site' ? u.site === site : where === 'tests' ? picked.has(u.sessionId) : where === 'test' ? u.sessionId === step?.sessionId : where === 'step' && u.actionId === step?.actionId));
  const newPictures = touched.filter(u => u.actionType === 'assert-looks-same').length;
  // Steps changed on their own go to the element that has these selectors already, when there is one.
  const joins = seen?.already && !/^Unnamed /.test(seen.already.name) && touched.length > 0 && touched.length < steps ? seen.already : null;
  // From a step with none of its old selectors left, the person says whether it is still the same thing: kept
  // unsaid, a check of “Remove” went on being called “Add to cart”.
  const is = chosenIs ?? (!step || next.some(l => element.locators.includes(l)) ? 'same' : null);
  const here = step ? tests.find(t => t.id === step.sessionId) : undefined;

  function take(text: string) {
    try {
      const d = decodeSteps(text);
      const s = d.steps.find(x => x.locatorValues.length);
      if (!s) { setProblem('What you copied is not an element on a page. In the extension choose “Copy an element” and click it on your site.'); setBoxOpen(true); return; }
      const c = { locators: s.locatorValues, frameChain: (s.frameChain as unknown[] | undefined) ?? null, from: { url: s.url || d.from.url, title: d.from.title } };
      setCopied(c); setProblem(''); setBoxOpen(false); setCleaned(false);
      setDraft(backup ? withBackup(c.locators, element.locators) : c.locators);
    } catch (e) {
      setProblem(e instanceof ClipboardError && e.code !== 'NOT_STEPS' ? e.message : text.trim() ? 'What you copied last is not an element. In the extension choose “Copy an element”, click it on your site, then paste here.' : 'Nothing copied yet. In the extension choose “Copy an element”, click it on your site, then paste here.');
      setBoxOpen(true);
    }
  }
  async function readClipboard() {
    setProblem('');
    const read = navigator.clipboard?.readText?.bind(navigator.clipboard);
    if (!read) { setBoxOpen(true); return; }
    try { take(await read()); } catch { setBoxOpen(true); }
  }
  useEffect(() => { if (paste && !started.current) { started.current = true; readClipboard(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function keepOld(on: boolean) {
    setBackup(on); setCleaned(false);
    if (copied) setDraft(on ? withBackup(copied.locators, element.locators) : copied.locators);
  }
  const set = (i: number, v: string) => setDraft(d => d.map((x, j) => (j === i ? v : x)));

  const count = where === 'everywhere' ? tests.length : where === 'tests' ? picked.size : where === 'site' ? onThatSite.size : where ? 1 : 0;
  async function save() {
    if (!changed || !seen || !where || unsaid) return;
    setSaving(true); setProblem('');
    const scope: ChangeScope = where === 'test' ? 'tests' : where;
    try {
      const r = await changeElement(element.id, {
        locators: next, ...(frame !== undefined ? { frameChain: frame } : {}), scope, version: element.version, ...(newName ? { name: newName } : {}),
        ...(where === 'test' ? { sessionIds: [step!.sessionId] } : where === 'tests' ? { sessionIds: [...picked] } : where === 'site' ? { site } : where === 'step' ? { actionId: step!.actionId } : {}),
      });
      sayChanged(r, onSaved); onSaved(); onClose();
    } catch (e: any) { setProblem(e?.message || 'Could not save the change'); setSaving(false); }
  }

  const newName = joins ? joins.name : is === 'other' ? name.trim() : '';
  const unsaid = !joins && (!is || (is === 'other' && !newName));
  // What it would be called by its new selectors.
  const rename = seen?.called && seen.called !== element.name && !/^Unnamed|\{\{/.test(seen.called) ? seen.called : '';
  const leftOut = copied && backup ? copied.locators.filter(l => !next.includes(l)).length : 0;
  const choice = (value: Where, label: React.ReactNode) => (
    <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
      <input type="radio" name="element-where" checked={where === value} onChange={() => setWhere(value)} className="mt-1" />
      <span className="min-w-0">{label}</span>
    </label>
  );
  const siteCopied = copied ? siteName(copied.from.url) : '';
  const missing = (seen?.withoutValue || []).filter(w => where === 'everywhere' || (where === 'site' ? onThatSite.has(w.sessionId) : where === 'tests' ? picked.has(w.sessionId) : w.sessionId === step?.sessionId));

  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={leave}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="element-dialog-title" data-testid="element-dialog"
        className="bg-card rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col outline-none" onClick={e => e.stopPropagation()}
        onPaste={e => { const t = e.clipboardData.getData('text/plain'); if (looksLikeSteps(t)) { e.preventDefault(); take(t); } }}>
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="element-dialog-title" className="text-lg font-semibold text-ink break-words">Change “{element.name}”</h3>
            <p className="text-sm text-muted mt-0.5">{sitesText(sites)} · used in {usedIn({ steps, tests: seen ? tests.length : element.tests })}</p>
          </div>
          <button type="button" onClick={leave} aria-label="Close" className="p-1 text-subtle hover:text-ink shrink-0"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-6 py-5 space-y-5 overflow-y-auto">
          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant={copied ? 'secondary' : 'primary'} onClick={readClipboard}><ClipboardPaste className="w-4 h-4" aria-hidden />{copied ? 'Paste again' : 'Paste a copied element'}</Button>
              {!copied && <p className="text-xs text-muted min-w-0 flex-1 basis-64">In the Chrome extension choose “Copy an element”, click it on your site, then paste it here. Or change the selectors below by hand.</p>}
            </div>
            {boxOpen && (
              <Textarea autoFocus rows={2} aria-label="Paste the copied element here" placeholder="Press Cmd+V (Ctrl+V on Windows) here" className="w-full font-mono text-xs"
                onChange={e => { if (looksLikeSteps(e.target.value)) take(e.target.value); }} />
            )}
            {problem && <div role="alert" className="bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{problem}</div>}
            {copied && (
              <div className="rounded-lg border border-line bg-raised px-4 py-2.5 space-y-1.5" data-testid="copied-element">
                <p className="text-sm text-ink">Copied from <span className="font-medium break-words">{shortAddress(copied.from.url) || copied.from.title || 'a page'}</span></p>
                <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
                  <input type="checkbox" checked={backup} onChange={e => keepOld(e.target.checked)} className="mt-1" />
                  <span>Keep the old selectors as backup<span className="block text-xs text-muted">For when one environment, such as production, still has the old page.{leftOut > 0 && cleaned === false ? ` ${leftOut} of the copied ones ${leftOut === 1 ? 'is' : 'are'} left out: there is room for ${MOST_SELECTORS}, and one that only says a place on the page could find something else on the old page.` : ''}</span></span>
                </label>
              </div>
            )}
            {copied && sites.length > 0 && siteCopied && !sites.some(s => isOn(siteCopied, s)) && (
              <Callout tone="warning">You copied this from {siteCopied}, but this element is used on {sitesText(sites)}. Check that it is the right one.</Callout>
            )}
          </section>

          {changed && back.put.length > 0 && (
            <Callout tone="warning" title="The old selector had a variable">
              <p>{back.put.map(p => `{{${p.name}}} now stands as “${p.text}”`).join(', ')}, so a run would find only that.</p>
              <Button size="sm" variant="secondary" className="mt-2" onClick={() => { setDraft(back.locators); setCleaned(true); }}>Put {back.put.map(p => `{{${p.name}}}`).join(' and ')} back</Button>
            </Callout>
          )}
          {changed && back.left.length > 0 && <Callout tone="warning">The old selectors had {back.left.map(n => `{{${n}}}`).join(' and ')}. The new ones do not. Add it by hand if this element changes from run to run.</Callout>}
          {changed && !back.put.length && !back.left.length && dateIn(next) && !dateIn(element.locators) && <Callout tone="warning">The new selectors hold a date, {dateIn(next)}, so a run would find that day only. Type a placeholder such as {'{{TODAY}}'} in its place if the day should move.</Callout>}
          <section aria-labelledby="element-new-h">
            <h4 id="element-new-h" className="text-sm font-semibold text-ink">Selectors</h4>
            <p className="text-xs text-muted mb-2">A run looks with all of them, and the first counts most.</p>
            <ol className="space-y-1.5">
              {draft.map((v, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="w-4 shrink-0 text-right text-xs tabular-nums text-subtle" aria-hidden>{i + 1}</span>
                  <input value={v} onChange={e => set(i, e.target.value)} aria-label={`Selector ${i + 1}`} spellCheck={false}
                    className="min-w-0 flex-1 px-2 py-1.5 border border-line rounded font-mono text-xs text-ink bg-card outline-none focus:border-brand-300 focus:ring-1 focus:ring-brand-300" />
                  <IconButton size="sm" label={`Make selector ${i + 1} the first`} disabled={i === 0} onClick={() => setDraft(d => [d[i], ...d.filter((_, j) => j !== i)])}><ArrowUp /></IconButton>
                  <IconButton size="sm" label={`Remove selector ${i + 1}`} disabled={draft.length === 1} onClick={() => setDraft(d => d.filter((_, j) => j !== i))}><X /></IconButton>
                </li>
              ))}
            </ol>
            {draft.length >= MOST_SELECTORS ? <p className="mt-1.5 text-xs text-muted">{MOST_SELECTORS} is the most.</p> : <Button variant="ghost" size="sm" className="mt-1.5" onClick={() => setDraft(d => [...d, ''])}><Plus className="w-3.5 h-3.5" aria-hidden />Add a selector</Button>}
            {draft.map((v, i) => (v.trim() && unreadable(v) ? <p key={i} role="alert" className="mt-1 text-xs text-warning-fg">Selector {i + 1} cannot be read. Check its brackets and quotes.</p> : null))}
            {cleaned && <p className="mt-1 text-xs text-muted">The variable is back. Selectors without it were taken out, since they would find one fixed day or thing.</p>}
            {changed && (
              <details className="mt-2" open={!!copied}>
                <summary className="text-xs text-muted cursor-pointer">What it was before</summary>
                <ol className="mt-1 space-y-0.5 pl-5 list-decimal text-xs text-muted" data-testid="element-before">
                  {element.locators.map((l, i) => <li key={i} className="font-mono break-all">{l}</li>)}
                </ol>
              </details>
            )}
          </section>

          {changed && missing.length > 0 && (
            <Callout tone="warning" title="No value found for a variable">
              <ul className="list-disc pl-4">{missing.slice(0, 6).map(m => <li key={m.sessionId}>{m.test}: {m.names.map(n => `{{${n}}}`).join(', ')}</li>)}{missing.length > 6 && <li>and {missing.length - 6} more</li>}</ul>
              <p className="mt-1">These tests will not start until the variable has a value.</p>
            </Callout>
          )}

          {changed && newPictures > 0 && next[0] !== element.locators[0] && <p className="text-xs text-muted">The accepted {newPictures === 1 ? 'picture' : 'pictures'} of {newPictures === 1 ? 'a “Looks the same” check' : `${newPictures} “Looks the same” checks`} will be taken again in the next run. Undo does not bring {newPictures === 1 ? 'it' : 'them'} back.</p>}

          {steps > 1 && seen && (
            <section aria-labelledby="element-where-h" className="space-y-2" data-testid="element-where">
              <h4 id="element-where-h" className="text-sm font-semibold text-ink">Where to change it</h4>
              {!where && <p className="text-xs text-muted">Choose one. Other steps use this too.</p>}
              {choice('everywhere', <>Everywhere<span className="text-muted"> · {usedIn({ steps, tests: tests.length })}</span></>)}
              {sites.length > 1 && choice('site', <>Only on {sites.length === 2 || !!step ? site : (
                <select value={site} onChange={e => { setOnSite(e.target.value); setWhere('site'); }} aria-label="Website" className="border border-line rounded bg-card px-1 py-0.5 text-sm text-ink">{sites.map(s => <option key={s} value={s}>{s}</option>)}</select>
              )}<span className="text-muted"> · {testsWord(onThatSite.size)}</span></>)}
              {here && tests.length > 1 && choice('test', <>Only in this test<span className="text-muted"> · {here.title}</span></>)}
              {here && here.steps.length > 1 && choice('step', 'Only in this step')}
              {tests.length > 1 && choice('tests', 'Choose tests')}
              {where === 'tests' ? (
                <div className="rounded-lg border border-line max-h-52 overflow-y-auto divide-y divide-line">
                  {tests.map(t => (
                    <label key={t.id} className="flex items-start gap-2 px-3 py-2 text-sm cursor-pointer">
                      <input type="checkbox" className="mt-1" checked={picked.has(t.id)} onChange={e => setPicked(p => { const n = new Set(p); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} />
                      <span className="min-w-0"><span className="text-ink break-words">{t.title}</span><span className="block text-xs text-muted">{t.project} · {t.steps.length === 1 ? 'step' : 'steps'} {t.steps.map(s => s.n).join(', ')}</span></span>
                    </label>
                  ))}
                </div>
              ) : where === 'everywhere' && tests.length > 1 && (
                <details>
                  <summary className="text-xs text-muted cursor-pointer">Show the {testsWord(tests.length)}</summary>
                  <ul className="mt-1 text-xs text-muted space-y-0.5 pl-5 list-disc">{tests.map(t => <li key={t.id}><span className="text-ink">{t.title}</span> · {t.project}</li>)}</ul>
                </details>
              )}
              {element.alike.length > 0 && where === 'everywhere' && <p className="text-xs text-warning-fg">Not changed: “{element.alike[0].name}” {whereText(element.alike[0])}, which looks the same. To change both at once, close this and answer Yes to “Is it the same?” first.</p>}
              {where && where !== 'everywhere' && <p className="text-xs text-muted">The other {where === 'step' ? 'steps' : where === 'site' ? 'websites' : 'tests'} keep the old selectors. From then on these are two separate elements.</p>}
            </section>
          )}
          {changed && joins && (
            <Callout tone="info">These selectors already belong to “{joins.name}”, used in {usedIn(joins)}. {where === 'step' ? 'This step' : 'The steps you change'} will use that element and say its name.</Callout>
          )}
          {changed && !joins && (
            <fieldset className="space-y-2" data-testid="element-name">
              <legend className="text-sm font-semibold text-ink">What do the new selectors find?</legend>
              <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
                <input type="radio" name="element-is" checked={is === 'same'} onChange={() => setIs('same')} className="mt-1" />
                <span className="min-w-0 break-words">Still “{element.name}”<span className="text-muted"> · the name stays</span></span>
              </label>
              <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
                <input type="radio" name="element-is" checked={is === 'other'} onChange={() => { setIs('other'); if (!name) setName(rename); }} className="mt-1" />
                <span>Something else<span className="text-muted"> · the steps you change say its new name</span></span>
              </label>
              {is === 'other' && <Input value={name} maxLength={120} onChange={e => setName(e.target.value)} aria-label="Its name" placeholder="Its name, such as Remove button" className="!w-80 max-w-full ml-6" />}
            </fieldset>
          )}
        </div>

        <div className="px-6 py-4 border-t border-line flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!changed || !seen || saving || count === 0 || unsaid}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}{steps <= 1 ? 'Save' : !where ? 'Choose where to change it' : where === 'step' ? 'Change this step' : `Change in ${testsWord(count)}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
const shortAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').split(/[?#]/)[0];
const isOn = (host: string, site: string) => host === site || host.endsWith(`.${site}`);
// The same website as the server sees it: a port counts on this computer only.
function siteName(url: string): string { try { const u = new URL(url); return (u.hostname === 'localhost' || /^[\d.]+$/.test(u.hostname) ? u.host : u.hostname).replace(/^www\./, ''); } catch { return ''; } }
