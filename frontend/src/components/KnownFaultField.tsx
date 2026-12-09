// "A known fault: let the run pass until it is fixed" on a step that failed in the latest run: the field
// under the step where a person says what the fault is (backend lib/expectedFailure.js).
import { useState } from 'react';
import { Button, Field, Input } from '../ui';
import { FIELD_HINT, FIELD_LABEL, FIELD_PLACEHOLDER, WHY_MOST, faultWordsProblem } from '../lib/knownFault';

export function KnownFaultField({ onSave, onCancel, passedLast = false }: { onSave: (why: string) => Promise<void>; onCancel: () => void; /** the step did not fail in its latest run (the entry is always in the step's menu): said, because a run in which the step passes then fails */ passedLast?: boolean }) {
  const [why, setWhy] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    const wrong = faultWordsProblem(why);
    if (wrong) { setProblem(wrong); return; }
    setSaving(true);
    try { await onSave(why.replace(/\s+/g, ' ').trim()); } catch (err) { setProblem((err as Error).message || 'That did not work. Try again.'); } finally { setSaving(false); }
  }
  return (
    <form className="mx-3 mb-2.5 rounded-md border border-warning-border bg-warning-bg px-3 py-2.5" onSubmit={e => { e.preventDefault(); save(); }} data-testid="known-fault-field">
      <Field label={FIELD_LABEL} hint={FIELD_HINT}>
        <Input autoFocus value={why} maxLength={WHY_MOST + 20} placeholder={FIELD_PLACEHOLDER} invalid={!!problem}
          onChange={e => { setWhy(e.target.value); setProblem(null); }} onKeyDown={e => { if (e.key === 'Escape') onCancel(); }} />
      </Field>
      {passedLast && <p className="mt-1 text-xs text-warning-fg" data-testid="known-fault-passed-note">This step did not fail in its latest run. Mark it only if it fails because of a bug you know: with a known issue on it, a run in which the step passes is a failed run.</p>}
      {problem && <p className="mt-1 text-xs text-danger-fg" role="alert">{problem}</p>}
      <div className="mt-2 flex items-center gap-2">
        <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </form>
  );
}
