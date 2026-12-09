// "Wait for an email" (`email`) on the test page: which mailbox is read, which email the
// step waits for, what it should say and what to remember from it (a code, a link). The
// value is JSON (runner emailCheck.js).
import { useRef, useState } from 'react';
import { patternForSelection, keptFrom } from '../lib/emailExample';
import { Plus, X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import { COMPARE_CHOICES } from '../lib/compareChoices';
import { SaveStep } from './SaveStep';

interface EmailCheck { kind: 'subject' | 'from' | 'body'; op: string; value?: string }
interface EmailRemember { name: string; from: 'body' | 'subject' | 'link'; pattern?: string; contains?: string; says?: string }
interface EmailSpec { mailbox?: string; to?: string; from?: string; subject?: string; withinSeconds?: number; checks?: EmailCheck[]; remember?: EmailRemember[] }
const NO_VALUE = new Set(['empty', 'notEmpty']);
const NAME = /^[A-Z][A-Z0-9_]*$/;
const normalizeName = (raw: string) => raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+/, '');
// An address typed in full, with a password in it: it belongs in an environment, as a secret.
const holdsPassword = (text: string) => /^imaps?:\/\/[^/\s]*:[^\s]+@/i.test(text.trim());
const PARTS: { value: EmailCheck['kind']; label: string }[] = [{ value: 'subject', label: 'Its subject' }, { value: 'body', label: 'Its text' }, { value: 'from', label: 'Its sender' }];
// What people keep from an email, ready-made: the pattern is the part of the text that is the value.
const KEEP: { key: string; label: string; make: () => EmailRemember }[] = [
  { key: 'code', label: 'A code', make: () => ({ name: 'CODE', from: 'body', pattern: '\\b\\d{4,8}\\b' }) },
  { key: 'link', label: 'A link', make: () => ({ name: 'LINK', from: 'link', contains: '' }) },
  { key: 'text', label: 'Part of its text', make: () => ({ name: '', from: 'body', pattern: '' }) },
];

export function EmailEditor({ value, onSave, variables = [] }: { value: string | null; onSave: (value: string) => void; variables?: string[] }) {
  const parsed: EmailSpec = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [mailbox, setMailbox] = useState(parsed.mailbox || '{{MAILBOX}}');
  const [to, setTo] = useState(parsed.to ?? '{{UNIQUE_EMAIL}}');
  const [from, setFrom] = useState(parsed.from || '');
  const [subject, setSubject] = useState(parsed.subject || '');
  const [within, setWithin] = useState(String(parsed.withinSeconds || 60));
  const [checks, setChecks] = useState<EmailCheck[]>(Array.isArray(parsed.checks) ? parsed.checks : []);
  const [remember, setRemember] = useState<EmailRemember[]>(Array.isArray(parsed.remember) ? parsed.remember : []);
  const [dirty, setDirty] = useState(false);
  // "Show it by example": one of the emails, pasted. Never saved: only what is made from it.
  const [showExample, setShowExample] = useState(false);
  const [example, setExample] = useState('');
  const [exampleNote, setExampleNote] = useState('');
  const exampleField = useRef<HTMLTextAreaElement>(null);
  const touch = () => setDirty(true);
  const fromExample = (what: 'code' | 'link') => {
    const el = exampleField.current;
    if (!el || el.selectionEnd <= el.selectionStart) { setExampleNote('Select the part first: drag over it in the pasted email.'); return; }
    const picked = example.slice(el.selectionStart, el.selectionEnd).trim();
    if (what === 'link') {
      const isAddress = /^https?:\/\//i.test(picked);
      const keep: EmailRemember = isAddress ? { name: 'LINK', from: 'link', contains: (() => { try { return new URL(picked).pathname.split('/').slice(0, 2).join('/') || picked; } catch { return picked; } })() } : { name: 'LINK', from: 'link', says: picked.replace(/\s+/g, ' ').slice(0, 80) };
      setRemember(rs => [...rs.filter(r => r.from !== 'link'), keep]);
      setExampleNote(isAddress ? `The test will keep the first link with “${keep.contains}” in its address.` : `The test will keep the link that says “${keep.says}”.`);
      touch();
      return;
    }
    const pattern = patternForSelection(example, el.selectionStart, el.selectionEnd);
    if (!pattern) { setExampleNote('Select the code alone: one word, without the words around it.'); return; }
    setRemember(rs => { const at = rs.findIndex(r => r.from === 'body'); const keep: EmailRemember = { name: at >= 0 ? rs[at].name || 'CODE' : 'CODE', from: 'body', pattern }; return at >= 0 ? rs.map((r, k) => (k === at ? keep : r)) : [...rs, keep]; });
    setExampleNote(`From this email the test would keep “${keptFrom(example, pattern) ?? picked}”. From the next one, whatever stands in that place.`);
    touch();
  };
  const setCheck = (i: number, patch: Partial<EmailCheck>) => { setChecks(cs => cs.map((c, k) => (k === i ? { ...c, ...patch } : c))); touch(); };
  const setKeep = (i: number, patch: Partial<EmailRemember>) => { setRemember(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); touch(); };

  const names = remember.map(r => r.name);
  const seconds = Number(within);
  const problems = [
    !mailbox.trim() ? 'Name the variable that holds the mailbox\'s address.' : null,
    !(Number.isFinite(seconds) && seconds >= 1 && seconds <= 300) ? 'The wait is between 1 and 300 seconds.' : null,
    checks.some(c => !NO_VALUE.has(c.op) && String(c.value ?? '').trim() === '') ? 'A rule is not complete.' : null,
    remember.some(r => !NAME.test(r.name)) ? 'A remembered value needs a name (capital letters, digits, underscores).' : null,
    remember.some(r => r.from !== 'link' && !String(r.pattern ?? '').trim()) ? 'Say which part of the text to remember: a pattern, such as \\d{6} for a code of six digits.' : null,
    new Set(names).size !== names.length ? 'Two remembered values have the same name.' : null,
  ].filter(Boolean) as string[];
  const save = () => {
    onSave(JSON.stringify({ ...parsed, mailbox: mailbox.trim(), to: to.trim(), from: from.trim(), subject: subject.trim(), withinSeconds: Math.round(seconds), checks, remember }));
    setDirty(false);
  };
  const label = 'block text-xs font-medium text-muted mb-1';

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-3" data-testid="email-editor">
      <div>
        <label className={label}>The mailbox <span className="font-normal text-subtle">(MAILBOX: where it is and its password, kept under Environments)</span></label>
        <Input value={mailbox} onChange={e => { setMailbox(e.target.value); touch(); }} placeholder="{{MAILBOX}}" aria-label="The variable that holds the mailbox's address" className="w-full text-xs font-mono" />
        {holdsPassword(mailbox)
          ? <p className="mt-1 text-danger-fg">This address has a password in it, and a step is read by everyone who can open the test. Put the address in an environment as a secret variable (for example MAILBOX) and write {'{{MAILBOX}}'} here.</p>
          : <p className="mt-1 text-subtle">The name of an environment's secret variable that holds the address of a mailbox of yours: <span className="font-mono">imaps://user:password@imap.example.com</span>. For Gmail: <span className="font-mono">imaps://you@gmail.com:app-password@imap.gmail.com</span>, with an app password, not the account's own. The mailbox is only read: nothing in it is marked, moved or removed. Use one made for tests: a run's page names the sender and subject of the email, and the subjects of other emails that arrived during the run.</p>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Sent to</label>
          <Input value={to} onChange={e => { setTo(e.target.value); touch(); }} placeholder="{{UNIQUE_EMAIL}}" aria-label="The address the email was sent to" className="w-full text-xs font-mono" />
          <p className="mt-1 text-subtle"><span className="font-mono">{'{{UNIQUE_EMAIL}}'}</span> is an address each run makes up for itself, so a run reads its own email and no other's. Set <span className="font-mono">UNIQUE_EMAIL_BASE</span> (the mailbox's own address, from which the new ones are made) in the environment to your mailbox's address (you@gmail.com gives you+k3x9@gmail.com), and type the same variable into the form the test fills.</p>
        </div>
        <div className="space-y-2">
          <div>
            <label className={label}>Subject contains <span className="font-normal text-subtle">(optional)</span></label>
            <Input value={subject} onChange={e => { setSubject(e.target.value); touch(); }} placeholder="Your code" aria-label="Words of the subject" className="w-full text-xs" />
          </div>
          <div>
            <label className={label}>Sender contains <span className="font-normal text-subtle">(optional)</span></label>
            <Input value={from} onChange={e => { setFrom(e.target.value); touch(); }} placeholder="no-reply@" aria-label="Words of the sender" className="w-full text-xs" />
          </div>
        </div>
      </div>
      <label className="flex flex-wrap items-center gap-1.5 text-muted">
        Wait up to
        <Input type="number" min={1} max={300} value={within} onChange={e => { setWithin(e.target.value); touch(); }} aria-label="Seconds to wait for the email" className="!w-20 text-xs" />
        seconds. <span className="text-subtle">Only an email that arrived since the run started counts.</span>
      </label>

      <div>
        <div className="flex items-center justify-between"><span className={label}>What it should say</span>
          <button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setChecks(c => [...c, { kind: 'body', op: 'contains', value: '' }]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> A rule</button>
        </div>
        {checks.length === 0 && <p className="text-subtle">No rule yet: the step passes when the email arrives.</p>}
        <ul className="space-y-1.5">
          {checks.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="email-rule">
              <Select value={c.kind} onChange={e => setCheck(i, { kind: e.target.value as EmailCheck['kind'] })} aria-label="Which part of the email" className="!w-auto text-xs">{PARTS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}</Select>
              <Select value={c.op} onChange={e => setCheck(i, { op: e.target.value })} aria-label="How it should compare" className="!w-auto text-xs">{COMPARE_CHOICES.map(o => <option key={o.op} value={o.op}>{o.label}</option>)}</Select>
              {!NO_VALUE.has(c.op) && <Input value={String(c.value ?? '')} onChange={e => setCheck(i, { value: e.target.value })} placeholder="Welcome" aria-label="What you expect" className="!w-48 text-xs" />}
              <IconButton size="sm" tone="danger" label="Remove this rule" onClick={() => { setChecks(cs => cs.filter((_, n) => n !== i)); touch(); }}><X /></IconButton>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <div className="flex items-center justify-between"><span className={label}>Remember from it</span>
          <span className="flex gap-3">
            {KEEP.map(k => <button key={k.key} type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1" onClick={() => { setRemember(r => [...r, k.make()]); touch(); }}><Plus className="w-3 h-3" aria-hidden /> {k.label}</button>)}
          </span>
        </div>
        {remember.length === 0 && <p className="text-subtle">Nothing. A remembered value is used by the steps after this one as <span className="font-mono">{'{{NAME}}'}</span>: a code typed into the page, a link the test goes to.</p>}
        <ul className="space-y-1.5">
          {remember.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="email-remember">
              <Input value={r.name} onChange={e => setKeep(i, { name: normalizeName(e.target.value) })} placeholder="CODE" aria-label="The name later steps use" className="!w-32 text-xs font-mono" />
              <span className="text-muted">is</span>
              <Select value={r.from} onChange={e => setKeep(i, { from: e.target.value as EmailRemember['from'] })} aria-label="Where the value is" className="!w-auto text-xs">
                <option value="body">the part of its text that fits</option>
                <option value="subject">the part of its subject that fits</option>
                <option value="link">the link that says</option>
              </Select>
              {r.from === 'link'
                ? <>
                    <Input value={r.says ?? ''} onChange={e => setKeep(i, { says: e.target.value })} placeholder="Confirm your address" aria-label="The words the link shows" className="!w-44 text-xs" />
                    <span className="text-subtle">or has</span>
                    <Input value={r.contains ?? ''} onChange={e => setKeep(i, { contains: e.target.value })} placeholder="/verify" aria-label="Words of the link's address" className="!w-32 text-xs font-mono" />
                    <span className="text-subtle">in its address (both empty: the first link)</span>
                  </>
                : <Input value={r.pattern ?? ''} onChange={e => setKeep(i, { pattern: e.target.value })} placeholder="\b\d{6}\b" aria-label="The pattern the value fits" className="!w-48 text-xs font-mono" />}
              <IconButton size="sm" tone="danger" label="Do not remember this" onClick={() => { setRemember(rs => rs.filter((_, n) => n !== i)); touch(); }}><X /></IconButton>
            </li>
          ))}
        </ul>
        <div className="mt-2">
          <button type="button" className="text-brand-700 hover:underline" onClick={() => setShowExample(v => !v)} aria-expanded={showExample}>{showExample ? 'Hide the example' : 'Show it by example: paste one of the emails and select the code or the link'}</button>
          {showExample && (
            <div className="mt-1.5 space-y-1.5 rounded border border-line bg-card p-2" data-testid="email-example">
              <textarea ref={exampleField} value={example} onChange={e => { setExample(e.target.value); setExampleNote(''); }} rows={6} spellCheck={false} placeholder="Paste the text of one such email here. It is not saved: only what you select is turned into a rule." aria-label="One of the emails, pasted"
                className="w-full px-2.5 py-2 border border-line-strong rounded-md bg-card text-ink text-xs outline-none focus:ring-2 focus:ring-brand-300" />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-muted">Select a part of it, then:</span>
                <Button size="sm" variant="secondary" onClick={() => fromExample('code')} disabled={!example.trim()}>This is the code</Button>
                <Button size="sm" variant="secondary" onClick={() => fromExample('link')} disabled={!example.trim()}>These are the link's words</Button>
              </div>
              {exampleNote && <p className="text-ink" data-testid="email-example-note">{exampleNote}</p>}
            </div>
          )}
        </div>
        {remember.some(r => r.from !== 'link') && <p className="mt-1 text-subtle">A pattern says which part is the value: <span className="font-mono">{'\\b\\d{6}\\b'}</span> is six digits standing alone; with a group, <span className="font-mono">code is (\w+)</span>, the value is what the group holds.</p>}
      </div>

      {variables.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted mr-1">Remembered earlier, to use in a rule:</span>
          {variables.map(name => <span key={name} className="font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink">{`{{${name}}}`}</span>)}
        </div>
      )}
      {dirty && problems.length > 0 && <ul className="text-danger-fg space-y-0.5">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      <div className="flex items-center gap-2">
        <SaveStep dirty={dirty} onSave={save} disabled={problems.length > 0} />
        <span className="text-subtle">The mailbox needs IMAP and a password (Microsoft 365 work accounts offer neither). A run in the cloud reads a mailbox over an encrypted connection; a run in your own browser does not do this step.</span>
      </div>
    </div>
  );
}
