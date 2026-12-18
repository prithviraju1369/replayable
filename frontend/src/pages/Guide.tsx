// /guide: how to use Replayable. One page to read before the first recording and to come
// back to. First the direction: the order of things, the parts (recorder, this web app,
// desktop app, command line, Ask Replayable, AI assistants) and what can be tested. Then
// everything a test can do: what the recorder records by itself, each check of its
// "+ Add check" menu, the steps added on the test's page, other data, running and reading.
// Last the tools it works with and where each thing is set up. The lists themselves are
// lib/featureGuide.ts (held to the product's own labels and pages by a test).
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { FEATURE_GUIDE, FIRST_TESTS, FIRST_TESTS_NEXT, QA_WORDS, HOW_IT_WORKS, WHAT_IS_FREE, GUIDE_PARTS, CAN_TEST, NOT_FOR, WORKS_WITH, SET_UP, WHO_MAY } from '../lib/featureGuide';
import type { GuideItem } from '../lib/featureGuide';
import { DESKTOP_DOWNLOAD_URL, EXTENSION_INSTALL_URL } from '../lib/links';
import { PageHeader, Card, Callout, usePageTitle } from '../ui';

const CHIP = 'rounded-full border border-line px-3 py-1 text-muted hover:text-brand-700 hover:border-brand-300';

const LINK = 'text-brand-600 hover:underline';
const TH = 'py-2 pr-3 font-medium';
// A link of the guide: a page of the dashboard, the desktop app's download or the recorder's store page.
function GuideLink({ to, label, className = '' }: { to: string; label: string; className?: string }) {
  if (to === 'download' || to === 'extension') return <a href={to === 'download' ? DESKTOP_DOWNLOAD_URL : EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer" className={`${LINK} ${className}`}>{label}</a>;
  // A part of this page: a plain link, so the browser scrolls there.
  if (to.startsWith('/guide#')) return <a href={to.slice(6)} className={`${LINK} ${className}`}>{label}</a>;
  return <Link to={to} className={`${LINK} ${className}`}>{label}</Link>;
}
const TOP = [['how', 'How it works'], ['parts', 'The parts'], ['first-tests', 'Your first five tests'], ['can-test', 'What you can test'], ['everything', 'Everything a test can do'], ['tools', 'Works with your other tools'], ['set-up', 'Where things are set up'], ['words', 'Words a tester may know']];

function Rows({ items, id }: { items: GuideItem[]; id: string }) {
  return (
    <Card className="mt-3 overflow-x-auto">
      <table className="w-full text-sm" data-testid={`guide-${id}`}>
        <thead>
          <tr className="text-left text-xs text-subtle border-b border-line">
            <th scope="col" className="py-2 pl-4 pr-3 font-medium w-48">What</th>
            <th scope="col" className="py-2 pr-3 font-medium">What it does</th>
            <th scope="col" className="py-2 pr-4 font-medium w-[38%]">How</th>
          </tr>
        </thead>
        <tbody>
          {items.map(i => (
            <tr key={i.name} className="align-top border-b border-line last:border-b-0">
              <th scope="row" className="py-3 pl-4 pr-3 text-left font-semibold text-ink">{i.name}</th>
              <td className="py-3 pr-3 text-muted">
                {i.does}
                {i.example && <div className="mt-1.5 text-xs text-subtle">In a test it reads: <span className="text-ink">{i.example}</span></div>}
                {i.more && <div className="mt-1.5 text-xs text-subtle">{i.more}</div>}
              </td>
              <td className="py-3 pr-4 text-muted">
                {i.how.length === 1 ? i.how[0] : <ol className="list-decimal pl-4 space-y-1">{i.how.map((h, k) => <li key={k}>{h}</li>)}</ol>}
                {i.link && <GuideLink to={i.link.to} label={i.link.label} className="mt-1.5 block w-fit" />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function Guide() {
  usePageTitle('How to use Replayable');
  // The search (Ctrl or ⌘ K) and links from other pages open one part of this page: /guide#words.
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: 'start' }); }, [hash]);
  return (
    <div className="max-w-5xl">
      <PageHeader title="How to use Replayable" meta="What each part is for, what a test can check, and where everything is set up." />
      <nav aria-label="On this page" className="md:sticky md:-top-8 z-10 py-2 bg-card flex flex-wrap gap-2 text-sm" data-testid="guide-top">
        {TOP.map(([id, label]) => <a key={id} href={`#${id}`} className={CHIP}>{label}</a>)}
      </nav>

      <section id="how" className="mt-8 scroll-mt-28" aria-labelledby="how-title" data-testid="guide-how">
        <h2 id="how-title" className="text-lg font-semibold text-ink">How it works</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">You record a test once by using your site. After that it runs by itself, as often as you like. In this order:</p>
        <Card className="mt-3">
          <ol className="divide-y divide-line">
            {HOW_IT_WORKS.map((h, n) => (
              <li key={h.title} className="flex gap-3 px-4 py-3">
                <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-brand-50 text-brand-700 text-xs font-semibold ring-1 ring-brand-100">{n + 1}</span>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-ink">{h.title} <span className="ml-1 text-xs font-normal text-subtle">{h.where}</span></h3>
                  <p className="mt-0.5 text-sm text-muted">{h.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
        <p className="mt-3 text-sm text-muted">New here? <Link to="/welcome?step=record" className={LINK}>Record your first test now</Link>. You need the <GuideLink to="extension" label="Replayable Recorder" /> in Chrome.</p>
        <p className="mt-2 text-sm text-muted max-w-3xl" data-testid="guide-free">{WHAT_IS_FREE}</p>
      </section>

      <section id="parts" className="mt-10 scroll-mt-28" aria-labelledby="parts-title" data-testid="guide-parts">
        <h2 id="parts-title" className="text-lg font-semibold text-ink">The parts of Replayable, and what each is for</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">To start, install one thing: the recorder in Chrome. This web app needs no installing. Add the desktop app when you run tests often. The other three are there when you want what they do.</p>
        <ul className="mt-3 grid gap-3 md:grid-cols-2">
          {GUIDE_PARTS.map(part => (
            <li key={part.id} id={`part-${part.id}`} className="rounded-xl border border-line bg-card shadow-sm p-4 scroll-mt-28 flex flex-col">
              <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-semibold text-ink"><span>{part.name}</span><span className="text-xs font-normal text-muted">{part.when}</span></h3>
              <p className="mt-0.5 text-sm text-ink">{part.forWhat}</p>
              <ul className="mt-2 space-y-1 text-sm text-muted list-disc pl-4">{part.does.map((d, k) => <li key={k}>{d}</li>)}</ul>
              <div className="mt-2.5 text-xs font-medium text-subtle">How to get it</div>
              <p className="mt-0.5 text-sm text-muted">{part.get}</p>
              {part.link && <GuideLink to={part.link.to} label={part.link.label} className="mt-2 block w-fit text-sm" />}
            </li>
          ))}
        </ul>
      </section>

      <section id="first-tests" className="mt-8 scroll-mt-28" aria-labelledby="first-tests-title" data-testid="guide-first-tests">
        <h2 id="first-tests-title" className="text-lg font-semibold text-ink">Your first five tests</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">Nearly every site needs these five. Each takes a few minutes: use your site as a customer would, add one check, press Stop.</p>
        <ol className="mt-3 grid gap-3 md:grid-cols-2">
          {FIRST_TESTS.map((t, n) => (
            <li key={t.id} id={`first-${t.id}`} className="rounded-xl border border-line bg-card shadow-sm p-4 scroll-mt-28">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><span className="grid place-items-center w-6 h-6 shrink-0 rounded-full bg-brand-50 text-brand-700 text-xs ring-1 ring-brand-100">{n + 1}</span>{t.title}</h3>
              <div className="mt-2.5 text-xs font-medium text-subtle">Record</div>
              <ul className="mt-1 space-y-1 text-sm text-muted list-disc pl-4">{t.record.map((r, k) => <li key={k}>{r}</li>)}</ul>
              <div className="mt-2.5 text-xs font-medium text-subtle">Check</div>
              <ul className="mt-1 space-y-1 text-sm text-muted list-disc pl-4">{t.check.map((r, k) => <li key={k}>{r}</li>)}</ul>
              {t.tip && <p className="mt-2.5 text-xs text-subtle">{t.tip}</p>}
            </li>
          ))}
          <li className="rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted flex flex-col justify-center gap-2">
            <span className="font-semibold text-ink">Then run them</span>
            <span>{FIRST_TESTS_NEXT}</span>
            <span><Link to="/welcome?step=record" className="text-brand-600 hover:underline">Record a test now</Link> · <Link to="/batches" className="text-brand-600 hover:underline">Batches</Link></span>
          </li>
        </ol>
      </section>

      <section id="can-test" className="mt-10 scroll-mt-28" aria-labelledby="can-test-title" data-testid="guide-can-test">
        <h2 id="can-test-title" className="text-lg font-semibold text-ink">What you can test</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">Find what you want to be sure of; the right column says what to use. “How” opens the part of this page that explains it.</p>
        <Card className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-subtle border-b border-line">
                <th scope="col" className={`${TH} pl-4 w-[36%]`}>You want to be sure that…</th>
                <th scope="col" className={TH}>Use</th>
                <th scope="col" className={`${TH} pr-4 w-14`}><span className="sr-only">How</span></th>
              </tr>
            </thead>
            <tbody>
              {CAN_TEST.map(c => (
                <tr key={c.want} className="align-top border-b border-line last:border-b-0">
                  <th scope="row" className="py-2.5 pl-4 pr-3 text-left font-semibold text-ink">{c.want}</th>
                  <td className="py-2.5 pr-3 text-muted">{c.use}</td>
                  <td className="py-2.5 pr-4"><GuideLink to={c.to} label="How" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Callout tone="info" title="What it is not for" className="mt-3">{NOT_FOR}</Callout>
      </section>

      <h2 id="everything" className="mt-10 text-lg font-semibold text-ink scroll-mt-28">Everything a test can do</h2>
      <p className="mt-2 text-sm text-muted max-w-3xl">Each table is one place in the product. Look things up here when you need them; nobody reads it top to bottom.</p>
      <nav aria-label="Everything a test can do" className="mt-3 flex flex-wrap gap-2 text-sm">
        {FEATURE_GUIDE.map(s => <a key={s.id} href={`#${s.id}`} className={CHIP}>{s.title}</a>)}
        <a href="#advanced-steps" className={CHIP}>Advanced steps</a>
      </nav>
      {FEATURE_GUIDE.map(s => {
        const plain = s.items.filter(i => !i.advanced);
        const advanced = s.items.filter(i => i.advanced);
        return (
          <section key={s.id} id={s.id} className="mt-8 scroll-mt-28" aria-labelledby={`${s.id}-title`}>
            <h3 id={`${s.id}-title`} className="text-base font-semibold text-ink">{s.title}</h3>
            <div className="mt-0.5 text-xs text-subtle">Where: {s.where}</div>
            <p className="mt-2 text-sm text-muted max-w-3xl">{s.intro}</p>
            <Rows items={plain} id={s.id} />
            {advanced.length > 0 && (
              <div id="advanced-steps" className="mt-6 scroll-mt-28" data-testid="guide-advanced-steps">
                <h4 className="text-sm font-semibold text-ink">Advanced steps</h4>
                <p className="mt-1 text-sm text-muted max-w-3xl">For a developer or a technical tester: steps that talk to a server, a database or a mailbox, or change the browser itself. A test of what a customer sees rarely needs them.</p>
                <Rows items={advanced} id={`${s.id}-advanced`} />
              </div>
            )}
          </section>
        );
      })}

      <section id="tools" className="mt-10 scroll-mt-28" aria-labelledby="tools-title" data-testid="guide-tools">
        <h2 id="tools-title" className="text-lg font-semibold text-ink">Works with your other tools</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">None of these is needed to record and run tests. Each is set up once, in the place named, and then used where the last column says.</p>
        <Card className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-subtle border-b border-line">
                <th scope="col" className={`${TH} pl-4 w-[34%]`}>Tool, and what you get</th>
                <th scope="col" className={`${TH} w-[33%]`}>Where it is set up, and who may</th>
                <th scope="col" className={`${TH} pr-4`}>Where you use it</th>
              </tr>
            </thead>
            <tbody>
              {WORKS_WITH.map(w => (
                <tr key={w.name} className="align-top border-b border-line last:border-b-0">
                  <th scope="row" className="py-3 pl-4 pr-3 text-left font-normal">
                    <span className="font-semibold text-ink">{w.name}</span>
                    <span className="mt-1 block text-muted">{w.gives}</span>
                  </th>
                  <td className="py-3 pr-3 text-muted">
                    {w.setUp}
                    <span className="mt-1 block text-ink">{w.who}</span>
                    {w.to && <GuideLink to={w.to} label={w.to.startsWith('/settings') ? 'Open it in Settings' : w.to === '/projects' ? 'Open Projects' : 'Open it'} className="mt-1 block w-fit" />}
                  </td>
                  <td className="py-3 pr-4 text-muted">{w.use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section id="set-up" className="mt-10 scroll-mt-28" aria-labelledby="set-up-title" data-testid="guide-set-up">
        <h2 id="set-up-title" className="text-lg font-semibold text-ink">Where things are set up</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">Everything that can be set, by how much it covers: one test, one project, all your tests, the places tests run, the whole workspace.</p>
        <p className="mt-2 text-sm text-muted max-w-3xl" data-testid="guide-who-may">{WHO_MAY}</p>
        {SET_UP.map(g => (
          <div key={g.id} id={`set-up-${g.id}`} className="mt-5 scroll-mt-28">
            <h3 className="text-base font-semibold text-ink">{g.title}</h3>
            <p className="mt-0.5 text-sm text-muted">{g.intro}</p>
            <Card className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="sr-only"><tr><th scope="col">What</th><th scope="col">Where</th></tr></thead>
                <tbody>
                  {g.rows.map(r => (
                    <tr key={r.what} className="align-top border-b border-line last:border-b-0">
                      <th scope="row" className="py-2.5 pl-4 pr-3 text-left font-medium text-ink w-[52%]">{r.what}</th>
                      <td className="py-2.5 pr-4 text-muted">
                        {r.to ? <GuideLink to={r.to} label={r.where} /> : r.where}
                        {r.who && <span className="ml-1.5 text-ink">{r.who}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        ))}
      </section>

      <section id="words" className="mt-10 scroll-mt-28" aria-labelledby="words-title" data-testid="guide-words">
        <h2 id="words-title" className="text-lg font-semibold text-ink">Words a tester may know</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">Replayable uses everyday words. If you know testing from other tools, this is what your word is called here and where to find it. The search (Ctrl K or ⌘ K) finds these words too.</p>
        <Card className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-subtle border-b border-line">
                <th scope="col" className="py-2 pl-4 pr-3 font-medium w-56">The word you know</th>
                <th scope="col" className="py-2 pr-3 font-medium">Here it is called</th>
                <th scope="col" className="py-2 pr-4 font-medium w-[42%]">Where</th>
              </tr>
            </thead>
            <tbody>
              {QA_WORDS.map(w => (
                <tr key={w.term} className="align-top border-b border-line last:border-b-0">
                  <th scope="row" className="py-2.5 pl-4 pr-3 text-left font-medium text-muted">{w.term}</th>
                  <td className="py-2.5 pr-3 font-semibold text-ink">{w.here}</td>
                  <td className="py-2.5 pr-4 text-muted">{w.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
