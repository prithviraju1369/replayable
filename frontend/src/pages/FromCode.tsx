// "Bring tests from code": a person's coding agent reads their Playwright, Selenium, Cypress
// or other tests and writes one file; here it is looked at and made into tests. Nothing is
// stored before the person has seen what comes over and what does not.
// (backend services/codeImportService.js; the kit: scripts/build-migration-kit.mjs.)
import { Picker } from '../ui/Picker';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Download, FileCode2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { previewCodeImport, runCodeImport, type CodeUpload } from '../lib/api';
import { Badge, Button, Callout, Card, Field, Input, Page, PageHeader, Select, usePageTitle, NOTHING_CHECKED_WHY } from '../ui';
import { AccountLine, CopyButton, Long, NotBrought, Opens, Prompt, SaidSteps, count, notLookedAt, notTied, muchLeftOut } from '../components/fromCode/parts';
import { readCodeLines, sortChosen, type CodeLines } from '../lib/codeLines';
import { codeRetriesSaying } from '../lib/retried';
import { codeFailWhenSaying } from '../lib/failWhen';
import type { CodeImportPreview, CodeProblem } from '../types';

const PROMPT = 'Read replayable-migration/REPLAYABLE-MIGRATION.md and do what it says.';
const NEW = 'new';
const STATUS: Record<string, { label: string; tone: 'brand' | 'info' | 'neutral' | 'warning' }> = {
  kept: { label: 'Stays as you changed it', tone: 'neutral' }, new: { label: 'New', tone: 'brand' }, changed: { label: 'Changed in your code', tone: 'info' }, same: { label: 'The same as before', tone: 'neutral' }, edited: { label: 'Changed here too', tone: 'warning' },
};

function Step({ n, title, children, done }: { n: number; title: string; children: ReactNode; done?: boolean }) {
  return (
    <Card className="p-5">
      <div className="flex gap-3.5">
        <span className="grid place-items-center w-7 h-7 shrink-0 rounded-full bg-brand-50 text-brand-700 text-sm font-semibold ring-1 ring-brand-100" aria-hidden>{n}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-ink leading-7">{title}{done && <span className="sr-only"> (done)</span>}</h2>
          <div className="mt-2 space-y-3 text-sm text-ink">{children}</div>
        </div>
      </div>
    </Card>
  );
}

export function FromCode() {
  usePageTitle('Bring tests from code');
  const { projects, refreshProjects } = useApp();
  const { viewOnly } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [file, setFile] = useState<{ name: string; text: string; of: string | null } | null>(null);
  // The cited lines of the code (lines.json): read here, beside the steps, and never sent.
  const [code, setCode] = useState<CodeLines | null>(null);
  const [problems, setProblems] = useState<{ list: CodeProblem[]; total: number; forAgent: string } | null>(null);
  const [preview, setPreview] = useState<CodeImportPreview | null>(null);
  const [project, setProject] = useState<string>(params.get('project') || NEW);
  // Where they go is the person's word once they have said it; until then, where these tests are already.
  const [chosen, setChosen] = useState(!!params.get('project'));
  const [name, setName] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [share, setShare] = useState(true);
  const [replace, setReplace] = useState<Set<string>>(new Set());
  const [anyway, setAnyway] = useState(false);
  // "It is the same code": a repository that was moved or renamed.
  const [same, setSame] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<'reading' | 'bringing' | null>(null);
  const [error, setError] = useState('');
  const look = useRef<HTMLDivElement>(null);
  const asked = useRef(0);

  // Looked at again when the project changes: what is new there and what is known is another answer.
  async function read(text: string, into: string, isSame = false) {
    const n = ++asked.current;
    setBusy('reading'); setError('');
    try {
      const r = await previewCodeImport({ file: text, projectId: into === NEW ? null : into, ...(isSame ? { same: true } : {}) });
      if (n !== asked.current) return;
      if (!r.readable) { setProblems({ list: r.problems || [], total: r.total || 0, forAgent: r.forAgent || '' }); setPreview(null); return; }
      setProblems(null);
      setPreview(r.preview!);
      setReplace(new Set()); setAnyway(false); setOpen(null); setSame(isSame);
      if (into === NEW) setName(v => v || r.preview!.suggestedName || '');
      if (into === NEW && !chosen && r.preview!.known) setProject(r.preview!.known.id);
      requestAnimationFrame(() => look.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (err: any) { if (n === asked.current) { setError(err.message || 'The file could not be read'); setPreview(null); setProblems(null); } }
    finally { if (n === asked.current) setBusy(null); }
  }
  const tooLarge = (f: File) => f.size > 12 * 1024 * 1024 && `${f.name} is larger than 12 MB. Ask your agent for several files, one folder of tests each.`;
  function takeLines(text: string): boolean {
    const found = readCodeLines(text);
    if (found) setCode(found); else setError('lines.json cannot be read. Run the checker again and choose the one it writes. It was not sent anywhere.');
    return !!found;
  }
  async function chooseLines(all: File[]) {
    if (!all.length) return;
    const wrong = tooLarge(all[0]);
    if (wrong) { setError(wrong); return; }
    setError('');
    takeLines(await all[0].text());
  }
  async function choose(all: File[]) {
    const read2: { name: string; text: string }[] = [];
    for (const f of all) { const wrong = tooLarge(f); if (wrong) { setError(wrong); return; } read2.push({ name: f.name, text: await f.text() }); }
    const { main, lines, wrong } = sortChosen(read2);
    if (wrong) { setError(wrong); return; }
    setError('');
    if (lines) { if (!takeLines(lines.text)) return; } else setCode(null);
    if (!main) { if (!file) setError('That is lines.json, which only shows your code beside the steps. Choose replayable-migration.json too.'); return; }
    let of: string | null = null; try { const doc = JSON.parse(main.text); of = typeof doc?.account?.of === 'string' ? doc.account.of : null; } catch { /* said by the server, with the place */ }
    setFile({ ...main, of });
    setValues({});
    await read(main.text, project);
  }
  const beside = code && file && code.of === file.of ? code.lines : null;
  useEffect(() => { if (file) read(file.text, project); }, [project]); // eslint-disable-line react-hooks/exhaustive-deps
  // The address names the project; it may still be loading when the page opens.
  useEffect(() => { if (project !== NEW && projects.length && !projects.some(p => p.id === project)) setProject(NEW); }, [projects, project]);

  async function bring() {
    if (!file || !preview) return;
    setBusy('bringing'); setError('');
    const upload: CodeUpload = { file: file.text, share, values, replace: [...replace], ...(same ? { same: true } : {}), ...(project === NEW ? { projectName: name.trim() } : { projectId: project }) };
    try {
      const { result } = await runCodeImport(upload);
      await refreshProjects();
      window.dispatchEvent(new Event('qa:tests-changed'));
      // Shared steps are part of the tests that use them: the tests are what is counted.
      const own = (list: { shared?: boolean }[]) => list.filter(t => !t.shared).length;
      const parts = [own(result.added) ? `${count(own(result.added), 'test')} added` : '', own(result.updated) ? `${count(own(result.updated), 'test')} updated` : '', own(result.kept) ? `${own(result.kept)} left as you changed ${own(result.kept) === 1 ? 'it' : 'them'}` : ''].filter(Boolean);
      // Where the values went.
      if (result.environment?.created) parts.push(`values in the new environment “${result.environment.name}”`);
      const madeSets = (result.datasets || []).filter(d => d.created).length;
      if (madeSets) parts.push(`rows in ${count(madeSets, 'new dataset')}`);
      toast.success(parts.length ? parts.join(', ') : 'Uploaded: nothing has changed');
      navigate(`/projects/${result.project.id}/from-code`);
    } catch (err: any) { setError(err.message || 'The tests could not be brought over'); setBusy(null); }
  }

  const tests = preview?.tests || [];
  const coming = tests.filter(t => t.status === 'new' || t.status === 'changed' || ((t.status === 'edited' || t.status === 'kept') && replace.has(t.key)));
  // "Fail a step when the page…" is also taken by a test whose steps are the same as before (as its retries are).
  const settingComing = [...coming, ...tests.filter(t => t.status === 'same')];
  const both = [...tests, ...(preview?.shared || []).map(s => ({ ...s, noChecks: false }))];
  const edited = both.filter(t => t.status === 'edited'), kept = both.filter(t => t.status === 'kept');
  const none = tests.filter(t => t.noChecks);
  const lost = tests.filter(t => t.lost.length);
  const notBrought = (preview?.notConverted.length || 0) + lost.reduce((n, t) => n + t.lost.length, 0);
  const asks = (preview?.values || []).filter(v => v.tests > 0 || v.value != null || v.inFile != null || !v.secret);
  const again = !!preview?.project?.before;
  const nothingNew = !!preview && again && coming.length === 0 && edited.length === 0 && !(preview.shared || []).some(s => s.status === 'new' || s.status === 'changed');
  const address = asks.find(v => v.name === 'BASE_URL' && !v.secret);
  // Nothing has compared the file with the code, or not all of it: the person says that they know.
  const unlooked = preview ? notLookedAt(preview.account) : null;
  const unseen = unlooked || (preview ? notTied(preview.account) : null);
  const checks = tests.reduce((n, t) => n + t.checks, 0), conditional = tests.reduce((n, t) => n + (t.conditional || 0), 0);
  const fewer = tests.filter(t => t.fewer && t.before != null);
  const noAddress = !!address && address.tests > 0 && !(values[address.name] ?? address.value ?? '').trim();

  // A test changed here by hand that the code has changed too: whose steps it has from now on.
  const whose = (list: typeof both) => (
    <ul className="space-y-2">
      {list.map(t => (
        <li key={t.key} className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 basis-60 break-words">{t.id ? <Link to={`/tests/${t.id}`} target="_blank" className="hover:underline">{t.title}</Link> : t.title}</span>
          <Select value={replace.has(t.key) ? 'code' : 'mine'} onChange={e => setReplace(s => { const n = new Set(s); if (e.target.value === 'code') n.add(t.key); else n.delete(t.key); return n; })} aria-label={`What to keep of ${t.title}`} className="!w-56 text-sm">
            <option value="mine">Keep it as it is here</option>
            <option value="code">Replace it with your code’s</option>
          </Select>
        </li>
      ))}
    </ul>
  );

  if (viewOnly) return <Page width="narrow"><PageHeader title="Bring tests from code" /><Callout>You can look at this workspace, not change it. Ask an owner or admin to make you a member to bring tests in.</Callout></Page>;

  return (
    <Page width="narrow">
      <PageHeader title="Bring tests from code" meta="Already have tests in Playwright, Selenium, Cypress or another framework? Your coding agent reads them and writes one file. Replayable makes tests of it that you can read, run and change here." />
      <div className="space-y-4">
        <Step n={1} title="Give your agent the instructions" done={!!file}>
          <p>Steps 1 and 2 need the code of your tests, so a developer or whoever wrote them does them. Download the kit and put its folder into the repository of the tests. It holds the instructions and a small program that compares the agent’s work with your code. A strong model gives better tests: a weak one leaves more out, and you see here what.</p>
          <a href="/migrate/replayable-migration-kit.zip" download className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-line bg-card text-ink text-sm font-medium hover:bg-raised shadow-sm"><Download className="w-4 h-4" aria-hidden /> Download the kit</a>
          <p>Then say this to your agent (Cursor, GitHub Copilot, Claude Code, Codex or another):</p>
          <Prompt>{PROMPT}</Prompt>
          <p className="text-muted">The agent works on your computer, with your own subscription. Your code is not sent to Replayable, only the file the agent writes. It is told to leave passwords out; you enter them here.</p>
          <Opens title="What comes over, and what does not">
            <div className="space-y-2">
              <p>What a person does and sees comes over: opening pages, clicking, typing, choosing, uploading (a stand-in file with the same name) and downloading, dialogs, and checks of a page, a text, a field, a list, a request or an answer.</p>
              <p>What only code can do does not: how long something took, calculations of your own, two people in two browsers at once, programs outside the browser such as one that fills a database. The agent writes each of those down with the reason, and you see the list before anything is stored.</p>
              <p>The small program names each test and assertion of your code that is neither in the file nor on that list, and each check that is plainly weaker than its line. It cannot see everything: let somebody who knows the code look through its report.</p>
            </div>
          </Opens>
        </Step>

        <Step n={2} title="Choose the file it wrote">
          <p>When the program says “Everything is accounted for”, choose <code className="text-[13px]">replayable-migration/replayable-migration.json</code> here; nothing is stored yet. Beside it are <code className="text-[13px]">report.html</code>, a page that shows each line of your code and what it has become, and <code className="text-[13px]">lines.json</code>: choose that one too and your code stands under each step here. Both stay on your computer.</p>
          <label className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-brand-600 text-white text-sm font-medium hover:bg-brand-hover qa-btn-primary cursor-pointer focus-within:ring-2 focus-within:ring-brand-300">
            <Upload className="w-4 h-4" aria-hidden /> {file ? 'Choose another file' : 'Choose the file'}
            <input type="file" multiple accept=".json,application/json" className="sr-only" onChange={e => { const all = [...(e.target.files || [])]; e.target.value = ''; if (all.length) choose(all); }} />
          </label>
          {file && <p className="text-muted">{busy === 'reading' ? `Reading ${file.name}…` : file.name}</p>}
          {problems && (
            <Callout tone="danger" title={`${problems.total === 1 ? 'One thing' : `${problems.total} things`} in this file cannot be read`}>
              <p>Nothing of this file was brought in. Give what is below to whoever has the code: their agent corrects the file, and you choose it again here.</p>
              <ul className="mt-2 list-disc pl-5 space-y-1">{problems.list.slice(0, 8).map((p, i) => <li key={i} className="break-words">{p.where === 'file' ? 'The file' : p.where.charAt(0).toUpperCase() + p.where.slice(1)}: {p.what}</li>)}</ul>
              {problems.total > 8 && <p className="mt-1">And {problems.total - 8} more.</p>}
              <div className="mt-3"><CopyButton text={problems.forAgent} label="Copy for your agent" /></div>
            </Callout>
          )}
          {error && !preview && <Callout tone="danger">{error}</Callout>}
        </Step>

        {preview && (
          <div ref={look} className="scroll-mt-4">
            <Step n={3} title="Look at what comes over">
              <div data-testid="what-comes-over">
                <p className="text-lg font-semibold text-ink">{count(tests.length, 'test')} with {count(checks, 'check')} {tests.length === 1 ? 'comes' : 'come'} over</p>
                {again && !preview.otherCode && <p className="text-muted">{[['new', 'new'], ['changed', 'changed in your code'], ['same', 'the same as before'], ['edited', 'changed here by hand, and in your code'], ['kept', 'changed here by hand']].map(([k, w]) => [tests.filter(t => t.status === k).length, w] as const).filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}`).join(', ')}.</p>}
                {conditional > 0 && <p className={conditional > 3 && conditional > checks * 0.2 ? 'text-warning-fg' : 'text-muted'}>{count(conditional, 'check')} of them {conditional === 1 ? 'runs' : 'run'} only if something is on the page.</p>}
                {codeRetriesSaying(tests) && <p className="text-muted">{codeRetriesSaying(tests)}</p>}
                {codeFailWhenSaying(settingComing, tests.length) && <p className="text-muted" data-testid="fail-when-from-code">{codeFailWhenSaying(settingComing, tests.length)}</p>}
                <div className="mt-1"><AccountLine account={preview.account} checks={checks} /></div>
              </div>

              {none.length > 0 && (
                <Opens tone="warning" title={`${count(none.length, 'test')} ${none.length === 1 ? 'checks' : 'check'} nothing`}>
                  <p className="text-muted mb-2">{none.length === 1 ? 'It can' : 'They can'} run, but cannot fail when the page is wrong, so a run is shown as “Nothing checked”, never as passed.</p>
                  <ul className="list-disc pl-5 space-y-0.5">{none.map(t => <li key={t.key}>{t.title}</li>)}</ul>
                </Opens>
              )}
              {notBrought > 0 && <Opens tone="warning" open={muchLeftOut(preview.account)} title={`${count(notBrought, 'thing')} of your code ${notBrought === 1 ? 'does' : 'do'} not come over`}><NotBrought list={preview.notConverted} lost={lost} /></Opens>}
              {fewer.length > 0 && (
                <Opens tone="warning" open title={`${count(fewer.length, 'test')} ${fewer.length === 1 ? 'has' : 'have'} fewer checks than before`}>
                  <Long items={fewer}>{t => <li key={t.key} className="flex flex-wrap gap-x-2"><span className="min-w-0 flex-1 basis-60 break-words">{t.title}</span><span className="text-muted tabular-nums">{t.before} before, {t.checks} now</span></li>}</Long>
                </Opens>
              )}
              {preview.wrongOnPurpose.length > 0 && (
                <Opens tone="warning" title={`${count(preview.wrongOnPurpose.length, 'password')} ${preview.wrongOnPurpose.length === 1 ? 'stays' : 'stay'} in the file, said to be wrong on purpose`}>
                  <p className="text-muted mb-2">If one of them is a real password, do not bring the file in: ask your agent to make it a secret setting.</p>
                  <Long items={preview.wrongOnPurpose}>{(w, i) => <li key={i} className="flex flex-wrap gap-x-2"><span className="min-w-0 flex-1 basis-60 break-words">{w.at}</span><code className="text-[13px] break-all">{w.text}</code></li>}</Long>
                </Opens>
              )}
              {preview.notes.length > 0 && (
                <Opens title={`${count(preview.notes.length, 'note')} of the agent`}>
                  <Long items={preview.notes}>{(n, i) => <li key={i} className="min-w-0"><span className="text-muted break-words">{n.at}: </span><span className="break-words">{n.note}</span>{n.src.length > 0 && <span className="text-subtle font-mono text-xs break-all"> {n.src.join(', ')}</span>}</li>}</Long>
                </Opens>
              )}
              {preview.gone.length > 0 && (
                <Opens title={`${count(preview.gone.length, 'test')} ${preview.gone.length === 1 ? 'is' : 'are'} no longer in your code`}>
                  <p className="text-muted mb-2">{preview.gone.length === 1 ? 'It stays' : 'They stay'} here as {preview.gone.length === 1 ? 'it is' : 'they are'}. Delete {preview.gone.length === 1 ? 'it' : 'them'} on the Tests page when you do not need {preview.gone.length === 1 ? 'it' : 'them'} any more.</p>
                  <ul className="list-disc pl-5">{preview.gone.map(g => <li key={g.id}><Link to={`/tests/${g.id}`} className="text-brand-700 hover:underline">{g.title}</Link></li>)}</ul>
                </Opens>
              )}
              {edited.length > 0 && (
                <div className="rounded-lg border border-warning-border bg-warning-bg px-3.5 py-3 space-y-2">
                  <p className="font-medium text-warning-fg">{edited.length === 1 ? 'One test was changed here by hand, and in your code too' : `${edited.length} tests were changed here by hand, and in your code too`}</p>
                  <p className="text-ink">Keeping yours means your code’s change is not taken. Replacing means what you changed here is gone.</p>
                  {whose(edited)}
                </div>
              )}

              {kept.length > 0 && (
                <Opens title={`${count(kept.length, 'test')} ${kept.length === 1 ? 'stays' : 'stay'} as you changed ${kept.length === 1 ? 'it' : 'them'} here`}>
                  <p className="text-muted mb-2">You kept {kept.length === 1 ? 'it' : 'them'} when you uploaded this version before. Replacing means what you changed here is gone.</p>
                  {whose(kept)}
                </Opens>
              )}

              <Opens title={`See the ${count(tests.length, 'test')}`}>
                <p className="mb-2 text-muted">{beside ? 'Your code stands under each step. It was read in this browser and is not uploaded.' : code ? 'The lines.json you chose is from another run of the checker. Choose the one beside this file.' : 'Choose lines.json too (it is beside this file) to see your code under each step. It is read in this browser and not uploaded.'}{!beside && <> <label className="text-brand-700 hover:underline cursor-pointer focus-within:underline">Choose lines.json<input type="file" accept=".json,application/json" className="sr-only" onChange={e => { const all = [...(e.target.files || [])]; e.target.value = ''; chooseLines(all); }} /></label></>}</p>
                <ul className="divide-y divide-line">
                  {tests.slice(0, 300).map(t => (
                    <li key={t.key} className="py-2 first:pt-0 last:pb-0">
                     <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button type="button" aria-expanded={open === t.key} onClick={() => setOpen(o => (o === t.key ? null : t.key))} className="min-w-0 flex-1 basis-60 break-words text-left hover:text-brand-700" title="Show its steps">{t.title}</button>
                      <span className="text-xs text-muted tabular-nums whitespace-nowrap">{count(t.steps, 'step')}, {count(t.checks, 'check')}</span>
                      {t.noChecks && <Badge tone="warning" title={NOTHING_CHECKED_WHY}>No checks</Badge>}
                      {again && !preview.otherCode && <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>}
                     </div>
                     {open === t.key && preview.said[t.key] && <SaidSteps steps={preview.said[t.key]} lines={beside} shared={preview.saidShared} />}
                    </li>
                  ))}
                  {tests.length > 300 && <li className="py-2 text-muted">And {tests.length - 300} more.</li>}
                </ul>
              </Opens>

              <div className="grid gap-3 sm:grid-cols-2 pt-1">
                <Field label="Put them into">
                  <Picker value={project} onChange={v => { setChosen(true); setProject(v); }} disabled={!!busy} label="Put them into" searchPlaceholder="Find a project" recentKey="project"
                    items={[{ value: NEW, label: 'A new project' }, ...projects.map(p => ({ value: p.id, label: p.name, group: 'Your projects' }))]} />
                </Field>
                {!params.get('project') && !chosen && again && <p className="text-muted self-end pb-1.5">These tests are in this project already: they are updated there.</p>}
                {project === NEW && <Field label="Name of the project"><Input value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="Web shop" /></Field>}
              </div>
              {(preview.otherCode || same) && project !== NEW && (
                <div className="rounded-lg border border-warning-border bg-warning-bg px-3.5 py-3 space-y-2" data-testid="other-code">
                  <p className="font-medium text-warning-fg">{same ? 'You say that it is the same code as before' : `${projects.find(p => p.id === project)?.name || 'This project'} has ${count(preview.otherCode!.tests, 'test')} ${preview.otherCode!.known ? 'from other code' : 'that may be from other code'}${preview.otherCode!.part ? ` in “${preview.otherCode!.part}”` : ''}`}</p>
                  <p className="text-ink">{same ? 'Tests with the same names are updated.' : 'These would take their place where the names are the same, so they cannot come in here. Choose another project above, or a new one.'}</p>
                  <label className="flex gap-2.5 items-start">
                    <input type="checkbox" checked={same} disabled={!!busy} onChange={e => { setSame(e.target.checked); if (file) read(file.text, project, e.target.checked); }} className="mt-0.5 rounded border-line-strong text-brand-600 focus:ring-brand-300" />
                    <span>It is the same code: its repository was moved or renamed. Update the tests.</span>
                  </label>
                </div>
              )}

              {preview.tests.some(t => t.data) && (
                <p className="text-muted" data-testid="per-row">{(() => { const d = preview.tests.filter(t => t.data); return <>{d.length === 1 ? `“${d[0].title}” runs` : `${d.length} tests run`} once for each row of the code's data ({d.length === 1 ? count(d[0].data!.rows, 'row') : count(d.reduce((n, t) => n + t.data!.rows, 0), 'row')} in all). The rows go into {d.length === 1 ? 'a dataset' : 'datasets'} of {d.length === 1 ? 'its' : 'their'} own, where you can change them or add more.</>; })()}</p>
              )}
              {preview.shared.length > 0 && (
                <label className="flex gap-2.5 items-start">
                  <input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} className="mt-0.5 rounded border-line-strong text-brand-600 focus:ring-brand-300" />
                  <span>Keep steps that several tests start with in one place: {preview.shared.slice(0, 3).map((s, i) => <span key={s.key}>{i ? ', ' : ''}“{s.title}” ({count(s.usedBy, 'test')})</span>)}{preview.shared.length > 3 ? ` and ${preview.shared.length - 3} more` : ''}. <span className="text-muted">Change them once, and every test that uses them follows.</span></span>
                </label>
              )}

              {asks.length > 0 && (
                <div className="space-y-2.5" data-testid="values">
                  <div>
                    <p className="font-medium">Values your tests use</p>
                    <p className="text-muted">Passwords are not in the file. They are kept encrypted, like one typed while recording; you can also enter them later.</p>
                    {preview.environment && asks.some(v => !v.secret) && <p className="text-muted break-words" data-testid="values-environment">The other values go into the environment “{preview.environment.name}”{preview.environment.existing ? '' : ', made for these tests'}. It is their default: change a value there, or run them in another environment.</p>}
                    {preview.sites.length > 0 && asks.some(v => v.secret) && <p className="text-muted break-words">These tests open {preview.sites.slice(0, 6).join(', ')}{preview.sites.length > 6 ? ` and ${preview.sites.length - 6} more` : ''}. Enter a password only when you know {preview.sites.length === 1 ? 'that site' : 'those sites'}.</p>}
                  </div>
                  {asks.map(v => (
                    <div key={v.name} className="grid gap-x-3 gap-y-1 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center">
                      <label htmlFor={`value-${v.name}`} className="min-w-0"><span className="font-mono text-[13px] break-all">{v.name}</span>{v.about && <span className="block text-xs text-muted break-words">{v.about}</span>}</label>
                      <Input id={`value-${v.name}`} type={v.secret ? 'password' : 'text'} autoComplete={v.secret ? 'new-password' : 'off'} value={values[v.name] ?? (v.secret ? '' : v.value ?? '')} onChange={e => setValues(x => ({ ...x, [v.name]: e.target.value }))}
                        placeholder={v.secret ? (v.stored ? 'Kept from before; type to replace it' : `Used by ${count(v.tests, 'test')}`) : v.name === 'BASE_URL' ? 'https://shop.example.com' : ''} maxLength={4000} />
                    </div>
                  ))}
                </div>
              )}
              {error && <Callout tone="danger">{error}</Callout>}
              {unseen && (
                <label className="flex gap-2.5 items-start rounded-lg border border-warning-border bg-warning-bg px-3.5 py-3">
                  <input type="checkbox" checked={anyway} onChange={e => setAnyway(e.target.checked)} className="mt-0.5 rounded border-line-strong text-brand-600 focus:ring-brand-300" />
                  <span>Bring them in all the same. I know that checks may be missing or weaker than in the code.</span>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button onClick={bring} disabled={!!busy || (!!preview.otherCode && project !== NEW) || (project === NEW && !name.trim()) || noAddress || (!!unseen && !anyway)}>
                  <FileCode2 className="w-4 h-4" aria-hidden /> {busy === 'bringing' ? 'Bringing them over…' : nothingNew ? 'Upload it all the same' : again ? (coming.length ? `Update ${count(coming.length, 'test')}` : 'Upload') : `Bring ${count(tests.length, 'test')} in`}
                </Button>
                <span className="text-muted">{preview.otherCode && project !== NEW ? 'This project has tests from other code.' : unseen && !anyway ? (unlooked ? 'Nothing has compared this file with your code.' : 'Not all of your code was compared with this file.') : noAddress ? 'Enter the address of your site first.' : project === NEW && !name.trim() ? 'Give the project a name first.' : nothingNew ? 'Nothing has changed since the last time.' : again && coming.length === 0 ? 'No test is updated: what you changed here stays.' : 'After this you can try them: the first run finds every element on your site.'}</span>
              </div>
            </Step>
          </div>
        )}
      </div>
    </Page>
  );
}
