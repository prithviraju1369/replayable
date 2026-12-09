// /guide: everything a person can do with a test, and how. One page to read before the
// first recording and to come back to: what the recorder records by itself, each check of
// its "+ Add check" menu, the steps added on the test's page, other data, running and
// reading. The list itself is lib/featureGuide.ts (held to the product's own labels by a test).
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { FEATURE_GUIDE, FIRST_TESTS, FIRST_TESTS_NEXT, QA_WORDS } from '../lib/featureGuide';
import type { GuideItem } from '../lib/featureGuide';
import { DESKTOP_DOWNLOAD_URL, EXTENSION_INSTALL_URL } from '../lib/links';
import { PageHeader, Card, Callout, usePageTitle } from '../ui';

const CHIP = 'rounded-full border border-line px-3 py-1 text-muted hover:text-brand-700 hover:border-brand-300';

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
                {i.link && (i.link.to === 'download'
                  ? <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer" className="mt-1.5 block w-fit text-brand-600 hover:underline">{i.link.label}</a>
                  : <Link to={i.link.to} className="mt-1.5 block w-fit text-brand-600 hover:underline">{i.link.label}</Link>)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function Guide() {
  usePageTitle('What you can test');
  // The search (Ctrl or ⌘ K) and links from other pages open one part of this page: /guide#words.
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: 'start' }); }, [hash]);
  return (
    <div className="max-w-5xl">
      <PageHeader title="What you can test, and how" meta="Start with the five tests below. The tables after them list everything a test can do." />
      <Callout tone="info" title="The short version">
        Record by using your site: every click and everything you type becomes a step. To say what must be true, press <b>+ Add check</b> on the recorder’s toolbar, choose <b>Something on the page</b> and click it; a small card offers the checks that fit. Anything without a page to click on (a wait, an email) is added on the test’s page with <b>Add step</b>. You need the <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="underline">Replayable Recorder</a> in Chrome: press <b>Add to Chrome</b> on that page.
      </Callout>

      <section id="first-tests" className="mt-8 scroll-mt-20" aria-labelledby="first-tests-title" data-testid="guide-first-tests">
        <h2 id="first-tests-title" className="text-lg font-semibold text-ink">Your first five tests</h2>
        <p className="mt-2 text-sm text-muted max-w-3xl">Nearly every site needs these five. Each takes a few minutes: use your site as a customer would, add one check, press Stop.</p>
        <ol className="mt-3 grid gap-3 md:grid-cols-2">
          {FIRST_TESTS.map((t, n) => (
            <li key={t.id} id={`first-${t.id}`} className="rounded-xl border border-line bg-card shadow-sm p-4 scroll-mt-20">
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

      <h2 className="mt-10 text-base font-semibold text-ink">Everything a test can do</h2>
      <nav aria-label="On this page" className="mt-3 flex flex-wrap gap-2 text-sm">
        {FEATURE_GUIDE.map(s => <a key={s.id} href={`#${s.id}`} className={CHIP}>{s.title}</a>)}
        <a href="#advanced-steps" className={CHIP}>Advanced steps</a>
        <a href="#words" className={CHIP}>Words a tester may know</a>
      </nav>
      {FEATURE_GUIDE.map(s => {
        const plain = s.items.filter(i => !i.advanced);
        const advanced = s.items.filter(i => i.advanced);
        return (
          <section key={s.id} id={s.id} className="mt-8 scroll-mt-20" aria-labelledby={`${s.id}-title`}>
            <h2 id={`${s.id}-title`} className="text-lg font-semibold text-ink">{s.title}</h2>
            <div className="mt-0.5 text-xs text-subtle">Where: {s.where}</div>
            <p className="mt-2 text-sm text-muted max-w-3xl">{s.intro}</p>
            <Rows items={plain} id={s.id} />
            {advanced.length > 0 && (
              <div id="advanced-steps" className="mt-6 scroll-mt-20" data-testid="guide-advanced-steps">
                <h3 className="text-base font-semibold text-ink">Advanced steps</h3>
                <p className="mt-1 text-sm text-muted max-w-3xl">For a developer or a technical tester: steps that talk to a server, a database or a mailbox, or change the browser itself. A test of what a customer sees rarely needs them.</p>
                <Rows items={advanced} id={`${s.id}-advanced`} />
              </div>
            )}
          </section>
        );
      })}

      <section id="words" className="mt-10 scroll-mt-20" aria-labelledby="words-title" data-testid="guide-words">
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
