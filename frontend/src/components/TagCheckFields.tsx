// The fields of "A tag in the page's code" (lib/tagCheck.ts): in Add step, and as the editor of such a
// check on the test's page.
import { useId, useState } from 'react';
import { Input, Select } from '../ui';
import { RuleVariables } from './RuleVariables';
import { SaveStep } from './SaveStep';
import { TAG_KINDS, OTHER_TAG, TAG_OPS_WITHOUT_VALUE, savedTag, startTag, tagExplained, tagKindOf, tagOps, tagProblem, type TagSpec } from '../lib/tagCheck';

export function TagCheckFields({ spec, onChange }: { spec: TagSpec; onChange: (spec: TagSpec) => void }) {
  const list = useId();
  // "Another tag" stays chosen while its name is typed, also when it reads "script" on the way.
  const [other, setOther] = useState(() => tagKindOf(spec.tag) === OTHER_TAG);
  const kind = other ? OTHER_TAG : tagKindOf(spec.tag);
  const itself = spec.op === 'present' || spec.op === 'absent';
  const [named, setNamed] = useState(() => !itself && !kind.looks.some(l => l.read === spec.read));
  const look = named ? 'named' : itself ? '' : spec.read ?? '';
  const ops = tagOps(named ? null : look, named);
  const change = (more: Partial<TagSpec>) => onChange({ ...spec, ...more });
  const chooseTag = (tag: string) => { const next = TAG_KINDS.find(k => k.tag === tag) ?? OTHER_TAG; setOther(next === OTHER_TAG); setNamed(false); onChange(startTag(next)); };
  const chooseLook = (value: string) => {
    const byName = value === 'named', read = byName ? '' : value;
    setNamed(byName);
    const allowed = tagOps(byName ? null : read, byName);
    change({ read, op: allowed.some(o => o.op === spec.op) ? spec.op : allowed[0].op });
  };
  const label = 'block text-xs font-medium text-muted mb-1';
  const patterned = /atches$/.test(String(spec.op));
  return (
    <div className="space-y-3" data-testid="tag-check">
      <div className={other || kind.which ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
        <div>
          <label className={label}>Which tag</label>
          <Select value={other ? '' : kind.tag} aria-label="Which tag" onChange={e => chooseTag(e.target.value)} className="w-full text-sm">
            {[...TAG_KINDS, OTHER_TAG].map(k => <option key={k.tag} value={k.tag}>{k.label}</option>)}
          </Select>
        </div>
        {other && (
          <div>
            <label className={label}>Tag name</label>
            <Input value={spec.tag ?? ''} placeholder="video" aria-label="Tag name" spellCheck={false} onChange={e => change({ tag: e.target.value })} className="w-full text-sm font-mono" />
          </div>
        )}
        {kind.which && (
          <div>
            <label className={label}>{kind.which.label}</label>
            <Input value={spec.which ?? ''} list={list} placeholder={kind.which.example} aria-label={kind.which.label} spellCheck={false} onChange={e => change({ which: e.target.value })} className="w-full text-sm font-mono" />
            <datalist id={list}>{kind.which.known.map(k => <option key={k} value={k} />)}</datalist>
            {kind.which.note && <p className="mt-1 text-xs text-subtle">{kind.which.note}</p>}
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={label}>What to look at</label>
          <Select value={look} aria-label="What to look at" onChange={e => chooseLook(e.target.value)} className="w-full text-sm">
            {kind.looks.map(l => <option key={l.read ?? 'named'} value={l.read ?? 'named'}>{l.label}</option>)}
          </Select>
        </div>
        {named && (
          <div>
            <label className={label}>Attribute name</label>
            <Input value={spec.read ?? ''} placeholder={kind.tag === 'link' ? 'hreflang' : kind.tag === 'script' ? 'async' : 'title'} aria-label="Attribute name" spellCheck={false} onChange={e => change({ read: e.target.value })} className="w-full text-sm font-mono" />
          </div>
        )}
        <div>
          <label className={label}>How it should be</label>
          <Select value={spec.op} aria-label="How the tag should be" onChange={e => change({ op: e.target.value })} className="w-full text-sm">
            {ops.map(o => <option key={o.op} value={o.op}>{o.label}</option>)}
          </Select>
        </div>
        {!TAG_OPS_WITHOUT_VALUE.has(String(spec.op)) && (
          <div className={named ? '' : 'sm:col-span-2'}>
            <label className={label}>{patterned ? 'The pattern (a regular expression)' : 'What to look for'}</label>
            <Input value={spec.value ?? ''} placeholder={patterned ? 'v\\d+\\.js' : spec.read === ':data' ? 'Hotel' : named || spec.read === ':text' ? '' : kind.example} aria-label="What to look for" spellCheck={false} onChange={e => change({ value: e.target.value })} className="w-full text-sm font-mono" />
          </div>
        )}
      </div>
      <p className="text-xs text-subtle" data-testid="tag-explained">{tagExplained(spec)}</p>
    </div>
  );
}

export function TagCheckEditor({ value, onSave, variables = [] }: { value: TagSpec; onSave: (value: string) => void; variables?: string[] }) {
  const [spec, setSpec] = useState<TagSpec>(value);
  const problem = tagProblem(spec);
  const dirty = JSON.stringify(savedTag(spec)) !== JSON.stringify(savedTag(value));
  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="tag-check-editor">
      <TagCheckFields spec={spec} onChange={setSpec} />
      {dirty && problem && <p className="text-muted" data-testid="tag-problem">{problem}</p>}
      <SaveStep dirty={dirty} onSave={() => onSave(JSON.stringify(savedTag(spec)))} disabled={!!problem} />
      {!TAG_OPS_WITHOUT_VALUE.has(String(spec.op)) && <RuleVariables names={variables} onPick={name => setSpec(s => ({ ...s, value: `${s.value ?? ''}{{${name}}}` }))} />}
    </div>
  );
}
