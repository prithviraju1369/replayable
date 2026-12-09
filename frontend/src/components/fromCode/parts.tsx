// Pieces of the two "from code" pages: a text to copy for the person's agent, and the list
// of what did not come over.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Check, ChevronRight, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button, cx } from '../../ui';
import { stepSentence } from '../../lib/stepWords.js';
import { notShown } from '../../lib/codeLines.js';
import type { CodeAccount, CodeLost, CodeNotConverted, CodeSaidStep } from '../../types';

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function CopyButton({ text, label = 'Copy', done = 'Copied', variant = 'secondary', size }: { text: string | (() => Promise<string>); label?: string; done?: string; variant?: 'primary' | 'secondary'; size?: 'sm' | 'md' }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  async function copy() {
    setBusy(true);
    try {
      await navigator.clipboard.writeText(typeof text === 'string' ? text : await text());
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err: any) { toast.error(err?.message && !/clipboard/i.test(err.message) ? err.message : 'It could not be copied. Select the text and copy it yourself.'); }
    finally { setBusy(false); }
  }
  const icon = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return <Button variant={variant} size={size} onClick={copy} disabled={busy}>{copied ? <Check className={icon} aria-hidden /> : <Copy className={icon} aria-hidden />} {copied ? done : label}</Button>;
}

/** A line of text to hand to an agent, with its button. */
export function Prompt({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-2 rounded-lg border border-line bg-raised/60 p-2 pl-3', className)}>
      <code className="min-w-0 flex-1 text-[13px] text-ink break-words">{children}</code>
      <CopyButton text={children} size="sm" />
    </div>
  );
}

/** Something to open when a person wants to see it: closed, it says only what it holds. */
export function Opens({ title, children, tone, open: first = false }: { title: ReactNode; children: ReactNode; tone?: 'warning'; open?: boolean }) {
  const [open, setOpen] = useState(first);
  return (
    <div className="rounded-lg border border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} className={cx('flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm font-medium rounded-lg hover:bg-raised focus-visible:ring-2 focus-visible:ring-brand-300', tone === 'warning' ? 'text-warning-fg' : 'text-ink')}>
        <ChevronRight className={cx('w-4 h-4 shrink-0 transition-transform', open && 'rotate-90')} aria-hidden /> <span className="min-w-0">{title}</span>
      </button>
      {open && <div className="border-t border-line px-3.5 py-3 text-sm">{children}</div>}
    </div>
  );
}

const sentence = (s: string) => `${s.trim().replace(/[.\s]+$/, '')}.`;
const place = (src: string[]) => (src.length ? <span className="text-subtle font-mono text-xs break-all"> {src.join(', ')}</span> : null);

/** A list that shows its first entries, and the rest when asked. */
export function Long<T>({ items, children, most = 50, className }: { items: T[]; children: (x: T, i: number) => ReactNode; most?: number; className?: string }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={className || 'space-y-2'}>{(all ? items : items.slice(0, most)).map((x, i) => children(x, i))}</ul>
      {!all && items.length > most && <button type="button" onClick={() => setAll(true)} className="mt-2 text-brand-700 hover:underline">Show all {items.length}</button>}
    </>
  );
}

/** What did not come over, with the reason: said by the agent, or found here. */
export function NotBrought({ list, lost = [] }: { list: CodeNotConverted[]; lost?: { title: string; lost: CodeLost[] }[] }) {
  const own = lost.flatMap(t => t.lost.map(l => ({ title: t.title, ...l })));
  return (
    <div className="space-y-2.5">
      {list.length > 0 && <Long items={list} className="space-y-2.5">{(n, i) => (
        <li key={i} className="min-w-0">
          <div className="text-ink break-words">{n.test ? <>“{n.test}”: </> : null}{n.what}</div>
          <div className="text-muted break-words">{sentence(n.why)}{place([`${n.file}${n.line ? `:${n.line}` : ''}`])}</div>
        </li>
      )}</Long>}
      {own.length > 0 && <Long items={own} className="space-y-2.5">{(l, i) => (
        <li key={i} className="min-w-0">
          <div className="text-ink break-words">“{l.title}”: {l.what}</div>
          <div className="text-muted break-words">{sentence(l.why)}{place(l.src)}</div>
        </li>
      )}</Long>}
    </div>
  );
}

/** Steps as a person reads them, each with the line of the code it stands for (`lines`: their text, when it is here). */
export function SaidSteps({ steps, lines = null, shared = {} }: { steps: CodeSaidStep[]; lines?: Record<string, string> | null; shared?: Record<string, CodeSaidStep[]> }) {
  return (
    <ol className="mt-1.5 space-y-1 text-[13px]">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-2 min-w-0">
          <span className="w-6 shrink-0 text-right text-subtle tabular-nums">{i + 1}</span>
          <div className="min-w-0 flex-1 break-words">
            {s.action_type === 'run-test' ? 'Steps that several tests start with' : stepSentence(s as any)}{s.code?.guard ? ' (nothing after it runs when it fails)' : ''}{place(s.code?.src || [])}
            {lines && (s.code?.src || []).filter(x => typeof lines[x] === 'string').map(x => <code key={x} className="block text-xs text-muted break-all whitespace-pre-wrap">{lines[x].slice(0, 240)}</code>)}
            {s.shared && shared[s.shared] && <SaidSteps steps={shared[s.shared]} lines={lines} />}
          </div>
        </li>
      ))}
    </ol>
  );
}

// Why nothing can be said about the file being whole, or null when it was looked at.
export function notLookedAt(account: CodeAccount | null): string | null {
  const how = <T extends string>(t: T) => t;
  if (!account) return how('The checker was not run on this file, so nobody has compared it with your code: tests or checks may be missing, and others weaker.');
  if (account.old) return how('This file was checked with an older kit, which could not see all of your code’s tests and checks. Download the kit again and let your agent run the new checker.');
  if (!account.current) return how('The file was changed after the checker looked at it, or the count in it does not fit it.');
  return null;
}

// What the checker found in the code but could not tie to a test, so could not compare with the
// file's checks; null when there is nothing of the kind. (Files checked before it said so have none.)
export function notTied(account: CodeAccount | null): string | null {
  const n = account?.untied || 0;
  if (!account || !n) return null;
  if (!(account.untiedAt || []).length) return 'The checker could not find how your code checks, so it compared none of the checks of this file with it.';
  return `The checker could not tie ${count(n, 'line')} of your code to a test, so it could not compare ${n === 1 ? 'it' : 'them'} with the checks of this file.`;
}

/** So much of the code is left out that the rest is no picture of it. */
export const muchLeftOut = (account: CodeAccount | null) => !!account && ((account.leftOut > 0 && account.leftOut > account.tests * 0.1) || (account.leftOutLines > 2 && account.leftOutLines > account.assertions * 0.1));

/** Is everything of the code accounted for, and as strict? From what the checker found. */
export function AccountLine({ account, checks }: { account: CodeAccount | null; checks?: number }) {
  const why = notLookedAt(account);
  if (why || !account) return <p className="text-warning-fg">{why} Ask your agent to run <code className="text-[13px]">node replayable-migration/check.mjs</code>.</p>;
  const missing = account.missingTests + account.missingAssertions + account.missingOthers + account.missingActions + account.missingValues + account.unknownLines;
  const much = muchLeftOut(account), many = account.differs.length > 3;
  const few = checks != null && account.checked > 4 && checks < account.checked * 0.6;
  return (
    <div className="space-y-1.5">
      <p className={missing || account.looser ? 'text-ink' : 'text-muted'}>Your code holds {count(account.tests, 'test')} and {count(account.assertions, 'assertion')}, as far as the checker can read it: {account.checked} {account.checked === 1 ? 'is' : 'are'} checked here{account.leftOutLines ? `, ${account.leftOutLines} ${account.leftOutLines === 1 ? 'is' : 'are'} left out with a reason` : ''}{account.leftOut ? ` (${count(account.leftOut, 'whole test')} among them)` : ''}.</p>
      {missing > 0 && (
        <div className="text-warning-fg space-y-1">
          <p>{count(missing, 'line')} of your code {missing === 1 ? 'is' : 'are'} neither in the file nor on the list of what was left out.</p>
          <ul className="list-disc pl-5 text-xs font-mono">{account.missing.slice(0, 8).map(m => <li key={m} className="break-all">{m}</li>)}</ul>
          {notShown(missing, account.missing.length) > 0 && <p className="text-xs">And {notShown(missing, account.missing.length)} more.</p>}
        </div>
      )}
      {notTied(account) && (
        <div className="text-warning-fg space-y-1">
          <p>{notTied(account)} Your agent was asked to check {account.untied === 1 && (account.untiedAt || []).length ? 'it' : 'them'} by hand.</p>
          {(account.untiedAt || []).length > 0 && <ul className="list-disc pl-5 text-xs font-mono">{account.untiedAt.slice(0, 8).map(m => <li key={m} className="break-all">{m}</li>)}</ul>}
          {notShown(account.untied, (account.untiedAt || []).length) > 0 && <p className="text-xs">And {notShown(account.untied, (account.untiedAt || []).length)} more.</p>}
        </div>
      )}
      {much && <p className="text-warning-fg">A good part of your code is left out{account.leftOut ? `: ${account.leftOut} of ${count(account.tests, 'test')}` : `: ${account.leftOutLines} of ${count(account.assertions, 'assertion')}`}. Read the reasons below before you bring the rest in.</p>}
      {few && <p className="text-warning-fg">{checks} checks for {account.checked} assertions: that is few. Look at the steps below before you bring them in.</p>}
      {account.looser > 0 && <p className="text-warning-fg">{count(account.looser, 'step')} {account.looser === 1 ? 'differs' : 'differ'} from your code without a reason.</p>}
      {account.differs.length > 0 && (
        <Opens tone={account.looser || many ? 'warning' : undefined} open={many} title={`${count(account.differs.length, 'step')} ${account.differs.length === 1 ? 'differs' : 'differ'} from your code${account.looser ? '' : ', with the agent’s reason'}`}>
          <Long items={account.differs}>{(d, i) => <li key={i} className="min-w-0"><span className="break-words">{sentence(d.how.charAt(0).toUpperCase() + d.how.slice(1))}</span>{place([d.at])}{d.note ? <span className="block text-muted break-words">{sentence(d.note)}</span> : <span className="block text-warning-fg">No reason given.</span>}</li>}</Long>
        </Opens>
      )}
      {account.otherTests > 0 && <p className="text-muted">Other folders of your repository hold {count(account.otherTests, 'more test')} in {count(account.otherFiles, 'file')}. This file is not about them.</p>}
    </div>
  );
}
