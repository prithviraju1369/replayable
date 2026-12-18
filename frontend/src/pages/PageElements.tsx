import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Crosshair, ClipboardPaste, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../ui/confirm';
import { usePageTitle, PageHeader, Badge, Button, Callout, Card, EmptyState, ListToolbar, Pager, Segmented, Select, Table, TD, TH, THead, TR, useDialog, usePaging } from '../ui';
import { DateTime } from '../ui/format';
import { ElementDialog, sayChanged } from '../components/ElementDialog';
import { AlikeQuestion, ElementName } from '../components/ElementLine';
import { dateIn, inFilter, matches, sitesText, usedIn, whereText } from '../lib/pageElements';
import type { ElementFilter, PageElement } from '../lib/pageElements';
import { deleteElement, getElement, listElements, restoreElement } from '../lib/pageElementData';
import type { PageElementFull } from '../lib/pageElementData';

// ── One element, at the side ──
function ElementDrawer({ id, viewOnly, stamp, onChange, onReload, onClose, onOpen }: { id: string; viewOnly: boolean; stamp: number; onChange: (e: PageElement, paste: boolean) => void; onReload: () => void; onClose: () => void; onOpen: (id: string) => void }) {
  const ref = useDialog(onClose);
  const confirm = useConfirm();
  const [e, setE] = useState<PageElementFull | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => { let mine = true; getElement(id).then(x => { if (mine) { setE(x); setProblem(''); } }).catch(err => mine && setProblem(err?.message || 'Could not load this element')); return () => { mine = false; }; }, [id, stamp]);
  const day = e ? dateIn(e.locators) : null;
  const tests = useMemo(() => { const by = new Map<string, { id: string; title: string; project: string; steps: { n: number; words: string }[] }>(); for (const u of e?.uses || []) { const t = by.get(u.sessionId) || { id: u.sessionId, title: u.test, project: u.project, steps: [] }; t.steps.push({ n: u.sequence, words: u.words }); by.set(u.sessionId, t); } return [...by.values()]; }, [e]);

  async function back(v: PageElementFull['earlier'][number]) {
    if (!e || !(await confirm({ title: 'Go back to these selectors?', message: e.steps ? `“${e.name}” changes back in ${usedIn(e)}.` : `“${e.name}” changes back.`, confirmLabel: 'Go back' }))) return;
    try { sayChanged(await restoreElement(e.id, v.id, e.version), onReload); onReload(); } catch (err: any) { toast.error(err?.message || 'Could not go back'); }
  }
  async function remove() {
    if (!e || !(await confirm({ title: `Delete “${e.name}”?`, message: 'No test uses it.', confirmLabel: 'Delete', danger: true }))) return;
    try { await deleteElement(e.id); toast.success('Deleted'); onReload(); onClose(); } catch (err: any) { toast.error(err?.message || 'Could not delete it'); }
  }

  return (
    <div className="fixed inset-0 qa-backdrop z-40 flex justify-end" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={e ? e.name : 'Page element'} data-testid="element-drawer"
        className="bg-card shadow-2xl w-full max-w-xl h-full flex flex-col outline-none" onClick={x => x.stopPropagation()}>
        <div className="px-6 py-4 border-b border-line flex items-start justify-between gap-3">
          <div className="min-w-0">
            {e ? <ElementName element={e} editable={!viewOnly} onRenamed={onReload} className="text-lg font-semibold text-ink" /> : <span className="text-lg font-semibold text-ink">Page element</span>}
            {e && <p className="text-sm text-muted break-all">{e.sites.length > 2 ? e.sites.join(', ') : sitesText(e.sites)}{e.page ? ` · ${e.page}` : ''}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-subtle hover:text-ink shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-5 space-y-6 overflow-y-auto">
          {problem && <Callout tone="warning">{problem}</Callout>}
          {!e && !problem && <p className="text-sm text-subtle">Loading…</p>}
          {e && (
            <>
              <section>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">Selectors</h3>
                  {!viewOnly && <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => onChange(e, true)}><ClipboardPaste className="w-3.5 h-3.5" aria-hidden />Paste a copied element</Button><Button size="sm" variant="secondary" onClick={() => onChange(e, false)}><Pencil className="w-3.5 h-3.5" aria-hidden />Change</Button></div>}
                </div>
                <ol className="mt-2 space-y-1 pl-5 list-decimal text-xs text-ink marker:text-subtle">{e.locators.map((l, i) => <li key={i} className="font-mono break-all">{l}</li>)}</ol>
                {day && <p className="mt-2 text-xs text-warning-fg">It holds a date, {day}, so it finds that day only. Put a <Link to="/dynamic-placeholders" className="underline">placeholder</Link> in its place to find another day in each run.</p>}
                <AlikeQuestion element={e} editable={!viewOnly} onDone={into => { if (into && into !== e.id) onOpen(into); onReload(); }} />
                {e.changedAt && <p className="mt-2 text-xs text-muted">Last changed <DateTime value={e.changedAt} />{e.changedBy ? ` by ${e.changedBy}` : ''}</p>}
              </section>
              <section>
                <h3 className="text-sm font-semibold text-ink">{e.steps ? `Used in ${usedIn(e)}` : 'No test uses it'}</h3>
                {tests.length > 0 && (
                  <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                    {tests.map(t => (
                      <li key={t.id} className="px-3 py-2 text-sm">
                        <Link to={`/sessions/${t.id}`} className="text-brand-600 hover:underline break-words">{t.title}</Link><span className="text-xs text-muted"> · {t.project}</span>
                        {t.steps.map(s => <span key={s.n} className="block text-xs text-muted break-words">Step {s.n}: {s.words}</span>)}
                      </li>
                    ))}
                  </ul>
                )}
                {!e.steps && !viewOnly && <Button size="sm" variant="secondary" className="mt-2" onClick={remove}><Trash2 className="w-3.5 h-3.5" aria-hidden />Delete</Button>}
              </section>
              {e.earlier.length > 0 && (
                <section>
                  <h3 className="text-sm font-semibold text-ink">Earlier selectors</h3>
                  <ul className="mt-2 space-y-2">
                    {e.earlier.map(v => (
                      <li key={v.id} className="rounded-lg border border-line px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                          <span>Used until <DateTime value={v.replacedAt} />{v.replacedBy ? `. Changed by ${v.replacedBy}` : ''}</span>
                          {!viewOnly && <Button size="sm" variant="secondary" onClick={() => back(v)}><RotateCcw className="w-3.5 h-3.5" aria-hidden />Go back to these</Button>}
                        </div>
                        <ol className="mt-1 pl-5 list-decimal text-xs text-muted">{v.locators.map((l, i) => <li key={i} className="font-mono break-all">{l}</li>)}</ol>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── The list ──
export function PageElements() {
  usePageTitle('Page elements');
  const { viewOnly } = useAuth();
  const [params, setParams] = useSearchParams();
  const open = params.get('element');
  const [all, setAll] = useState<PageElement[] | null>(null);
  const [problem, setProblem] = useState('');
  const [typed, setTyped] = useState('');
  const [site, setSite] = useState('');
  const [filter, setFilter] = useState<ElementFilter>('all');
  const [stamp, setStamp] = useState(0);
  const [changing, setChanging] = useState<{ element: PageElement; paste: boolean } | null>(null);

  function load() { setStamp(s => s + 1); listElements().then(l => { setAll(l); setProblem(''); }).catch(e => setProblem(e?.message || 'Could not load the page elements')); }
  useEffect(() => { load(); }, []);
  const show = (id: string | null) => setParams(p => { const n = new URLSearchParams(p); if (id) n.set('element', id); else n.delete('element'); return n; }, { replace: true });

  const sites = useMemo(() => [...new Set((all || []).flatMap(e => e.sites))].sort(), [all]);
  const inSite = useMemo(() => (all || []).filter(e => (!site || e.sites.includes(site)) && matches(e, typed)), [all, site, typed]);
  const rows = inSite.filter(e => inFilter(e, filter));
  // Two "Sign in button" are told apart by one of their tests.
  const twice = useMemo(() => { const seen = new Set<string>(), again = new Set<string>(); for (const e of all || []) { if (seen.has(e.name)) again.add(e.name); seen.add(e.name); } return again; }, [all]);
  const n = (f: ElementFilter) => inSite.filter(e => inFilter(e, f)).length;
  const paging = usePaging(rows, `${typed}|${site}|${filter}`);

  return (
    <div>
      <PageHeader title="Page elements" meta="The buttons, fields and links your tests use. Change one here and it changes in every test that uses it, in all projects." />
      {problem && !all && <Callout tone="warning" title="The list did not load"><Button variant="secondary" onClick={load}>Try again</Button></Callout>}
      {!all && !problem && <div className="text-subtle text-sm">Loading…</div>}
      {all && all.length === 0 && <Card><EmptyState icon={<Crosshair />} title="No page elements yet" hint="Record a test, and the buttons and fields it uses are listed here by themselves." /></Card>}
      {all && all.length > 0 && (
        <>
          <ListToolbar search={typed} onSearch={setTyped} placeholder="Search by name or selector">
            {sites.length > 1 && (
              <Select value={site} onChange={e => setSite(e.target.value)} aria-label="Website" className="!w-auto max-w-full">
                <option value="">All websites</option>{sites.filter(Boolean).map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
            )}
          </ListToolbar>
          <div className="mb-3 overflow-x-auto">
            <Segmented<ElementFilter> value={filter} onChange={setFilter} options={[
              { value: 'all', label: `All ${n('all')}` }, { value: 'alike', label: `Look the same ${n('alike')}` }, { value: 'date', label: `Hold a date ${n('date')}` }, { value: 'unused', label: `Not used ${n('unused')}` },
            ]} />
          </div>
          {rows.length === 0 ? <Card><EmptyState icon={<Crosshair />} title={filter === 'alike' ? 'None look the same' : filter === 'date' ? 'None hold a date' : filter === 'unused' ? 'Every element is used' : 'Nothing found'} hint={typed || site ? 'Try another word or website.' : undefined} /></Card> : (
            <Table>
              <THead><tr><TH>Name</TH><TH className="hidden sm:table-cell">Website</TH><TH>Used in</TH></tr></THead>
              <tbody>
                {paging.rows.map(e => (
                  <TR key={e.id}>
                    <TD>
                      <button type="button" onClick={() => show(e.id)} className="text-left font-medium text-brand-600 hover:underline break-words">{e.name}</button>
                      {e.alike.length > 0 && <Badge tone="warning" className="ml-2">Looks like another</Badge>}
                      {dateIn(e.locators) && <Badge tone="warning" className="ml-2">Holds a date</Badge>}
                      {twice.has(e.name) && <span className="block text-xs text-muted">{whereText(e)}</span>}
                      <span className="block font-mono text-xs text-subtle truncate max-w-[11rem] sm:max-w-md lg:max-w-xl" title={e.locators[0]}>{e.locators[0]}</span>
                      {filter === 'alike' && e.locators.slice(1, 4).map(l => <span key={l} className="block font-mono text-xs text-subtle truncate max-w-[11rem] sm:max-w-md lg:max-w-xl" title={l}>{l}</span>)}
                    </TD>
                    <TD className="hidden sm:table-cell"><span className="break-words">{sitesText(e.sites)}</span>{e.page && e.page !== '/' && <span className="block text-xs text-subtle truncate max-w-[14rem]" title={e.page}>{e.page}</span>}</TD>
                    <TD className="whitespace-normal">{usedIn(e)}{e.projects > 1 && <span className="block text-xs text-subtle">{e.projects} projects</span>}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          )}
          <Pager paging={paging} noun="elements" />
        </>
      )}
      {open && !changing && <ElementDrawer key={open} id={open} viewOnly={viewOnly} stamp={stamp} onChange={(element, paste) => setChanging({ element, paste })} onReload={load} onClose={() => show(null)} onOpen={show} />}
      {changing && <ElementDialog element={changing.element} paste={changing.paste} onClose={() => setChanging(null)} onSaved={load} />}
    </div>
  );
}
