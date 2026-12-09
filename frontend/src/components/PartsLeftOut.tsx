// Parts left out of a picture or of an accessibility scan, in a step's details on the test page:
// one list for both (APP-SIDE.md, "One place for one kind of thing"). Each part reads by its plain
// name ("the chat window"); with "Technical details" its selector shows too, and a part can be
// written as a selector. A scan's parts are mostly left out from a run's page, beside a problem
// ("Leave this part out of the scan"); a picture's are clicked in the recorder.
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton, Input } from '../ui';
import { useTechnicalDetails } from '../lib/technicalDetails';
import { partRefusal, shownNames } from '../lib/partsLeftOut';

const WORDS = {
  picture: {
    title: 'Parts left out of the screenshot', example: '(a date, an avatar, an advertisement)',
    none: 'None. In the recorder you click the part instead.', placeholder: '#clock',
    keep: (name: string) => `Keep ${name} in the screenshot`,
  },
  scan: {
    title: 'Parts left out of the scan', example: '(a chat window, an advertisement)',
    none: 'None. Beside a problem on a run’s page, choose “Leave this part out of the scan”.', placeholder: '#chat',
    keep: (name: string) => `Scan ${name} again`,
  },
};

export function PartsLeftOut({ kind, parts, names, onChange }: {
  kind: 'picture' | 'scan';
  parts: string[];
  names: Record<string, string>;
  onChange: (parts: string[], names: Record<string, string>) => void;
}) {
  const [technical] = useTechnicalDetails();
  const [draft, setDraft] = useState('');
  const w = WORDS[kind];
  const shown = shownNames(parts, names);
  const refusal = partRefusal(draft, parts, kind);
  const add = () => {
    const sel = draft.trim();
    if (!sel || refusal) return;
    if (!parts.includes(sel)) onChange([...parts, sel], names);
    setDraft('');
  };
  const drop = (sel: string) => {
    const { [sel]: _gone, ...rest } = names;
    onChange(parts.filter(p => p !== sel), rest);
  };

  return (
    <div className="space-y-1" data-testid={`parts-left-out-${kind}`}>
      <div><span className="text-ink font-medium">{w.title}</span> <span className="text-subtle">{w.example}</span></div>
      {parts.length === 0
        ? <p className="text-subtle">{w.none}</p>
        : (
          <ul className="flex flex-wrap gap-1" aria-label={w.title}>
            {parts.map((sel, i) => (
              <li key={sel} className="inline-flex items-center gap-1 bg-card border border-line rounded px-1.5 py-0.5 text-ink">
                <span className="break-words">{shown[i]}</span>
                {technical && <span className="font-mono text-[11px] text-muted break-all">{sel}</span>}
                <IconButton size="sm" label={w.keep(`“${shown[i]}”`)} onClick={() => drop(sel)}><X /></IconButton>
              </li>
            ))}
          </ul>
        )}
      {technical && (
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="flex flex-wrap items-center gap-1.5 text-muted">
            A part to leave out, written as a selector
            <Input value={draft} invalid={!!refusal} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
              placeholder={w.placeholder} className="!w-56 max-w-full text-xs font-mono" />
          </label>
          <Button size="sm" variant="secondary" onClick={add} disabled={!draft.trim() || !!refusal}>Leave out</Button>
          {refusal && <span className="text-danger-fg" role="alert">{refusal}</span>}
        </div>
      )}
    </div>
  );
}
