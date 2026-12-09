// One way to save a change to a step, everywhere on the test page (the usability review of 2026-12-06,
// B7: a "Save" that showed up only after a change, below what the window showed; a title that kept the
// old value; other edits saved on Enter without a word). Every editor of a step says "Unsaved change"
// with one "Save" button that stays in sight while the editor is, the step's title says "Unsaved change"
// until it is saved (UnsavedContext, given by the step's row), and the page says "Saved" each time.
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../ui';

export const UNSAVED_LABEL = 'Unsaved change';
export const SAVED_TOAST = 'Saved';

/** Given by a step's row: an editor inside it says whether it holds a change that is not saved yet. */
export const UnsavedContext = createContext<((editor: string, dirty: boolean) => void) | null>(null);

/** Tells the step's row that this editor holds an unsaved change (and that it no longer does). */
export function useUnsaved(dirty: boolean) {
  const report = useContext(UnsavedContext);
  const id = useId();
  useEffect(() => {
    report?.(id, dirty);
    return () => report?.(id, false);
  }, [report, id, dirty]);
}

/** Given by a step's row: how the step is called where its Save button is shown away from it ("step 8"). */
export const StepNameContext = createContext<string | null>(null);

// Where a Save button waits while its editor's own is outside the window: one place at the foot of the
// window (its right corner, away from the fields being filled in), the bars of several steps one above the other.
function dock(): HTMLElement {
  let el = document.getElementById('unsaved-dock');
  if (!el) {
    el = document.createElement('div');
    el.id = 'unsaved-dock';
    el.className = 'fixed right-6 bottom-4 z-40 flex flex-col items-end gap-2 pointer-events-none print:hidden';
    document.body.appendChild(el);
  }
  return el;
}

/** "Unsaved change" and the one Save button of a step's editor; nothing while there is nothing to save.
 *  The button is at the end of the editor; while that place is outside the window, the same words and
 *  button wait at the foot of the window, so saving never needs scrolling. */
export function SaveStep({ dirty, onSave, disabled = false, onCancel }: { dirty: boolean; onSave: () => void; disabled?: boolean; onCancel?: () => void }) {
  useUnsaved(dirty);
  const step = useContext(StepNameContext);
  const own = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (!dirty || !own.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.95 });
    io.observe(own.current);
    return () => { io.disconnect(); setInView(true); };
  }, [dirty]);
  if (!dirty) return null;
  const bar = 'inline-flex items-center gap-2.5 rounded-md border border-warning-border bg-warning-bg px-2.5 py-1.5 shadow-sm';
  return (
    <>
      <div ref={own} className={bar} data-testid="unsaved-bar">
        <span className="text-xs font-medium text-warning-fg">{UNSAVED_LABEL}</span>
        <Button size="sm" onClick={() => onSave()} disabled={disabled}>Save</Button>
        {onCancel && <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
      {!inView && createPortal(
        <div className={`${bar} pointer-events-auto shadow-md`} data-testid="unsaved-bar-in-sight" role="status">
          <span className="text-xs font-medium text-warning-fg">{UNSAVED_LABEL}{step ? ` in ${step}` : ''}</span>
          <Button size="sm" onClick={() => onSave()} disabled={disabled}>Save</Button>
          {onCancel && <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>}
        </div>, dock())}
    </>
  );
}
