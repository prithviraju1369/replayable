import { useState } from 'react';
import { Link } from 'react-router';
import { Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Input } from '../ui';
import { useConfirm } from '../ui/confirm';
import { MOST_SELECTORS, leads, usedIn, whereText } from '../lib/pageElements';
import type { PageElement } from '../lib/pageElements';
import { joinElements, notTheSame, renameElement } from '../lib/pageElementData';

/** An element's name, with a pencil to give it another one. */
export function ElementName({ element, editable, onRenamed, className = 'font-medium text-ink' }: { element: PageElement; editable: boolean; onRenamed: () => void; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  async function save() {
    const name = (draft || '').trim();
    if (!name || name === element.name) { setDraft(null); return; }
    try { await renameElement(element.id, name); setDraft(null); toast.success('Renamed'); onRenamed(); } catch (e: any) { toast.error(e?.message || 'Could not rename it'); }
  }
  if (draft !== null) return (
    <form className="flex flex-wrap items-center gap-1.5" onSubmit={e => { e.preventDefault(); e.stopPropagation(); save(); }}>
      <Input autoFocus value={draft} maxLength={120} aria-label="The element's name" className="!w-64 max-w-full" onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } }} />
      <Button type="submit" size="sm">Save</Button><Button type="button" size="sm" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
    </form>
  );
  return (
    <span className="inline-flex items-center gap-1 min-w-0">
      <span className={`break-words ${className}`}>{element.name}</span>
      {editable && <button type="button" onClick={() => setDraft(element.name)} aria-label={`Rename “${element.name}”`} title="Rename" className="p-0.5 text-subtle hover:text-brand-600 rounded outline-none focus-visible:ring-2 focus-visible:ring-brand-300"><Pencil className="w-3 h-3" /></button>}
    </span>
  );
}

/** "Looks like “Sign in button”. Is it the same?": the first of the elements this one may be. */
export function AlikeQuestion({ element, editable, onDone }: { element: PageElement; editable: boolean; onDone: (joinedInto?: string) => void }) {
  const confirm = useConfirm();
  const other = element.alike[0];
  if (!other || !editable) return null;
  const [first, second] = leads(element, other) ? [element, other] : [other, element];
  async function same() {
    if (!(await confirm({
      title: `Make these one element?`,
      message: (
        <>
          <p>“{first.name}” {whereText(first)} and “{second.name}” {whereText(second)} will both use these selectors, and change together from then on:</p>
          <ol className="mt-2 pl-5 list-decimal text-xs font-mono break-all space-y-0.5">{[...new Set([...first.locators, ...second.locators])].slice(0, MOST_SELECTORS).map(l => <li key={l}>{l}</li>)}</ol>
        </>
      ),
      confirmLabel: 'Yes, the same',
    }))) return;
    try { const r = await joinElements(first.id, second.id, { version: first.version, otherVersion: second.version }); toast.success(`Now one element, used in ${usedIn(r.element)}`); onDone(first.id); } catch (e: any) { toast.error(e?.message || 'Could not join them'); }
  }
  async function no() {
    try { await notTheSame(element.id, other.id); toast.success('They stay two elements. Give them different names to tell them apart.'); onDone(); } catch (e: any) { toast.error(e?.message || 'Could not save that'); }
  }
  return (
    <p className="mt-1 text-xs text-warning-fg flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="element-alike">
      <span>Looks like <Link to={`/page-elements?element=${other.id}`} className="underline">“{other.name}”</Link> {whereText(other)}. Is it the same?</span>
      <button type="button" onClick={same} className="font-medium text-brand-600 hover:underline">Yes</button>
      <button type="button" onClick={no} className="font-medium text-brand-600 hover:underline">No</button>
    </p>
  );
}

/** The element of a step, on the test's page: its name, where else it is used, and "Change". */
export function StepElement({ element, editable, onChange, onReload }: { element: PageElement; editable: boolean; onChange: (paste: boolean) => void; onReload: () => void }) {
  return (
    <div data-testid="step-element">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <ElementName element={element} editable={editable} onRenamed={onReload} />
        <Link to={`/page-elements?element=${element.id}`} className="text-xs text-muted hover:underline">used in {usedIn(element)}</Link>
        {editable && <button type="button" onClick={() => onChange(false)} className="text-xs font-medium text-brand-600 hover:underline">Change</button>}
        {editable && <button type="button" onClick={() => onChange(true)} className="text-xs font-medium text-brand-600 hover:underline">Paste a copied element</button>}
      </div>
      <AlikeQuestion element={element} editable={editable} onDone={onReload} />
    </div>
  );
}
