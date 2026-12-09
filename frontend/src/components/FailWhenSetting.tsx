import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ShieldAlert } from 'lucide-react';
import { useConfirm } from '../ui/confirm';
import { patchSession, fetchFailWhenInProject, tickFailWhenForProject } from '../lib/api';
import { FAIL_WHEN_BOXES, FAIL_WHEN_HEADING, FAIL_WHEN_HINT, asksForAll, tickForAllQuestion, tickedForAllToast, tickedToast, type FailWhen, type FailWhenKey } from '../lib/failWhen';

// "Fail a step when the page…" in the test page's More settings (lib/failWhen.ts has the words). Saved
// on each tick. The first time a box is ticked in a project, the app's one confirm offers it once for
// the project's other tests too.
export function FailWhenSetting({ sessionId, value, readOnly, onChange, focus = false }: {
  sessionId: string; value: FailWhen; readOnly: boolean;
  /** The setting as it is now on this test. */
  onChange: (next: FailWhen) => void;
  /** Came here from "Open that setting" on a run's page: brought into view. */
  focus?: boolean;
}) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState<FailWhenKey | null>(null);
  const ref = useRef<HTMLFieldSetElement>(null);
  // The question for the other tests is asked once on a visit of the page.
  const asked = useRef(false);
  useEffect(() => { if (focus) ref.current?.scrollIntoView({ block: 'center' }); }, [focus]);

  async function set(key: FailWhenKey, on: boolean) {
    const before = value ?? null;
    const next = { ...(before || {}) } as Record<FailWhenKey, boolean>;
    if (on) next[key] = true; else delete next[key];
    setBusy(key);
    onChange(Object.keys(next).length ? next : null);
    try {
      // Asked before saving, so this test's own tick does not count as one already in the project.
      const project = on ? await fetchFailWhenInProject(sessionId).catch(() => null) : null;
      await patchSession(sessionId, { fail_when: { [key]: on } });
      const ask = asksForAll(key, on, project, asked.current);
      if (ask) asked.current = true;
      if (ask && project && await confirm(tickForAllQuestion(key, project.others))) {
        try { const { tests } = await tickFailWhenForProject(sessionId, key); toast.success(tickedForAllToast(key, tests)); }
        catch (err: any) { toast.success(tickedToast(key, on)); toast.error(err.message || 'Could not tick it for the other tests'); }
      } else toast.success(tickedToast(key, on));
    } catch (err: any) {
      onChange(before);
      toast.error(err.message || 'Could not save');
    } finally { setBusy(null); }
  }

  return (
    <fieldset ref={ref} id="fail-when" disabled={readOnly} className="min-w-0" data-testid="fail-when">
      <legend className="flex items-center gap-1.5 text-xs font-medium text-muted mb-1.5"><ShieldAlert className="w-3.5 h-3.5" aria-hidden /> {FAIL_WHEN_HEADING}</legend>
      <div className="space-y-1.5">
        {FAIL_WHEN_BOXES.map(b => (
          <label key={b.key} className="flex items-start gap-2 text-sm text-ink cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={value?.[b.key] === true} disabled={readOnly || busy === b.key}
              onChange={e => set(b.key, e.target.checked)} data-testid={`fail-when-${b.key}`} />
            <span>{b.label}</span>
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-subtle">{FAIL_WHEN_HINT}</p>
    </fieldset>
  );
}
