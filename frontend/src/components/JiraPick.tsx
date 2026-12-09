// A box to type a key in. With Jira connected it looks for issues by their name while a person
// types; without, it takes the key as it is typed. What is taken, and when, is in lib/jiraWords.
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../ui';
import { choicesFor, enterTakes, isCaseKey, isWholeKey, jiraSearch, jiraUrl, leavingTakes, seenAs, type JiraItem, type JiraSeen } from '../lib/jira';

/** `connected`: null while it is not known yet. */
export function KeyInput({ label, placeholder, connected: now, disabled, onAdd, onClose }: { label: string; placeholder: string; connected: boolean | null; disabled?: boolean; onAdd: (key: string) => Promise<boolean>; onClose: () => void }) {
  // Once it is known to be connected it stays so while somebody types in it; a question that fails
  // meanwhile changes nothing. While it is not known, leaving the box takes only a whole key.
  const once = useRef(false); if (now === true) once.current = true;
  const connected = once.current, careful = connected || now === null;
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ q: string; items: JiraItem[] } | null>(null);
  const [problem, setProblem] = useState('');
  const [at, setAt] = useState(-1);
  const id = useId(), newest = useRef(0), over = useRef(false), q = text.trim();
  useEffect(() => {
    const mine = ++newest.current; setProblem(''); setAt(-1);
    // A Zephyr test case ("TT-T1") is no issue of Jira: nothing to look for there.
    if (!connected || q.replace(/[^\p{L}\p{N}]/gu, '').length < 2 || isCaseKey(q)) { setFound(null); return; }
    // After a pause, and only the answer to what stands there now.
    const t = window.setTimeout(() => jiraSearch(q).then(items => { if (mine === newest.current) { setFound({ q, items }); setAt(items.length ? 0 : -1); } }, e => { if (mine === newest.current) { setFound(null); setProblem(e.message || 'Jira could not be asked'); } }), 400);
    return () => window.clearTimeout(t);
  }, [q, connected]);
  useEffect(() => { if (at >= 0) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at, id]);
  const close = () => { over.current = true; onClose(); };
  const add = async (key: string) => { if (over.current) return; if (await onAdd(key)) close(); };
  const answered = found && found.q === q, items = answered ? found.items : [];
  const choices = !connected ? null : answered || problem ? choicesFor(q, items) : null;
  const open = !!connected && !!choices && (choices.length > 0 || !!answered);
  const enter = () => {
    if (!q) return close();
    const key = connected ? enterTakes(q, choices, at) : q;
    if (key) add(key);
  };
  const leave = () => {
    if (over.current) return;
    const key = careful ? leavingTakes(q, choices) : q;
    if (key) add(key); else close();
  };
  const says = !connected || !answered ? '' : items.length ? `${items.length} found in Jira` : isWholeKey(q) ? 'Jira shows you no issue with this key' : 'Nothing found in Jira';
  return (
    <span className="relative inline-block">
      <input autoFocus value={text} maxLength={connected ? 120 : 60} aria-label={connected ? `Key or name of the ${label}` : `Key of the ${label}`} placeholder={connected ? `${placeholder}, or words of its name` : placeholder} disabled={disabled}
        role={connected ? 'combobox' : undefined} aria-expanded={connected ? open : undefined} aria-controls={open ? id : undefined} aria-activedescendant={open && choices?.[at] ? `${id}-${at}` : undefined} aria-autocomplete={connected ? 'list' : undefined} autoComplete="off"
        onChange={e => setText(e.target.value)} onBlur={leave}
        onKeyDown={e => {
          // Enter and the arrows belong to the input method while it composes a word.
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          const n = choices?.length || 0;
          if (e.key === 'Enter') { e.preventDefault(); enter(); }
          else if (e.key === 'Escape') close();
          else if (e.key === 'ArrowDown' && n) { e.preventDefault(); setAt(x => Math.min(x + 1, n - 1)); }
          else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setAt(x => Math.max(x - 1, 0)); }
        }}
        className={cx('text-xs border rounded px-2 py-0.5 outline-none focus:ring-1 focus:ring-brand-300', connected ? 'w-64 max-w-full' : 'w-32 font-mono')} />
      <span role="status" className="sr-only">{says}</span>
      {open && (
        <div className="absolute left-0 z-20 mt-1 w-80 max-w-[80vw] max-h-72 overflow-y-auto bg-card border border-line rounded-lg shadow-lg py-1" data-testid="jira-found">
          {items.length === 0 && says && <p className="px-3 py-2 text-xs text-muted" aria-hidden>{isWholeKey(q) ? `${says}. Enter links it all the same.` : `${says}.`}</p>}
          <ul id={id} role="listbox" aria-label={`Found in Jira for the ${label}`}>
            {(choices || []).map((c, n) => (
              // The box keeps the focus while something is chosen with the mouse; only a click chooses.
              <li key={c.item ? c.key : 'as-typed'} id={`${id}-${n}`} role="option" aria-selected={n === at} onMouseDown={e => e.preventDefault()} onClick={() => add(c.key)} onMouseMove={() => { if (at !== n) setAt(n); }} className={cx('px-3 py-1.5 cursor-pointer', n === at && 'bg-raised')}>
                {c.item ? <><span className="block text-xs text-ink break-words"><span className="font-mono font-medium">{c.item.key}</span> {c.item.title}</span><span className="block text-xs text-subtle">{[c.item.type, c.item.status].filter(Boolean).join(' · ')}</span></>
                  : <span className="block text-xs text-muted break-words">Use “{c.key}” as the key</span>}
              </li>))}
          </ul>
        </div>
      )}
      {problem && <span role="alert" className="block text-xs text-danger-fg mt-1">{problem}</span>}
    </span>
  );
}

/** A key's name as this person sees it in Jira. Without a connection, or when Jira could not say, nothing. */
export function JiraName({ jiraKey, seen, noStatus = false }: { jiraKey: string; seen: Map<string, JiraSeen>; /** a bug: its status is Jira's to show */ noStatus?: boolean }) {
  const i = seenAs(seen, jiraKey);
  if (!i || i.found === null) return null;
  if (!i.found) return <span className="text-xs text-warning-fg" title="It does not exist there, or you may not see it">not found in Jira</span>;
  const url = jiraUrl(i.url), words = <>{i.now && <span className="font-mono">now {i.now} </span>}{i.title}{i.status && !noStatus && <span className="text-subtle"> · {i.status}</span>}</>;
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-muted hover:text-ink hover:underline break-words" data-testid="jira-name">{words}</a> : <span className="text-xs text-muted">{words}</span>;
}
/** Said once on a page whose names could not be read. */
export const JiraProblem = ({ problem }: { problem: string }) => (problem ? <p role="status" className="text-xs text-muted" data-testid="jira-problem">Names from Jira are missing: {problem}</p> : null);
