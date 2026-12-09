// Taking control of the AI assistant's browser in the cloud: while the person is in control the
// agent is paused, the live picture takes clicks (AgentLiveView `pointer`), and this bar
// types text, presses the keys a form needs and scrolls. Everything the person does is
// recorded as steps, like the AI assistant's. "Hand back" resumes the AI assistant, with a note if wanted.
import { useState } from 'react';
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, CornerDownLeft, Delete, ChevronsUp, ChevronsDown, Hand, Send } from 'lucide-react';
import { Button, Callout, IconButton, Input } from '../ui';
import type { AgentInput } from '../lib/desktop';

const KEYS: { key: string; label: string; icon?: React.ReactNode }[] = [
  { key: 'Enter', label: 'Enter', icon: <CornerDownLeft className="w-3.5 h-3.5" /> },
  { key: 'Tab', label: 'Tab' },
  { key: 'Escape', label: 'Esc' },
  { key: 'Backspace', label: 'Backspace', icon: <Delete className="w-3.5 h-3.5" /> },
];
const ARROWS: { key: string; label: string; icon: React.ReactNode }[] = [
  { key: 'ArrowLeft', label: 'Left arrow', icon: <ArrowLeft /> },
  { key: 'ArrowUp', label: 'Up arrow', icon: <ArrowUp /> },
  { key: 'ArrowDown', label: 'Down arrow', icon: <ArrowDown /> },
  { key: 'ArrowRight', label: 'Right arrow', icon: <ArrowRight /> },
];
const SCROLL_PX = 400;

/** Sends one input; resolves to the refusal, or null when it was taken. */
export type SendInput = (input: AgentInput) => Promise<string | null>;

export function AgentTakeControl({ onInput, onHandBack, inputError }: { onInput: SendInput; onHandBack: (note: string) => Promise<string | null>; inputError: string | null }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [handing, setHanding] = useState(false);

  async function send(input: AgentInput) {
    setBusy(true); setRefused(null);
    const err = await onInput(input);
    setBusy(false);
    if (err) setRefused(err);
    return !err;
  }
  async function type(e: React.FormEvent) {
    e.preventDefault();
    if (!text) return;
    if (await send({ kind: 'type', text })) setText('');
  }
  async function handBack(e: React.FormEvent) {
    e.preventDefault();
    setHanding(true); setRefused(null);
    const err = await onHandBack(note.trim());
    setHanding(false);
    if (err) setRefused(err); else setNote('');
  }
  const problem = refused || inputError;

  return (
    <Callout tone="brand" title="You are in control: the AI assistant is paused" className="mt-3">
      <div data-testid="take-control" className="space-y-3">
        <p>Click in the picture to click there. Type below to type into the field that has focus. Each thing you do is recorded as a step, like the AI assistant’s.</p>
        <form onSubmit={type} className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[12rem]"><Input value={text} onChange={e => setText(e.target.value)} maxLength={2000} placeholder="Text to type into the focused field" aria-label="Text to type in the AI assistant’s browser" autoComplete="off" /></div>
          <Button type="submit" variant="secondary" disabled={busy || !text}><Send className="w-3.5 h-3.5" /> Type it</Button>
        </form>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Keys and scrolling">
          {KEYS.map(k => <Button key={k.key} size="sm" variant="secondary" disabled={busy} onClick={() => send({ kind: 'key', key: k.key })} aria-label={`Press ${k.label}`}>{k.icon}{k.label}</Button>)}
          <span className="inline-flex items-center rounded-md border border-line bg-card">
            {ARROWS.map(k => <IconButton key={k.key} size="sm" label={`Press ${k.label}`} disabled={busy} onClick={() => send({ kind: 'key', key: k.key })}>{k.icon}</IconButton>)}
          </span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => send({ kind: 'scroll', dy: -SCROLL_PX })}><ChevronsUp className="w-3.5 h-3.5" /> Scroll up</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => send({ kind: 'scroll', dy: SCROLL_PX })}><ChevronsDown className="w-3.5 h-3.5" /> Scroll down</Button>
        </div>
        {problem && <p role="alert" className="text-xs text-danger-fg">{problem}</p>}
        <form onSubmit={handBack} className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <div className="flex-1 min-w-[12rem]"><Input value={note} onChange={e => setNote(e.target.value)} maxLength={1000} placeholder="Anything the AI assistant should know (optional)" aria-label="Note for the AI assistant when you hand back" /></div>
          <Button type="submit" disabled={handing}><Hand className="w-4 h-4" /> {handing ? 'Handing back…' : 'Hand back to the AI assistant'}</Button>
        </form>
      </div>
    </Callout>
  );
}
